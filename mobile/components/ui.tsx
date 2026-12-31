import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C, F, gauge, NICKEL } from '@/utils/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

interface ButtonProps {
  label: string;
  onPress: () => void;
  icon?: IconName;
  kind?: 'primary' | 'plain' | 'danger';
  busy?: boolean;
  disabled?: boolean;
}

export function Button({ label, onPress, icon, kind = 'plain', busy, disabled }: ButtonProps) {
  const color = kind === 'primary' ? C.onLight : kind === 'danger' ? C.danger : C.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        kind === 'primary' && { backgroundColor: C.text },
        (pressed || disabled) && { opacity: 0.55 },
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={color} /> : icon && <Ionicons name={icon} size={20} color={color} />}
      <Text style={[s.buttonText, { color }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, color = C.text, disabled, active }: {
  /** An icon name, or a drawn glyph. */
  icon: IconName | ReactElement; label: string; onPress: () => void; color?: string; disabled?: boolean; active?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: active }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.iconButton, active && { backgroundColor: C.raised }, (pressed || disabled) && { opacity: 0.4 }]}
    >
      {typeof icon === 'string' ? <Ionicons name={icon} size={20} color={color} /> : icon}
    </Pressable>
  );
}

/** A piece of string at its real relative thickness. */
export const StringLine = ({ index, style }: { index: number; style?: ViewStyle }) => (
  <View style={[{ height: gauge(index), backgroundColor: NICKEL }, style]} />
);

/** Four strings crossing two frets. */
export const FretboardGlyph = () => (
  <View style={{ width: 20, height: 20, justifyContent: 'space-evenly' }}>
    {[0, 1, 2, 3].map((i) => <View key={i} style={{ height: 1 + i * 0.5, backgroundColor: C.text }} />)}
    {[6, 13].map((left) => <View key={left} style={{ position: 'absolute', left, top: 0, bottom: 0, width: 1.5, backgroundColor: C.text }} />)}
  </View>
);

export function Pill({ label, selected, onPress, disabled, string }: {
  label: string; selected: boolean; onPress: () => void; disabled?: boolean;
  /** Draws this string (0 is the highest) under the label. */
  string?: number;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.pill,
        selected && { backgroundColor: C.raised },
        (pressed || disabled) && { opacity: 0.4 },
      ]}
    >
      <Text style={[s.pillText, selected && { color: C.text }]}>{label}</Text>
      {string !== undefined && <StringLine index={string} style={{ width: 28, opacity: selected ? 1 : 0.6 }} />}
    </Pressable>
  );
}

export function Sheet({ visible, title, onClose, children }: {
  visible: boolean; title: string; onClose: () => void; children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: '#000A' }]} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { paddingBottom: insets.bottom + 16, marginTop: insets.top + 24 }]} accessibilityViewIsModal>
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle} accessibilityRole="header">{title}</Text>
            <IconButton icon="close" label="Close" onPress={onClose} color={C.dim} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 16, paddingTop: 8 }}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export const s = StyleSheet.create({
  button: {
    minHeight: 48, paddingHorizontal: 16, borderRadius: 10, backgroundColor: C.rest,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  buttonText: { fontSize: 15, fontFamily: F.medium, flexShrink: 1 },
  iconButton: { width: 48, height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  pill: {
    minHeight: 48, minWidth: 48, paddingHorizontal: 16, borderRadius: 10, backgroundColor: C.rest,
    alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  pillText: { color: C.dim, fontSize: 14, fontFamily: F.medium },
  sheet: {
    backgroundColor: C.card, borderTopLeftRadius: 16, borderTopRightRadius: 16,
    paddingHorizontal: 20, paddingTop: 8, flexShrink: 1,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginRight: -12 },
  sheetTitle: { color: C.text, fontSize: 18, fontFamily: F.medium },
  label: { color: C.dim, fontSize: 13, fontFamily: F.sans },
  body: { color: C.dim, fontFamily: F.sans, fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
