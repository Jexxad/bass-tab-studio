import * as FileSystem from 'expo-file-system/legacy';

import { resolveUrl } from './api';
import type { Transcription } from './types';

export type Stem = keyof Transcription['audioUrls'];

const FILES: Record<Stem, string> = {
  fullMix: 'full_mix.m4a',
  bassStem: 'bass_stem.m4a',
  noBassMix: 'no_bass_mix.m4a',
};
export const STEMS = Object.keys(FILES) as Stem[];

const songDir = (id: string) => `${FileSystem.documentDirectory}songs/${encodeURIComponent(id)}/`;

export const localStem = (id: string, stem: Stem) => songDir(id) + FILES[stem];

/** Downloads whatever is missing. Resolves only when all three stems are complete on disk. */
export async function cacheStems(id: string, urls: Transcription['audioUrls'], bases: string[]): Promise<void> {
  await FileSystem.makeDirectoryAsync(songDir(id), { intermediates: true });
  await Promise.all(
    STEMS.map(async (stem) => {
      const target = localStem(id, stem);
      if ((await FileSystem.getInfoAsync(target)).exists) return;
      // Download beside the target and move, so an interrupted download never looks finished.
      const partial = `${target}.part`;
      let lastError: unknown = new Error('No server address is saved for this song.');
      for (const base of bases) {
        try {
          const { status } = await FileSystem.downloadAsync(resolveUrl(base, urls[stem]), partial);
          if (status !== 200) throw new Error(`The server no longer has the audio (error ${status}).`);
          await FileSystem.moveAsync({ from: partial, to: target });
          return;
        } catch (e) {
          lastError = e;
          await FileSystem.deleteAsync(partial, { idempotent: true });
        }
      }
      throw lastError;
    }),
  );
}

export async function stemsOnDisk(id: string): Promise<boolean> {
  const infos = await Promise.all(STEMS.map((s) => FileSystem.getInfoAsync(localStem(id, s))));
  return infos.every((i) => i.exists);
}

export const deleteStems = (id: string) => FileSystem.deleteAsync(songDir(id), { idempotent: true });
