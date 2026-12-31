import { memo, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { C, EASE, F, gauge, NICKEL } from '@/utils/theme';
import { noteName } from '@/utils/tunings';
import type { TabNote } from '@/utils/types';

const FRETS = 24;
const ROW = 48;
const COMPACT_ROW = 28;
const OPEN = 48;
const NUMBERED = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24];

/**
 * Frets narrow up the neck, but less than on a real one: true spacing would leave the 24th fret a
 * quarter as wide as the first, too small to tap.
 */
const LEFT = [0, OPEN];
for (let fret = 1; fret <= FRETS; fret++) LEFT.push(LEFT[fret] + Math.round(64 * 0.984 ** (fret - 1)));
const cellLeft = (fret: number) => LEFT[fret];
const cellWidth = (fret: number) => LEFT[fret + 1] - LEFT[fret];
const center = (fret: number) => cellLeft(fret) + cellWidth(fret) / 2;
const markerSize = (row: number) => (row === ROW ? 32 : 24);

interface Props {
  strings: number[];
  active: TabNote[];
  next: TabNote | null;
  selected: TabNote | null;
  /** Shorter rows, leaving room for the tab while a dock panel is open. */
  compact: boolean;
  onFretPress: (string: number, fret: number) => void;
}

/** Rosewood, inlays, frets and strings, from the bottom layer up. */
const Neck = memo(function Neck({ count, row }: { count: number; row: number }) {
  const height = count * row;
  const inlay = (fret: number, y: number) => (
    <View key={`${fret}-${y}`} style={[st.inlay, { left: center(fret) - 6, top: height * y - 6 }]} />
  );
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={st.wood}>
        {[0.07, 0.19, 0.24, 0.41, 0.58, 0.66, 0.83, 0.95].map((y, i) => (
          <View key={y} style={[st.grain, { top: height * y, height: 1 + (i % 3), opacity: 0.25 + (i % 4) * 0.12 }]} />
        ))}
      </View>
      {NUMBERED.flatMap((fret) => (fret % 12 ? [inlay(fret, 0.5)] : [inlay(fret, 0.25), inlay(fret, 0.75)]))}
      {Array.from({ length: FRETS }, (_, i) => <View key={i} style={[st.fret, { left: cellLeft(i + 2) - 3 }]} />)}
      <View style={st.nut} />
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[st.string, { height: gauge(i), top: i * row + (row - gauge(i)) / 2 }]} />
      ))}
    </View>
  );
});

const Grid = memo(function Grid({ strings, row, onFretPress }: Pick<Props, 'strings' | 'onFretPress'> & { row: number }) {
  return (
    <>
      {strings.map((open, i) => (
        <View key={i} style={{ flexDirection: 'row', height: row }}>
          {Array.from({ length: FRETS + 1 }, (_, fret) => (
            <Pressable
              key={fret}
              accessibilityRole="button"
              accessibilityLabel={`${noteName(open)} string, ${fret === 0 ? 'open' : `fret ${fret}`}, ${noteName(open + fret)}`}
              onPress={() => onFretPress(i + 1, fret)}
              style={({ pressed }) => [st.cell, { width: cellWidth(fret) }, pressed && { backgroundColor: '#FFFFFF1F' }]}
            >
              {fret === 0 && <Text style={st.open}>{noteName(open)}</Text>}
            </Pressable>
          ))}
        </View>
      ))}
    </>
  );
});

/** One marker per string: it jumps to its fret, settles, and fades when the note ends. */
function ActiveMarker({ string, note, row }: { string: number; note: TabNote | undefined; row: number }) {
  const size = markerSize(row);
  const x = useSharedValue(0);
  const opacity = useSharedValue(0);
  const scale = useSharedValue(1);
  useEffect(() => {
    if (!note) {
      opacity.value = withTiming(0, { duration: 160, easing: EASE });
      return;
    }
    x.value = center(note.fret) - size / 2;
    opacity.value = 1;
    scale.value = 1.15;
    scale.value = withTiming(1, { duration: 180, easing: EASE });
  }, [note, size, x, opacity, scale]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: x.value }, { scale: scale.value }],
  }));
  const label = useRef('');
  if (note) label.current = note.technique === 'dead_note' ? 'x' : String(note.fret);
  return (
    <Animated.View
      pointerEvents="none"
      style={[st.marker, { width: size, height: size, top: (string - 1) * row + (row - size) / 2, backgroundColor: C.mint }, style]}
    >
      <Text style={st.markerText}>{label.current}</Text>
    </Animated.View>
  );
}

