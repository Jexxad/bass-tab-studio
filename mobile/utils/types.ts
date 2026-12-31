export type Technique = 'normal' | 'slide' | 'hammer_on' | 'pull_off' | 'dead_note';

export interface Tuning {
  name: string;
  /** Open-string MIDI pitches, highest string first. */
  strings: number[];
}

export interface TabNote {
  id: string;
  startTime: number;
  duration: number;
  /** 1-indexed. */
  measure: number;
  /** Sixteenth-note index within the measure, 0..15. */
  beat: number;
  midi: number;
  /** 1 is the highest string. */
  string: number;
  fret: number;
  /** For slide, hammer_on and pull_off: how this note is reached from the previous one. */
  technique: Technique;
  /** Set only when `midi` was octave-shifted to fit the tuning. */
  sourceMidi?: number;
}

export interface Transcription {
  id: string;
  title: string;
  durationSec: number;
  bpm: number;
  timeSignature: '4/4';
  tuning: Tuning;
  /** Paths such as /files/{id}/full_mix.m4a, resolved against the server URL. */
  audioUrls: { fullMix: string; bassStem: string; noBassMix: string };
  notes: TabNote[];
  alphaTex: string;
}

export type JobStage =
  | 'queued' | 'downloading' | 'extracting' | 'separating' | 'transcribing' | 'solving' | 'completed' | 'failed';

export interface JobStatus {
  status: JobStage;
  progress: number;
  stepLabel: string;
  result?: Transcription;
}
