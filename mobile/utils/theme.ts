import { Easing } from 'react-native-reanimated';

export const C = {
  bg: '#0B0D12',
  card: '#141821',
  /** Fills that work on any surface: resting control, then selected or raised. */
  rest: '#FFFFFF0B',
  raised: '#FFFFFF24',
  line: '#ECEDEF17',
  text: '#ECEDEF',
  dim: '#A3A6AD',
  track: '#4A4D55',
  /** Only for what is sounding: the current note, the playhead and Play. */
  mint: '#00E5A8',
  onMint: '#04261C',
  onLight: '#14161A',
  /** Only for what comes next or is chosen in the tab: next note, selection, loop. */
  violet: '#7C5CFF',
  /** Violet that stays readable as small text on dark surfaces. */
  violetText: '#AB98FF',
  danger: '#F08A84',
  warn: '#E3B26A',
};

/** Android picks a font file by family name, so weight lives here and never in fontWeight. */
export const F = {
  sans: 'IBMPlexSans_400Regular',
  medium: 'IBMPlexSans_500Medium',
  mono: 'IBMPlexMono_500Medium',
};

export const EASE = Easing.bezier(0.22, 1, 0.36, 1);

export const NICKEL = '#B4B5B8';
/** String thickness, highest string first, as on the instrument. */
export const gauge = (index: number) => 1 + index * 1.1;

export const formatTime = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
