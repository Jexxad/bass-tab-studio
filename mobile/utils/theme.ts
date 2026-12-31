export const C = {
  bg: '#0B0D12',
  card: '#141821',
  raised: '#1D2330',
  line: '#2A3140',
  text: '#E8ECF4',
  dim: '#9AA4B8',
  mint: '#00E5A8',
  onMint: '#04261C',
  violet: '#7C5CFF',
  /** Violet that stays readable as small text on dark surfaces. */
  violetText: '#AB98FF',
  danger: '#FF7A7A',
  warn: '#FFC46B',
};

export const formatTime = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