export function FretboardView({ strings, active, next, selected, compact, onFretPress }: Props) {
  const scroll = useRef<ScrollView>(null);
  const viewport = useRef({ x: 0, width: 0 });
  const row = compact ? COMPACT_ROW : ROW;
  const size = markerSize(row);

  const focus = selected ?? active[0] ?? next;
  useEffect(() => {
    if (!focus) return;
    const left = cellLeft(focus.fret);
    const { x, width } = viewport.current;
    if (!width) return; // not laid out yet
    if ((x > 0 && left < x + 8) || left + cellWidth(focus.fret) > x + width - 8) {
      scroll.current?.scrollTo({ x: Math.max(0, center(focus.fret) - width / 2), animated: true });
    }
  }, [focus]);

  const ring = (note: TabNote, color: string) => (
    <View
      pointerEvents="none"
      style={[st.marker, {
        width: size,
        height: size,
        top: (note.string - 1) * row + (row - size) / 2,
        left: center(note.fret) - size / 2,
        borderWidth: 2,
        borderColor: color,
      }]}
    />
  );

  return (
    <View style={st.board}>
      <ScrollView
        ref={scroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={64}
        onScroll={(e) => { viewport.current.x = e.nativeEvent.contentOffset.x; }}
        onLayout={(e) => { viewport.current.width = e.nativeEvent.layout.width; }}
      >
        <View>
          <View style={{ height: strings.length * row }}>
            <Neck count={strings.length} row={row} />
            <Grid strings={strings} row={row} onFretPress={onFretPress} />
            {next && ring(next, C.violetText)}
            {strings.map((_, i) => (
              <ActiveMarker key={i} string={i + 1} row={row} note={active.find((n) => n.string === i + 1)} />
            ))}
            {selected && ring(selected, C.violet)}
          </View>
          <View style={{ flexDirection: 'row', height: 20 }} importantForAccessibility="no-hide-descendants">
            {Array.from({ length: FRETS + 1 }, (_, fret) => (
              <Text key={fret} style={[st.fretNumber, { width: cellWidth(fret) }]}>{NUMBERED.includes(fret) ? fret : ''}</Text>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  board: { backgroundColor: C.card },
  wood: { position: 'absolute', left: OPEN, right: 0, top: 0, bottom: 0, backgroundColor: '#2B1D18', overflow: 'hidden' },
  grain: { position: 'absolute', left: 0, right: 0, backgroundColor: '#180F0C' },
  inlay: { position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: '#CFC8B8', opacity: 0.75 },
  // A crown: lit on one side, shaded on the other.
  fret: { position: 'absolute', top: 0, bottom: 0, width: 3, backgroundColor: '#8D8E92', borderRightWidth: 1, borderColor: '#4B4744' },
  nut: { position: 'absolute', top: 0, bottom: 0, left: OPEN - 4, width: 4, backgroundColor: '#D8D1C0' },
  string: { position: 'absolute', left: OPEN - 4, right: 0, backgroundColor: NICKEL, borderBottomWidth: 0.5, borderColor: '#5E5F63' },
  cell: { alignItems: 'center', justifyContent: 'center' },
  open: { color: C.dim, fontSize: 12, fontFamily: F.mono, marginRight: 4 },
  marker: { position: 'absolute', left: 0, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  markerText: { color: C.onMint, fontSize: 14, lineHeight: 18, fontFamily: F.mono },
  fretNumber: { color: C.dim, fontSize: 12, lineHeight: 20, fontFamily: F.mono, textAlign: 'center' },
});
