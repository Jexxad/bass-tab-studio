import Slider from '@react-native-community/slider';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C, F, formatTime } from '@/utils/theme';
import type { Mix } from '@/utils/useStemPlayer';
import { IconButton, Pill, s } from './ui';

export type Panel = 'speed' | 'loop' | 'mix' | 'sync';

export const MIXES: { label: string; mix: Mix }[] = [
  { label: 'Full mix', mix: { fullMix: 1, bassStem: 0, noBassMix: 0 } },
  { label: 'Bass only', mix: { fullMix: 0, bassStem: 1, noBassMix: 0 } },
  { label: 'No bass', mix: { fullMix: 0, bassStem: 0, noBassMix: 1 } },
];

interface Props {
  ready: boolean;
  playing: boolean;
  seconds: number;
  durationSec: number;
  rate: number;
  mix: Mix;
  /** Bar numbers with beats, already formatted. */
  loopLabels: { a: string | null; b: string | null };
  syncOffsetMs: number;
  onTogglePlay: () => void;
  onSeek: (seconds: number) => void;
  onStepBar: (direction: -1 | 1) => void;
  onRate: (rate: number) => void;
  onMix: (mix: Mix) => void;
  onSetLoop: (edge: 'a' | 'b') => void;
  onLoopBar: () => void;
  onClearLoop: () => void;
  onSyncOffset: (ms: number) => void;
  panel: Panel | null;
  onPanel: (panel: Panel | null) => void;
}

const track = { minimumTrackTintColor: C.dim, maximumTrackTintColor: C.track, thumbTintColor: C.text };

function Fader({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <View style={[s.row, { flex: 1, gap: 4 }]}>
      <Text style={s.label}>{label}</Text>
      <Slider style={st.slider} value={value} minimumValue={0} maximumValue={1} step={0.02} onValueChange={onChange} accessibilityLabel={`${label} volume`} {...track} />
      <Text style={st.value}>{Math.round(value * 100)}</Text>
    </View>
  );
}

