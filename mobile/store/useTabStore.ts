import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { errorText } from '@/utils/api';
import { cacheStems, deleteStems } from '@/utils/offlineCache';
import { recalculateTab } from '@/utils/recalculateTab';
import { PRESETS } from '@/utils/tunings';
import type { JobStatus, TabNote, Transcription, Tuning } from '@/utils/types';

/** alphaTex is derived from the notes, so it is not stored. */
export interface Song extends Omit<Transcription, 'alphaTex'> {
  backendUrl: string;
  addedAt: number;
  /** All three stems are on disk. */
  offline: boolean;
  /** Milliseconds the tab runs ahead of the audio. */
  syncOffsetMs: number;
  /** Chord notes the current tuning cannot hold; the next tuning change tries them again. */
  benched?: TabNote[];
}

export interface Job {
  id: string;
  title: string;
  backendUrl: string;
  status: JobStatus;
}

interface TabState {
  backendUrl: string;
  tuning: Tuning;
  jobs: Job[];
  songs: Record<string, Song>;
  songsLoaded: boolean;
  /** Songs whose audio is downloading right now. */
  downloading: Record<string, true>;
  setBackendUrl(url: string): void;
  setTuning(tuning: Tuning): void;
  addJob(job: Omit<Job, 'status'>): void;
  updateJob(id: string, status: JobStatus): void;
  removeJob(id: string): void;
  completeJob(job: Job, result: Transcription): Promise<void>;
  loadSongs(): Promise<void>;
  downloadSong(id: string): Promise<void>;
  deleteSong(id: string): Promise<void>;
  patchSong(id: string, patch: Partial<Song>): Promise<void>;
  editNote(songId: string, note: TabNote): Promise<void>;
  deleteNote(songId: string, noteId: string): Promise<void>;
  retune(songId: string, tuning: Tuning): Promise<void>;
}

// One key per song: Android's SQLite cursor cannot return a row over 2 MB, which one big library blob would reach.
const SONG_KEY = 'song:';

export const useTabStore = create<TabState>()(
  persist(
    (set, get) => {
      const save = async (song: Song) => {
        set((s) => ({ songs: { ...s.songs, [song.id]: song } }));
        try {
          await AsyncStorage.setItem(SONG_KEY + song.id, JSON.stringify(song));
        } catch (e) {
          Alert.alert('Not saved', `"${song.title}" could not be written to storage, so this change is lost when the app closes. Free some space and try again.\n\n${errorText(e)}`);
        }
      };

      return {
        backendUrl: '',
        tuning: PRESETS[0],
        jobs: [],
        songs: {},
        songsLoaded: false,
        downloading: {},

        setBackendUrl: (backendUrl) => set({ backendUrl }),
        setTuning: (tuning) => set({ tuning }),

        addJob: (job) =>
          set((s) => ({
            jobs: [{ ...job, status: { status: 'queued', progress: 0, stepLabel: 'Waiting for the server' } }, ...s.jobs],
          })),
        updateJob: (id, status) => set((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, status } : j)) })),
        removeJob: (id) => set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) })),

        completeJob: async (job, { alphaTex: _derived, ...result }) => {
          await save({ ...result, backendUrl: job.backendUrl, addedAt: Date.now(), offline: false, syncOffsetMs: 0 });
          get().removeJob(job.id);
          // A failed download leaves the song streaming, with a Download button on its card.
          await get().downloadSong(result.id).catch(() => {});
        },

        loadSongs: async () => {
          const songs: Record<string, Song> = {};
          let unreadable = 0;
          try {
            const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(SONG_KEY));
            await Promise.all(
              keys.map(async (key) => {
                try {
                  const song = JSON.parse((await AsyncStorage.getItem(key)) ?? '') as Song;
                  songs[song.id] = song;
                } catch {
                  unreadable++;
                }
              }),
            );
          } catch (e) {
            Alert.alert('Library not loaded', `Your songs are still stored. Restart the app to try again.\n\n${errorText(e)}`);
          }
          if (unreadable) Alert.alert('Some songs are unreadable', `${unreadable} saved song(s) could not be opened. Import them again to restore them.`);
          set((s) => ({ songs: { ...songs, ...s.songs }, songsLoaded: true }));
        },

        downloadSong: async (id) => {
          const song = get().songs[id];
          if (!song || get().downloading[id]) return;
          set((s) => ({ downloading: { ...s.downloading, [id]: true } }));
          try {
            const bases = [...new Set([song.backendUrl, get().backendUrl])].filter(Boolean);
            await cacheStems(id, song.audioUrls, bases);
            if (get().songs[id]) await get().patchSong(id, { offline: true });
            else await deleteStems(id); // deleted while downloading
          } finally {
            set((s) => {
              const { [id]: _done, ...downloading } = s.downloading;
              return { downloading };
            });
          }
        },

        deleteSong: async (id) => {
          await AsyncStorage.removeItem(SONG_KEY + id);
          set((s) => {
            const { [id]: _gone, ...songs } = s.songs;
            return { songs };
          });
          await deleteStems(id);
        },

        patchSong: async (id, patch) => {
          const song = get().songs[id];
          if (song) await save({ ...song, ...patch });
        },

        editNote: (songId, note) => {
          const { sourceMidi, ...edited } = note;
          const notes = get().songs[songId].notes.map((n) =>
            // A new pitch replaces the transcribed one; a pure position or technique edit keeps it.
            n.id !== note.id ? n : n.midi === note.midi && sourceMidi !== undefined ? note : edited,
          );
          return get().patchSong(songId, { notes });
        },
        deleteNote: (songId, noteId) =>
          get().patchSong(songId, { notes: get().songs[songId].notes.filter((n) => n.id !== noteId) }),

        retune: (songId, tuning) => {
          const { notes, benched = [], bpm } = get().songs[songId];
          const all = [...notes, ...benched];
          const solved = recalculateTab(all, tuning.strings, bpm);
          const placed = new Set(solved.map((n) => n.id));
          return get().patchSong(songId, { tuning, notes: solved, benched: all.filter((n) => !placed.has(n.id)) });
        },
      };
    },
    {
      name: 'studio',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ backendUrl, tuning, jobs }) => ({ backendUrl, tuning, jobs }),
    },
  ),
);
