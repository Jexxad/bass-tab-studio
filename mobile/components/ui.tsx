import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C } from '@/utils/theme';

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
  const color = kind === 'primary' ? C.onMint : kind === 'danger' ? C.danger : C.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        kind === 'primary' && { backgroundColor: C.mint, borderColor: C.mint },
        (pressed || disabled) && { opacity: 0.55 },
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={color} /> : icon && <Ionicons name={icon} size={18} color={color} />}
      <Text style={[s.buttonText, { color }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, color = C.text, disabled, active }: {
  icon: IconName; label: string; onPress: () => void; color?: string; disabled?: boolean; active?: boolean;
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
      <Ionicons name={icon} size={22} color={color} />
    </Pressable>
  );
}

export function Pill({ label, selected, onPress, disabled }: {
  label: string; selected: boolean; onPress: () => void; disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.pill,
        selected && { borderColor: C.mint, backgroundColor: '#0E2B26' },
        (pressed || disabled) && { opacity: 0.4 },
      ]}
    >
      <Text style={[s.pillText, selected && { color: C.mint }]}>{label}</Text>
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
    minHeight: 48, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.raised,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  buttonText: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  iconButton: { width: 48, height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  pill: {
    minHeight: 48, minWidth: 48, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: C.line,
    backgroundColor: C.card, alignItems: 'center', justifyContent: 'center',
  },
  pillText: { color: C.text, fontSize: 14, fontWeight: '600' },
  sheet: {
    backgroundColor: C.card, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderTopWidth: 1, borderColor: C.line,
    paddingHorizontal: 20, paddingTop: 8, flexShrink: 1,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginRight: -12 },
  sheetTitle: { color: C.text, fontSize: 18, fontWeight: '700' },
  label: { color: C.dim, fontSize: 13, fontWeight: '600' },
  body: { color: C.dim, fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
