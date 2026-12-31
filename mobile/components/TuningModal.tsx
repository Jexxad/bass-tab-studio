import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { C, F } from '@/utils/theme';
import { noteName, PRESETS, sameStrings, TUNING_LABELS } from '@/utils/tunings';
import type { Tuning } from '@/utils/types';
import { Button, IconButton, Pill, s, Sheet, StringLine } from './ui';

const LOWEST = 12;
const HIGHEST = 67;

interface Props {
  visible: boolean;
  tuning: Tuning;
  /** Says what applying does in this context. */
  note?: string;
  onApply: (tuning: Tuning) => void;
  onClose: () => void;
}

export function TuningModal({ visible, tuning, note, onApply, onClose }: Props) {
  const [strings, setStrings] = useState(tuning.strings);
  useEffect(() => {
    if (visible) setStrings(tuning.strings);
  }, [visible, tuning]);

  const preset = PRESETS.find((p) => sameStrings(p.strings, strings));

  // Strings stay ordered high to low; the solver and the tab staff both rely on it.
  const canShift = (i: number, by: number) => {
    const next = strings[i] + by;
    return next < (strings[i - 1] ?? HIGHEST + 1) && next > (strings[i + 1] ?? LOWEST - 1);
  };
  const shift = (i: number, by: number) => {
    Haptics.selectionAsync();
    setStrings(strings.map((m, j) => (j === i ? m + by : m)));
  };
  const setCount = (count: number) => {
    if (count === strings.length) return;
    setStrings(count === 5 ? [...strings, Math.max(LOWEST, strings[3] - 5)] : strings.slice(0, 4));
  };

  return (
    <Sheet visible={visible} title="Tuning" onClose={onClose}>
      <View style={s.wrap}>
        {PRESETS.map((p) => (
          <Pill key={p.name} label={TUNING_LABELS[p.name]} selected={preset === p} onPress={() => setStrings(p.strings)} />
        ))}
      </View>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.label}>Strings</Text>
        <View style={s.row}>
          {[4, 5].map((n) => (
            <Pill
              key={n}
              label={`${n}`}
              selected={strings.length === n}
              disabled={n === 5 && strings.length === 4 && strings[3] <= LOWEST}
              onPress={() => setCount(n)}
            />
          ))}
        </View>
      </View>
      <View>
        {strings.map((midi, i) => (
          <View key={i} style={[s.row, { minHeight: 52 }]}>
            <Text style={[s.label, { width: 52 }]}>String {i + 1}</Text>
            <StringLine index={i} style={{ flex: 1, marginHorizontal: 8 }} />
            <IconButton icon="remove" label={`Lower string ${i + 1} a semitone`} disabled={!canShift(i, -1)} onPress={() => shift(i, -1)} />
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: C.text, fontSize: 18, fontFamily: F.mono, width: 52, textAlign: 'center' }}
            >
              {noteName(midi)}
            </Text>
            <IconButton icon="add" label={`Raise string ${i + 1} a semitone`} disabled={!canShift(i, 1)} onPress={() => shift(i, 1)} />
          </View>
        ))}
      </View>
      {note && <Text style={s.body}>{note}</Text>}
      <Button kind="primary" label="Use this tuning" onPress={() => { onApply(preset ?? { name: 'Custom', strings }); onClose(); }} />
    </Sheet>
  );
}
