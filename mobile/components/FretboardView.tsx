import { memo, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { C } from '@/utils/theme';
import { noteName } from '@/utils/tunings';
import type { TabNote } from '@/utils/types';

const FRETS = 24;
const CELL = 56;
const ROW = 48;
const OPEN = 48;
const DOTS = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24];

/** Left edge of a fret's cell; fret 0 is the open-string column. */
const cellLeft = (fret: number) => (fret === 0 ? 0 : OPEN + (fret - 1) * CELL);
const cellWidth = (fret: number) => (fret === 0 ? OPEN : CELL);

interface Props {
  strings: number[];
  active: TabNote[];
  next: TabNote | null;
  selected: TabNote | null;
  onFretPress: (string: number, fret: number) => void;
}

const Grid = memo(function Grid({ strings, onFretPress }: Pick<Props, 'strings' | 'onFretPress'>) {
  return (
    <>
      {strings.map((open, i) => (
        <View key={i} style={{ flexDirection: 'row', height: ROW }}>
          <View style={[st.string, { height: 1 + i * 0.7, top: ROW / 2 }]} />
          {Array.from({ length: FRETS + 1 }, (_, fret) => (
            <Pressable
              key={fret}
              accessibilityRole="button"
              accessibilityLabel={`${noteName(open)} string, ${fret === 0 ? 'open' : `fret ${fret}`}, ${noteName(open + fret)}`}
              onPress={() => onFretPress(i + 1, fret)}
              style={({ pressed }) => [
                { width: cellWidth(fret) },
                fret === 0 ? st.nut : st.fret,
                pressed && { backgroundColor: '#FFFFFF14' },
              ]}
            >
              {fret === 0 && <Text style={st.open}>{noteName(open)}</Text>}
            </Pressable>
          ))}
        </View>
      ))}
    </>
  );
});

/** One marker per string: it jumps to its fret, pops in, and fades when the note ends. */
function ActiveMarker({ string, note }: { string: number; note: TabNote | undefined }) {
  const x = useSharedValue(0);
  const opacity = useSharedValue(0);
  const scale = useSharedValue(1);
  useEffect(() => {
    if (!note) {
      opacity.value = withTiming(0, { duration: 160 });
      return;
    }
    x.value = cellLeft(note.fret) + cellWidth(note.fret) / 2 - 17;
    opacity.value = 1;
    scale.value = 1.3;
    scale.value = withSpring(1, { damping: 14, stiffness: 260 });
  }, [note, x, opacity, scale]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: x.value }, { scale: scale.value }],
  }));
  const label = useRef('');
  if (note) label.current = note.technique === 'dead_note' ? 'x' : String(note.fret);
  return (
    <Animated.View pointerEvents="none" style={[st.marker, { top: (string - 1) * ROW + 7, backgroundColor: C.mint }, style]}>
      <Text style={st.markerText}>{label.current}</Text>
    </Animated.View>
  );
}

export function FretboardView({ strings, active, next, selected, onFretPress }: Props) {
  const scroll = useRef<ScrollView>(null);
  const viewport = useRef({ x: 0, width: 0 });

  const focus = selected ?? active[0] ?? next;
  useEffect(() => {
    if (!focus) return;
    const left = cellLeft(focus.fret);
    const { x, width } = viewport.current;
    if (!width) return; // not laid out yet
    if ((x > 0 && left < x + 8) || left + CELL > x + width - 8) {
      scroll.current?.scrollTo({ x: Math.max(0, left - width / 2 + CELL / 2), animated: true });
    }
  }, [focus]);

  const ring = (note: TabNote, color: string) => (
    <View
      pointerEvents="none"
      style={[st.marker, {
        top: (note.string - 1) * ROW + 7,
        left: cellLeft(note.fret) + cellWidth(note.fret) / 2 - 17,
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
          <View style={{ height: strings.length * ROW }}>
            <Grid strings={strings} onFretPress={onFretPress} />
            {next && ring(next, C.violet)}
            {strings.map((_, i) => (
              <ActiveMarker key={i} string={i + 1} note={active.find((n) => n.string === i + 1)} />
            ))}
            {selected && ring(selected, C.text)}
          </View>
          <View style={{ flexDirection: 'row', height: 20 }} importantForAccessibility="no-hide-descendants">
            {Array.from({ length: FRETS + 1 }, (_, fret) => (
              <Text key={fret} style={[st.fretNumber, { width: cellWidth(fret) }]}>{DOTS.includes(fret) ? fret : ''}</Text>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  board: { backgroundColor: C.card, borderTopWidth: 1, borderColor: C.line },
  string: { position: 'absolute', left: OPEN, right: 0, backgroundColor: '#5B6579' },
  nut: { borderRightWidth: 4, borderColor: '#8A94A8', alignItems: 'center', justifyContent: 'center' },
  fret: { borderRightWidth: 1, borderColor: C.line },
  open: { color: C.dim, fontSize: 13, fontWeight: '700' },
  marker: { position: 'absolute', left: 0, width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  markerText: { color: C.onMint, fontSize: 15, fontWeight: '800' },
  fretNumber: { color: C.dim, fontSize: 11, textAlign: 'center' },
});
