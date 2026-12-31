import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import type { Song } from '@/store/useTabStore';
import { toAlphaTex } from './alphaTex';
import { exportGp5 } from './api';

export const toTranscription = ({ backendUrl: _b, addedAt: _a, offline: _o, syncOffsetMs: _s, benched: _d, ...song }: Song) => ({
  ...song,
  alphaTex: toAlphaTex(song),
});

async function share(song: Song, extension: string, mimeType: string, write: (uri: string) => Promise<unknown>) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  // % and # break file URIs; the rest are illegal in file names.
  const name = song.title.replace(/[\\/:*?"<>|%#\x00-\x1f]/g, '_').trim().slice(0, 80) || 'bass-tab';
  const uri = `${FileSystem.cacheDirectory}${name}.${extension}`;
  await FileSystem.deleteAsync(uri, { idempotent: true });
  await write(uri);
  await Sharing.shareAsync(uri, { mimeType, dialogTitle: `Share ${name}` });
}

export const sharePdf = (song: Song, html: string) =>
  share(song, 'pdf', 'application/pdf', async (to) => {
    // A4 at 72 dpi.
    const { uri: from } = await Print.printToFileAsync({ html, width: 595, height: 842 });
    await FileSystem.moveAsync({ from, to });
  });

export const shareAlphaTex = (song: Song) =>
  share(song, 'alphatex', 'text/plain', (uri) => FileSystem.writeAsStringAsync(uri, toTranscription(song).alphaTex));

export const shareGp5 = (song: Song, backendUrl: string) =>
  share(song, 'gp5', 'application/octet-stream', async (uri) =>
    FileSystem.writeAsStringAsync(uri, await exportGp5(backendUrl, toTranscription(song)), {
      encoding: FileSystem.EncodingType.Base64,
    }),
  );
