import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AlphaTabWebView, type AlphaTabHandle } from '@/components/AlphaTabWebView';
import { FretboardView } from '@/components/FretboardView';
import { NoteEditorModal, TECHNIQUE_LABELS } from '@/components/NoteEditorModal';
import { MIXES, TransportDock, type Panel } from '@/components/TransportDock';
import { TuningModal } from '@/components/TuningModal';
import { Button, FretboardGlyph, IconButton, s, Sheet } from '@/components/ui';
import { useTabStore, type Song } from '@/store/useTabStore';
import { toAlphaTex } from '@/utils/alphaTex';
import { errorText, resolveUrl } from '@/utils/api';
import { shareAlphaTex, shareGp5, sharePdf } from '@/utils/exportSong';
import { localStem, STEMS, stemsOnDisk, type Stem } from '@/utils/offlineCache';
import { C, F } from '@/utils/theme';
import { absSlot, activeNotes, buildTimeline, SLOTS, slotToTime, timeToSlot } from '@/utils/timing';
import { noteName, TUNING_LABELS } from '@/utils/tunings';
import type { TabNote, Tuning } from '@/utils/types';
import { useStemPlayer } from '@/utils/useStemPlayer';

const slotLabel = (slot: number) => `${Math.floor(slot / SLOTS) + 1}.${Math.floor((slot % SLOTS) / 4) + 1}`;
const sameNotes = (a: TabNote[], b: TabNote[]) => a.length === b.length && a.every((n, i) => n === b[i]);

