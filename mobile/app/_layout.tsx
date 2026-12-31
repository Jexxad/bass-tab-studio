import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { useTabStore } from '@/store/useTabStore';
import { C } from '@/utils/theme';

export default function Layout() {
  const loadSongs = useTabStore((st) => st.loadSongs);
  useEffect(() => {
    loadSongs();
  }, [loadSongs]);
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: 'fade_from_bottom' }} />
    </GestureHandlerRootView>
  );
}
