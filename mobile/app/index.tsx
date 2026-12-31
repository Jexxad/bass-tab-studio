import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProcessingCard } from '@/components/ProcessingCard';
import { TuningModal } from '@/components/TuningModal';
import { Button, IconButton, Pill, s, Sheet } from '@/components/ui';
import { useTabStore, type Song } from '@/store/useTabStore';
import { errorText, findServer, normalizeServerUrl, pingServer, transcribeFile, transcribeUrl } from '@/utils/api';
import { C, F, formatTime } from '@/utils/theme';
import { noteName, PRESETS, sameStrings, TUNING_LABELS } from '@/utils/tunings';

function ServerSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const saved = useTabStore((st) => st.backendUrl);
  const setBackendUrl = useTabStore((st) => st.setBackendUrl);
  const [text, setText] = useState(saved);
  const [busy, setBusy] = useState<'find' | 'test' | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const connected = (gpu: boolean) =>
    setResult({ ok: true, message: gpu ? 'Connected. GPU ready.' : 'Connected. No GPU found, so imports will be slow.' });

  const find = async () => {
    setBusy('find');
    setResult(null);
    try {
      const { url, gpu } = await findServer();
      setText(url);
      setBackendUrl(url);
      connected(gpu);
    } catch (e) {
      setResult({ ok: false, message: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const saveAndTest = async () => {
    const url = normalizeServerUrl(text);
    if (!url) return setResult({ ok: false, message: 'That is not a valid address. Example: http://192.168.1.20:8000' });
    setText(url);
    setBackendUrl(url);
    setBusy('test');
    setResult(null);
    try {
      const { gpu } = await pingServer(url);
      connected(gpu);
    } catch (e) {
      setResult({ ok: false, message: `Address saved, but the test failed. ${errorText(e)}` });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet visible={visible} title="Server" onClose={onClose}>
      <Text style={s.body}>
        Open Bass Tab Studio Server on your PC, then find it from here. Only imports and Guitar Pro export need the server.
      </Text>
      <Button
        kind="primary"
        icon="search"
        label={busy === 'find' ? 'Searching your Wi-Fi' : 'Find my PC'}
        busy={busy === 'find'}
        disabled={busy === 'test'}
        onPress={find}
      />
      <Text style={s.label}>Or type its address</Text>
      <TextInput
        accessibilityLabel="Server address"
        value={text}
        onChangeText={(t) => { setText(t); setResult(null); }}
        placeholder="http://192.168.1.20:8000"
        placeholderTextColor={C.dim}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        onSubmitEditing={saveAndTest}
        style={[st.input, { flex: 0 }]}
      />
      {result && <Text accessibilityLiveRegion="polite" style={[s.body, { color: result.ok ? C.text : C.danger }]}>{result.message}</Text>}
      <Button label={busy === 'test' ? 'Testing connection' : 'Save and test'} busy={busy === 'test'} disabled={busy === 'find'} onPress={saveAndTest} />
    </Sheet>
  );
}

function SongCard({ song }: { song: Song }) {
  const downloading = useTabStore((st) => !!st.downloading[song.id]);
  const downloadSong = useTabStore((st) => st.downloadSong);
  const deleteSong = useTabStore((st) => st.deleteSong);

  const download = () => downloadSong(song.id).catch((e) => Alert.alert('Download failed', `${errorText(e)}\n\nThe tab still works without audio.`));
  const confirmDelete = () =>
    Alert.alert('Delete this song?', `"${song.title}", its edits and its offline audio will be removed from this phone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteSong(song.id).catch((e) => Alert.alert('Not deleted', errorText(e))) },
    ]);

  return (
    <View style={st.song}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${song.title}`}
        onPress={() => router.push({ pathname: '/player/[id]', params: { id: song.id } })}
        style={({ pressed }) => [st.songMain, pressed && { opacity: 0.6 }]}
      >
        <Text style={st.songTitle} numberOfLines={2}>{song.title}</Text>
        <Text style={st.meta} numberOfLines={1}>
          {formatTime(song.durationSec)} · {Math.round(song.bpm)} BPM · {[...song.tuning.strings].reverse().map((m) => noteName(m).slice(0, -1)).join(' ')}
        </Text>
        {song.offline ? (
          <View style={st.badge}>
            <Ionicons name="checkmark-circle" size={16} color={C.dim} />
            <Text style={{ color: C.dim, fontSize: 12, fontFamily: F.sans }}>Offline ready</Text>
          </View>
        ) : downloading ? (
          <View style={st.badge}>
            <ActivityIndicator size={12} color={C.dim} />
            <Text style={{ color: C.dim, fontSize: 12, fontFamily: F.sans }}>Saving audio for offline use</Text>
          </View>
        ) : (
          <Text style={{ color: C.warn, fontSize: 12, fontFamily: F.sans, marginTop: 8 }}>Audio still on the server</Text>
        )}
      </Pressable>
      {!song.offline && !downloading && <IconButton icon="cloud-download-outline" label={`Download ${song.title}`} color={C.warn} onPress={download} />}
      <IconButton icon="trash-outline" label={`Delete ${song.title}`} color={C.dim} onPress={confirmDelete} />
    </View>
  );
}

export default function Home() {
  const insets = useSafeAreaInsets();
  const { backendUrl, tuning, setTuning, jobs, addJob, songs, songsLoaded } = useTabStore();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<'file' | 'link' | null>(null);
  const [uploaded, setUploaded] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'server' | 'tuning' | null>(null);

  const library = useMemo(() => Object.values(songs).sort((a, b) => b.addedAt - a.addedAt), [songs]);
  const preset = PRESETS.find((p) => sameStrings(p.strings, tuning.strings));

  const run = async (kind: 'file' | 'link', work: () => Promise<void>) => {
    setError(null);
    if (!backendUrl) return setSheet('server');
    setBusy(kind);
    try {
      await work();
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const importFile = () =>
    run('file', async () => {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['audio/*', 'video/*'], copyToCacheDirectory: true });
      if (picked.canceled) return;
      setUploaded(0);
      const file = picked.assets[0];
      const id = await transcribeFile(backendUrl, file, tuning, setUploaded);
      addJob({ id, title: file.name.replace(/\.[^.]+$/, ''), backendUrl });
    });

  const importLink = () =>
    run('link', async () => {
      const url = link.trim();
      if (!/^https?:\/\/\S+$/i.test(url)) throw new Error('Paste a full link that starts with https://');
      const id = await transcribeUrl(backendUrl, url, tuning);
      addJob({ id, title: url.replace(/^https?:\/\/(www\.)?/i, ''), backendUrl });
      setLink('');
    });

  const paste = async () => {
    const text = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (text) setLink(text);
    else setError('The clipboard has no text to paste.');
  };

  const header = (
    <View style={{ gap: 16, paddingBottom: 12 }}>
      <View style={[s.row, { marginRight: -8 }]}>
        <Image source={require('../assets/icon.png')} style={st.logo} accessibilityIgnoresInvertColors />
        <Text style={st.heading} accessibilityRole="header">Bass Tab Studio</Text>
        <IconButton icon="server-outline" label="Server settings" color={backendUrl ? C.dim : C.warn} onPress={() => setSheet('server')} />
      </View>

      {!backendUrl && (
        <Pressable accessibilityRole="button" onPress={() => setSheet('server')} style={st.notice}>
          <Text style={{ color: C.warn, fontSize: 14, fontFamily: F.sans, flex: 1 }}>Connect a server to import songs</Text>
          <Ionicons name="chevron-forward" size={20} color={C.warn} />
        </Pressable>
      )}

      <View style={{ gap: 8 }}>
        <Text style={s.label}>Tuning for new imports</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
          {PRESETS.map((p) => <Pill key={p.name} label={TUNING_LABELS[p.name]} selected={preset === p} onPress={() => setTuning(p)} />)}
          <Pill
            label={preset ? 'Custom' : [...tuning.strings].reverse().map(noteName).join(' ')}
            selected={!preset}
            onPress={() => setSheet('tuning')}
          />
        </ScrollView>
      </View>

      <Button
        kind="primary"
        icon="musical-notes"
        label={busy === 'file' ? (uploaded ? `Uploading ${Math.round(uploaded * 100)}%` : 'Preparing file') : 'Import audio or video'}
        busy={busy === 'file'}
        disabled={busy === 'link'}
        onPress={importFile}
      />

      <View style={s.row}>
        <View style={st.linkBox}>
          <TextInput
            accessibilityLabel="Paste YouTube or video link"
            value={link}
            onChangeText={setLink}
            placeholder="Paste YouTube / video link"
            placeholderTextColor={C.dim}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            onSubmitEditing={importLink}
            style={st.linkInput}
          />
          {link
            ? <IconButton icon="close" label="Clear link" color={C.dim} onPress={() => setLink('')} />
            : <IconButton icon="clipboard-outline" label="Paste from clipboard" onPress={paste} />}
        </View>
        <Button label="Import" busy={busy === 'link'} disabled={!link.trim() || busy === 'file'} onPress={importLink} />
      </View>

      {error && <Text accessibilityLiveRegion="polite" style={[s.body, { color: C.danger }]}>{error}</Text>}
      {jobs.map((job) => <ProcessingCard key={job.id} job={job} />)}
      <Text style={[st.section, { marginTop: 4 }]} accessibilityRole="header">Library</Text>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <FlatList
        data={library}
        keyExtractor={(song) => song.id}
        renderItem={({ item }) => <SongCard song={item} />}
        ListHeaderComponent={header}
        ListEmptyComponent={
          songsLoaded
            ? <Text style={s.body}>Import a song and its bass tab lands here, with separate bass and band tracks to practice with.</Text>
            : <ActivityIndicator color={C.dim} />
        }
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 }}
      />
      <ServerSheet visible={sheet === 'server'} onClose={() => setSheet(null)} />
      <TuningModal visible={sheet === 'tuning'} tuning={tuning} onApply={setTuning} onClose={() => setSheet(null)} />
    </View>
  );
}

const st = StyleSheet.create({
  logo: { width: 36, height: 36, borderRadius: 8 },
  heading: { color: C.text, fontSize: 20, fontFamily: F.medium, flex: 1 },
  section: { color: C.text, fontSize: 16, fontFamily: F.medium },
  notice: {
    flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 16, borderRadius: 10,
    backgroundColor: '#E3B26A1A',
  },
  input: {
    flex: 1, minHeight: 48, color: C.text, fontSize: 15, fontFamily: F.sans, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1,
    borderColor: C.line, backgroundColor: C.bg,
  },
  linkBox: { flex: 1, flexDirection: 'row', borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.card },
  linkInput: { flex: 1, minWidth: 0, minHeight: 48, color: C.text, fontSize: 15, fontFamily: F.sans, paddingLeft: 16 },
  song: {
    flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderColor: C.line, marginRight: -12,
  },
  songMain: { flex: 1, paddingVertical: 16, paddingRight: 8 },
  songTitle: { color: C.text, fontSize: 16, lineHeight: 22, fontFamily: F.medium },
  meta: { color: C.dim, fontSize: 12, lineHeight: 16, fontFamily: F.mono, marginTop: 4 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 },
});
