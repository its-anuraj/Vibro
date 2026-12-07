import '../global.css';
import React, { useEffect } from 'react';
import { AppState } from 'react-native';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppAuthProvider, useAppAuth } from '@/features/auth/AuthContext';
import { refreshHardwareCapabilities, stopPlayback } from '@/features/haptics/playback/coordinator';
import { useNotificationBridge } from '@/hooks/useNotificationBridge';
import { synchronizeLocalWithCloud } from '@/services/sync/syncService';
import { refreshAvailableSpeechVoices, stopAllVoiceAndAudio } from '@/services/voice/speechService';
import { usePreferencesStore } from '@/store/preferencesStore';
import { Colors } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 1000 * 30,
    },
  },
});

function AppBootstrap() {
  const hydratePreferences = usePreferencesStore((s) => s.hydrate);
  const { isLoaded, isSignedIn, userId, displayName, email, avatarUrl, getToken } = useAppAuth();
  useNotificationBridge();

  useEffect(() => {
    hydratePreferences();
    refreshHardwareCapabilities();
    void refreshAvailableSpeechVoices(false);

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        stopPlayback('stopped', { onlyIfSourceIn: ['user', 'learning'] });
        void stopAllVoiceAndAudio();
      } else if (state === 'active') {
        refreshHardwareCapabilities();
        void refreshAvailableSpeechVoices(true);
      }
    });
    return () => sub.remove();
  }, [hydratePreferences]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !userId) return;
    synchronizeLocalWithCloud({
      getToken,
      profile: { displayName, email, avatarUrl },
    }).catch(() => undefined);
  }, [isLoaded, isSignedIn, userId, displayName, email, avatarUrl, getToken]);

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: Colors.surface },
        animation: 'fade',
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="(onboarding)/welcome" />
      <Stack.Screen name="(onboarding)/permissions" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="translator/index" />
      <Stack.Screen name="translator/result" />
      <Stack.Screen name="patterns/index" />
      <Stack.Screen name="patterns/[patternId]" />
      <Stack.Screen name="patterns/custom/index" />
      <Stack.Screen name="patterns/custom/editor" />
      <Stack.Screen name="learn/[levelId]" />
      <Stack.Screen name="quiz/index" />
      <Stack.Screen name="quiz/session" />
      <Stack.Screen name="quiz/results" />
      <Stack.Screen name="profile/index" />
      <Stack.Screen name="profile/settings" />
      <Stack.Screen name="profile/account" />
      <Stack.Screen name="notifications" />
      <Stack.Screen name="auth/sign-in" />
      <Stack.Screen name="auth/sign-up" />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  const hydrated = usePreferencesStore((s) => s.hydrated);
  const hydrate = usePreferencesStore((s) => s.hydrate);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    if ((fontsLoaded || fontError) && hydrated) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [fontsLoaded, fontError, hydrated]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AppAuthProvider>
          <StatusBar style="dark" />
          <AppBootstrap />
        </AppAuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
