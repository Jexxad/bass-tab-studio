import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { positions } from '@/utils/recalculateTab';
import { C, F } from '@/utils/theme';
import { noteName } from '@/utils/tunings';
import type { TabNote, Technique } from '@/utils/types';
import { Button, IconButton, Pill, s, Sheet } from './ui';

export const TECHNIQUE_LABELS: Record<Technique, string> = {
  normal: 'Plucked',
  slide: 'Slide into',
  hammer_on: 'Hammer-on',
  pull_off: 'Pull-off',
  dead_note: 'Dead note',
};

interface Props {
  note: TabNote | null;
  strings: number[];
  /** Strings already holding another note at the same moment. */
  takenStrings: number[];
  onSave: (note: TabNote) => void;
  onDelete: (note: TabNote) => void;
  onClose: () => void;
}

export function NoteEditorModal({ note, strings, takenStrings, onSave, onDelete, onClose }: Props) {
  const [draft, setDraft] = useState(note);
  useEffect(() => {
    if (note) setDraft(note);
  }, [note]);
  if (!draft) return null;

  const place = (string: number, fret: number) => {
    Haptics.selectionAsync();
    setDraft({ ...draft, string, fret, midi: strings[string - 1] + fret });
  };
  const elsewhere = positions(draft.midi, strings).filter(
    (p) => p.string !== draft.string && !takenStrings.includes(p.string),
  );

  return (
    <Sheet visible={!!note} title={`Bar ${draft.measure} · ${noteName(draft.midi)}`} onClose={onClose}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.label}>Fret</Text>
        <View style={s.row}>
          <IconButton icon="remove" label="Fret down" disabled={draft.fret <= 0} onPress={() => place(draft.string, draft.fret - 1)} />
          <Text
            accessibilityLiveRegion="polite"
            accessibilityLabel={`Fret ${draft.fret}`}
            style={{ color: C.text, fontSize: 28, fontFamily: F.mono, width: 52, textAlign: 'center' }}
          >
            {draft.fret}
          </Text>
          <IconButton icon="add" label="Fret up" disabled={draft.fret >= 24} onPress={() => place(draft.string, draft.fret + 1)} />
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <Text style={s.label}>String</Text>
        <View style={s.wrap}>
          {strings.map((open, i) => (
            <Pill
              key={i}
              label={noteName(open)}
              string={i}
              selected={draft.string === i + 1}
              disabled={takenStrings.includes(i + 1)}
              onPress={() => place(i + 1, draft.fret)}
            />
          ))}
        </View>
      </View>
      {elsewhere.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text style={s.label}>Play the same {noteName(draft.midi)} elsewhere</Text>
          <View style={s.wrap}>
            {elsewhere.map((p) => (
              <Pill
                key={p.string}
                label={`${noteName(strings[p.string - 1])} string, fret ${p.fret}`}
                selected={false}
                onPress={() => place(p.string, p.fret)}
              />
            ))}
          </View>
        </View>
      )}
      <View style={{ gap: 8 }}>
        <Text style={s.label}>Technique</Text>
        <View style={s.wrap}>
          {(Object.keys(TECHNIQUE_LABELS) as Technique[]).map((technique) => (
            <Pill
              key={technique}
              label={TECHNIQUE_LABELS[technique]}
              selected={draft.technique === technique}
              onPress={() => setDraft({ ...draft, technique })}
            />
          ))}
        </View>
      </View>
      <View style={s.row}>
        <Button kind="danger" icon="trash-outline" label="Delete" onPress={() => onDelete(draft)} />
        <View style={{ flex: 1 }}>
          <Button kind="primary" label="Save note" onPress={() => onSave(draft)} />
        </View>
      </View>
    </Sheet>
  );
}