function Studio({ song }: { song: Song }) {
  const insets = useSafeAreaInsets();
  const { backendUrl, patchSong, editNote, deleteNote, retune, downloadSong } = useTabStore();
  const web = useRef<AlphaTabHandle>(null);

  const [sources, setSources] = useState<Record<Stem, string> | null>(null);
  const [rate, setRate] = useState(1);
  const [mix, setMix] = useState(MIXES[0].mix);
  const [loopEdges, setLoopEdges] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [seconds, setSeconds] = useState(0);
  const [sounding, setSounding] = useState<{ active: TabNote[]; next: TabNote | null }>({ active: [], next: null });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'tuning' | 'export' | 'note' | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [showBoard, setShowBoard] = useState(true);
  const [exporting, setExporting] = useState<string | null>(null);
  const [tabError, setTabError] = useState<string | null>(null);
  const [tabReady, setTabReady] = useState(false);

  const { notes, bpm, tuning, title, syncOffsetMs } = song;
  const timeline = useMemo(() => buildTimeline(notes, bpm), [notes, bpm]);
  const alphaTex = useMemo(() => toAlphaTex({ title, bpm, tuning, notes }), [title, bpm, tuning, notes]);
  const offset = syncOffsetMs / 1000;

  // Fixed for the visit, so a download finishing mid-song does not interrupt playback.
  const findSources = useCallback(async () => {
    const { songs, backendUrl: current } = useTabStore.getState();
    const { id, audioUrls, offline, backendUrl: origin } = songs[song.id];
    const onDisk = await stemsOnDisk(id).catch(() => false);
    if (offline !== onDisk) patchSong(id, { offline: onDisk });
    setSources(Object.fromEntries(
      STEMS.map((stem) => [stem, onDisk ? localStem(id, stem) : resolveUrl(origin || current, audioUrls[stem])]),
    ) as Record<Stem, string>);
  }, [song.id, patchSong]);
  useEffect(() => { findSources(); }, [findSources]);

  const loop = useMemo(
    () => (loopEdges.a !== null && loopEdges.b !== null ? { start: loopEdges.a, end: loopEdges.b } : null),
    [loopEdges],
  );
  const audioLoop = useMemo(
    () => loop && {
      start: Math.max(0, slotToTime(timeline, loop.start) - offset),
      // A last bar can end after the recording does; the loop has to turn back before playback finishes.
      end: Math.min(slotToTime(timeline, loop.end) - offset, song.durationSec - 0.15),
    },
    [loop, timeline, offset, song.durationSec],
  );

  const lastUi = useRef(0);
  const lastAudio = useRef(0);
  const following = useRef(false);
  const onTick = (audioSec: number) => {
    lastAudio.current = audioSec;
    const tabSec = audioSec + offset;
    web.current?.setPosition(timeToSlot(timeline, tabSec), following.current);
    const active = activeNotes(notes, tabSec);
    const next = notes.find((n) => n.startTime > tabSec) ?? null;
    setSounding((prev) => (prev.next === next && sameNotes(prev.active, active) ? prev : { active, next }));
    const at = Date.now();
    if (!following.current || at - lastUi.current > 200) {
      lastUi.current = at;
      setSeconds(audioSec);
    }
  };
  const player = useStemPlayer({ sources, rate, mix, loop: audioLoop, onTick });
  const { playing, position, seek, pause } = player;
  following.current = playing;

  // Redraw the cursor when the tab, timing or offset changes under a stopped playhead.
  useEffect(() => { onTick(position()); }, [timeline, offset, tabReady]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!playing) return;
    activateKeepAwakeAsync('player').catch(() => {});
    return () => { deactivateKeepAwake('player').catch(() => {}); };
  }, [playing]);

  const seekSlot = (slot: number) => seek(slotToTime(timeline, slot) - offset);
  const currentSlot = () => timeToSlot(timeline, lastAudio.current + offset);

  const selected = notes.find((n) => n.id === selectedId) ?? null;
  const taken = selected
    ? notes.filter((n) => n.id !== selected.id && absSlot(n) === absSlot(selected)).map((n) => n.string)
    : [];

  const onBeatPress = (slot: number, string: number | null) => {
    Haptics.selectionAsync();
    seekSlot(slot);
    if (playing) return;
    // A tied continuation belongs to the note that started before it.
    const start = notes.reduce((best, n) => {
      const at = absSlot(n);
      return at <= slot && at > best ? at : best;
    }, -1);
    const covering = notes.filter((n) => absSlot(n) === start && (start === slot || n.startTime + n.duration > slotToTime(timeline, slot) + 0.01));
    setSelectedId((covering.find((n) => n.string === string) ?? covering[0])?.id ?? null);
  };

  const onFretPress = useCallback((string: number, fret: number) => {
    if (!selected || playing) return;
    if (taken.includes(string)) return Alert.alert('String in use', 'Another note already uses that string at this moment.');
    Haptics.selectionAsync();
    editNote(song.id, { ...selected, string, fret, midi: tuning.strings[string - 1] + fret });
  }, [selected, playing, taken.join(), editNote, song.id, tuning]); // eslint-disable-line react-hooks/exhaustive-deps

  const stepBar = (direction: -1 | 1) => {
    const bar = currentSlot() / SLOTS;
    // Early in a bar, "previous" means the bar before, as on any player.
    const target = direction > 0 ? Math.floor(bar + 0.01) + 1 : Math.ceil(bar - 0.15) - 1;
    seekSlot(Math.max(0, target) * SLOTS);
  };

  const setLoopEdge = (edge: 'a' | 'b') => {
    const beat = Math.floor(currentSlot() / 4 + 0.01) * 4;
    setLoopEdges(({ a, b }) =>
      edge === 'a'
        ? { a: beat, b: b !== null && b > beat ? b : null }
        : { a: a !== null && a < beat + 4 ? a : null, b: beat + 4 },
    );
  };
  const loopBar = () => {
    const a = Math.floor(currentSlot() / SLOTS + 0.001) * SLOTS;
    setLoopEdges({ a, b: a + SLOTS });
  };

  const runExport = async (kind: string, work: () => Promise<void>) => {
    setExporting(kind);
    try {
      await work();
      setSheet(null);
    } catch (e) {
      Alert.alert(`${kind} not exported`, errorText(e));
    } finally {
      setExporting(null);
    }
  };

  const retryAudio = async () => {
    await downloadSong(song.id).catch(() => {});
    await findSources();
    player.reload();
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top }}>
      <View style={st.header}>
        <IconButton icon="chevron-back" label="Back to library" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <View style={{ flex: 1 }}>
          <Text style={st.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
          <Text style={st.meta} numberOfLines={1}>{Math.round(bpm)} BPM · {TUNING_LABELS[tuning.name] ?? tuning.name}</Text>
        </View>
        <IconButton icon="options-outline" label="Change tuning" onPress={() => { pause(); setSheet('tuning'); }} />
        <IconButton icon={<FretboardGlyph />} label={showBoard ? 'Hide fretboard' : 'Show fretboard'} active={showBoard} onPress={() => setShowBoard(!showBoard)} />
        <IconButton icon="share-outline" label="Export" onPress={() => { pause(); setSheet('export'); }} />
      </View>

      {player.error && (
        <View style={st.error}>
          <Text style={[s.body, { color: C.danger, flex: 1 }]} accessibilityLiveRegion="polite" numberOfLines={3}>
            {song.offline ? player.error : 'Audio could not load from the server. The tab still works.'}
          </Text>
          <Button label="Retry" onPress={retryAudio} />
        </View>
      )}

      <View style={{ flex: 1 }}>
        <AlphaTabWebView
          ref={web}
          alphaTex={alphaTex}
          selectedSlot={selected ? absSlot(selected) : null}
          loop={loop}
          onReady={() => { setTabReady(true); setTabError(null); }}
          onBeatPress={onBeatPress}
          onError={setTabError}
        />
        {tabError && (
          <Text style={[s.body, st.tabError]} accessibilityLiveRegion="polite">The tab could not be drawn: {tabError}</Text>
        )}
        {!notes.length && <Text style={[s.body, st.tabError, { color: C.warn }]}>No bass notes were found in this recording.</Text>}
      </View>

      {selected && !playing && (
        <View style={st.selection}>
          <Text style={{ color: C.text, fontSize: 14, fontFamily: F.sans, flex: 1 }} numberOfLines={2}>
            <Text style={{ fontFamily: F.mono }}>{noteName(selected.midi)}</Text>
            {`  ${noteName(tuning.strings[selected.string - 1])} string, fret ${selected.fret} · ${TECHNIQUE_LABELS[selected.technique]}`}
          </Text>
          <Button icon="create-outline" label="Edit" onPress={() => setSheet('note')} />
          <IconButton icon="close" label="Deselect note" color={C.dim} onPress={() => setSelectedId(null)} />
        </View>
      )}

      {showBoard && (
        <FretboardView
          strings={tuning.strings}
          active={sounding.active}
          next={sounding.next}
          selected={playing ? null : selected}
          compact={panel !== null}
          onFretPress={onFretPress}
        />
      )}

      <TransportDock
        ready={player.ready}
        playing={playing}
        seconds={seconds}
        durationSec={song.durationSec}
        rate={rate}
        mix={mix}
        loopLabels={{
          a: loopEdges.a === null ? null : slotLabel(loopEdges.a),
          b: loopEdges.b === null ? null : slotLabel(loopEdges.b - 1),
        }}
        syncOffsetMs={syncOffsetMs}
        onTogglePlay={() => (playing ? pause() : player.play())}
        onSeek={seek}
        onStepBar={stepBar}
        onRate={setRate}
        onMix={setMix}
        onSetLoop={setLoopEdge}
        onLoopBar={loopBar}
        onClearLoop={() => setLoopEdges({ a: null, b: null })}
        panel={panel}
        onPanel={setPanel}
        onSyncOffset={(ms) => patchSong(song.id, { syncOffsetMs: ms })}
      />

      <TuningModal
        visible={sheet === 'tuning'}
        tuning={tuning}
        note="Every note gets a new best position for this tuning, so positions you chose by hand are replaced. Pitches stay the same where the strings can reach them."
        onApply={(t: Tuning) => { setSelectedId(null); retune(song.id, t); }}
        onClose={() => setSheet(null)}
      />
      <NoteEditorModal
        note={sheet === 'note' ? selected : null}
        strings={tuning.strings}
        takenStrings={taken}
        onSave={(n) => { editNote(song.id, n); setSheet(null); }}
        onDelete={(n) => { deleteNote(song.id, n.id); setSelectedId(null); setSheet(null); }}
        onClose={() => setSheet(null)}
      />
      <Sheet visible={sheet === 'export'} title="Export" onClose={() => setSheet(null)}>
        <Button
          icon="document-text-outline"
          label="PDF sheet"
          busy={exporting === 'PDF'}
          disabled={!!exporting || !tabReady}
          onPress={() => runExport('PDF', async () => {
            if (!web.current) throw new Error('The tab is not ready yet.');
            if (!notes.length) throw new Error('There are no bass notes to print.');
            await sharePdf(song, await web.current.exportPdfHtml(title, toAlphaTex(song, true)));
          })}
        />
        <Button
          icon="musical-note-outline"
          label="Guitar Pro 5 (needs the server)"
          busy={exporting === 'Guitar Pro file'}
          disabled={!!exporting}
          onPress={() => runExport('Guitar Pro file', async () => {
            if (!backendUrl) throw new Error('Set the server address on the library screen first.');
            await shareGp5(song, backendUrl);
          })}
        />
        <Button
          icon="code-slash-outline"
          label="AlphaTex"
          busy={exporting === 'AlphaTex'}
          disabled={!!exporting}
          onPress={() => runExport('AlphaTex', () => shareAlphaTex(song))}
        />
        <Text style={s.body}>Exports include your edits and the current tuning. The PDF leaves out bars with no bass.</Text>
      </Sheet>
    </View>
  );
}

export default function PlayerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const song = useTabStore((st) => st.songs[id]);
  const loaded = useTabStore((st) => st.songsLoaded);
  if (song) return <Studio key={song.id} song={song} />;
  return (
    <View style={st.missing}>
      {loaded ? (
        <>
          <Text style={s.body}>This song is not in your library.</Text>
          <Button label="Go to library" onPress={() => router.replace('/')} />
        </>
      ) : <ActivityIndicator color={C.dim} />}
    </View>
  );
}

const st = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, minHeight: 56, borderBottomWidth: 1, borderColor: C.line },
  title: { color: C.text, fontSize: 16, fontFamily: F.medium },
  meta: { color: C.dim, fontSize: 12, fontFamily: F.mono },
  error: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, backgroundColor: '#241519' },
  tabError: { position: 'absolute', left: 16, right: 16, top: 16, color: C.danger, backgroundColor: C.card, padding: 12, borderRadius: 10 },
  selection: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, minHeight: 56, backgroundColor: C.card },
  missing: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
});
