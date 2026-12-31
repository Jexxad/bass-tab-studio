import { IBMPlexMono_500Medium } from '@expo-google-fonts/ibm-plex-mono/500Medium';
import { IBMPlexSans_400Regular } from '@expo-google-fonts/ibm-plex-sans/400Regular';
import { IBMPlexSans_500Medium } from '@expo-google-fonts/ibm-plex-sans/500Medium';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { useTabStore } from '@/store/useTabStore';
import { C } from '@/utils/theme';

export default function Layout() {
  const loadSongs = useTabStore((st) => st.loadSongs);
  useEffect(() => {
    loadSongs();
  }, [loadSongs]);
  // A failed font load falls back to the system font instead of blocking the app.
  const [fontsLoaded, fontError] = useFonts({ IBMPlexMono_500Medium, IBMPlexSans_400Regular, IBMPlexSans_500Medium });
  if (!fontsLoaded && !fontError) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: 'fade_from_bottom' }} />
    </GestureHandlerRootView>
  );
}