export function TransportDock(p: Props) {
  const insets = useSafeAreaInsets();
  const { panel, onPanel } = p;
  const [scrub, setScrub] = useState<number | null>(null);
  const setRate = (r: number) => p.onRate(Math.min(1.5, Math.max(0.25, Math.round(r * 20) / 20)));

  const preset = MIXES.find(({ mix }) => mix.fullMix === p.mix.fullMix && mix.bassStem === p.mix.bassStem && mix.noBassMix === p.mix.noBassMix);
  // The full mix equals both stems at full volume, so a blend can start from there.
  const bass = p.mix.fullMix ? 1 : p.mix.bassStem;
  const band = p.mix.fullMix ? 1 : p.mix.noBassMix;
  const looping = !!(p.loopLabels.a && p.loopLabels.b);

  const tabs: [Panel, string, string][] = [
    ['speed', `${Math.round(p.rate * 100)}%`, 'Speed'],
    ['loop', looping ? `${p.loopLabels.a}–${p.loopLabels.b}` : 'Off', 'Loop'],
    ['mix', preset?.label ?? 'Blend', 'Mix'],
    ['sync', `${p.syncOffsetMs > 0 ? '+' : ''}${p.syncOffsetMs} ms`, 'Sync'],
  ];

  return (
    <View style={[st.dock, { paddingBottom: insets.bottom + 4 }]}>
      {panel === 'speed' && (
        <View style={st.panel}>
          <View style={s.row}>
            <IconButton icon="remove" label="Slower" disabled={p.rate <= 0.25} onPress={() => setRate(p.rate - 0.05)} />
            <Slider style={st.slider} value={p.rate} minimumValue={0.25} maximumValue={1.5} step={0.05} onSlidingComplete={setRate} accessibilityLabel="Playback speed" {...track} />
            <IconButton icon="add" label="Faster" disabled={p.rate >= 1.5} onPress={() => setRate(p.rate + 0.05)} />
          </View>
          <View style={st.presets}>
            {[0.5, 0.75, 1].map((r) => <Pill key={r} label={`${r * 100}%`} selected={p.rate === r} onPress={() => setRate(r)} />)}
          </View>
        </View>
      )}
      {panel === 'loop' && (
        <View style={st.panel}>
          <View style={st.presets}>
            <Pill label={p.loopLabels.a ? `A ${p.loopLabels.a}` : 'Set A'} selected={!!p.loopLabels.a} onPress={() => p.onSetLoop('a')} />
            <Pill label={p.loopLabels.b ? `B ${p.loopLabels.b}` : 'Set B'} selected={!!p.loopLabels.b} onPress={() => p.onSetLoop('b')} />
            <Pill label="This bar" selected={false} onPress={p.onLoopBar} />
            <Pill label="Clear" selected={false} disabled={!p.loopLabels.a && !p.loopLabels.b} onPress={p.onClearLoop} />
          </View>
        </View>
      )}
      {panel === 'mix' && (
        <View style={st.panel}>
          <View style={st.presets}>
            {MIXES.map((m) => <Pill key={m.label} label={m.label} selected={preset === m} onPress={() => p.onMix(m.mix)} />)}
          </View>
          <View style={[s.row, { gap: 16 }]}>
            <Fader label="Bass" value={bass} onChange={(v) => p.onMix({ fullMix: 0, bassStem: v, noBassMix: band })} />
            <Fader label="Band" value={band} onChange={(v) => p.onMix({ fullMix: 0, bassStem: bass, noBassMix: v })} />
          </View>
        </View>
      )}
      {panel === 'sync' && (
        <View style={st.panel}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <IconButton icon="remove" label="Tab 10 milliseconds later" disabled={p.syncOffsetMs <= -1000} onPress={() => p.onSyncOffset(p.syncOffsetMs - 10)} />
            <Slider style={st.slider} value={p.syncOffsetMs} minimumValue={-1000} maximumValue={1000} step={10} onSlidingComplete={p.onSyncOffset} accessibilityLabel="Tab sync offset in milliseconds" {...track} />
            <IconButton icon="add" label="Tab 10 milliseconds earlier" disabled={p.syncOffsetMs >= 1000} onPress={() => p.onSyncOffset(p.syncOffsetMs + 10)} />
            <Pill label="Reset" selected={false} disabled={p.syncOffsetMs === 0} onPress={() => p.onSyncOffset(0)} />
          </View>
          <Text style={s.body}>Move right if the tab is late, left if it is early</Text>
        </View>
      )}

      <View style={[s.row, { paddingHorizontal: 12 }]}>
        <Text style={st.time}>{formatTime(scrub ?? p.seconds)}</Text>
        <Slider
          style={st.slider}
          value={scrub ?? p.seconds}
          minimumValue={0}
          maximumValue={Math.max(1, p.durationSec)}
          onSlidingStart={setScrub}
          onValueChange={(v) => scrub !== null && setScrub(v)}
          onSlidingComplete={(v) => { setScrub(null); p.onSeek(v); }}
          accessibilityLabel="Position in song"
          {...track}
        />
        <Text style={[st.time, { textAlign: 'right' }]}>{formatTime(p.durationSec)}</Text>
      </View>

      <View style={st.transport}>
        <IconButton icon="play-skip-back" label="Previous bar" onPress={() => p.onStepBar(-1)} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={p.playing ? 'Pause' : 'Play'}
          accessibilityState={{ disabled: !p.ready }}
          disabled={!p.ready}
          onPress={p.onTogglePlay}
          style={({ pressed }) => [st.play, (pressed || !p.ready) && { opacity: 0.5 }]}
        >
          <Ionicons name={p.playing ? 'pause' : 'play'} size={24} color={C.onMint} style={!p.playing && { marginLeft: 4 }} />
        </Pressable>
        <IconButton icon="play-skip-forward" label="Next bar" onPress={() => p.onStepBar(1)} />
      </View>

      <View style={st.tabs}>
        {tabs.map(([key, value, label]) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={`${label}, ${value}`}
            accessibilityState={{ expanded: panel === key }}
            onPress={() => onPanel(panel === key ? null : key)}
            style={[st.tab, panel === key && { backgroundColor: C.raised }]}
          >
            <Text style={st.tabLabel}>{label}</Text>
            <Text style={[st.tabValue, key === 'loop' && looping && { color: C.violetText }]} numberOfLines={1}>{value}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  dock: { backgroundColor: C.card, },
  panel: { paddingHorizontal: 12, paddingVertical: 8, gap: 8, borderBottomWidth: 1, borderColor: C.line },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  slider: { flex: 1, height: 48 },
  value: { color: C.text, fontSize: 13, fontFamily: F.mono, width: 28, textAlign: 'right' },
  time: { color: C.dim, fontSize: 13, fontFamily: F.mono, width: 40 },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20 },
  play: { width: 56, height: 56, borderRadius: 28, backgroundColor: C.mint, alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', paddingHorizontal: 8, paddingTop: 4, gap: 4 },
  tab: { flex: 1, minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  tabLabel: { color: C.dim, fontSize: 12, fontFamily: F.sans },
  tabValue: { color: C.text, fontSize: 14, fontFamily: F.medium },
});
