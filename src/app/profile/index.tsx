import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { AppHeader } from '@/components/ui/AppHeader';
import { PrimaryButton, SecondaryButton } from '@/components/ui/Buttons';
import { ConfirmationModal, Toast } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { clearAllLocalUserData } from '@/database/repositories';
import { useAppAuth } from '@/features/auth/AuthContext';
import {
  useCustomPatterns,
  useFavoritePatternIds,
  useLearningStats,
  useTranslationHistory,
} from '@/hooks/useDataQueries';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { isClerkConfigured, isSupabaseConfigured } from '@/schemas/env';
import { synchronizeLocalWithCloud } from '@/services/sync/syncService';
import { usePlaybackStore } from '@/store/playbackStore';
import { Colors } from '@/theme/tokens';

export default function ProfileScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isConnected } = useNetworkStatus();
  const { isSignedIn, displayName, email, getToken, signOut } = useAppAuth();

  const { data: history = [] } = useTranslationHistory();
  const { data: customPatterns = [] } = useCustomPatterns();
  const { data: favoriteIds = [] } = useFavoritePatternIds();
  const { analytics } = useLearningStats();
  const capabilities = usePlaybackStore((s) => s.capabilities);

  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncTone, setSyncTone] = useState<'success' | 'info' | 'warning' | 'error'>('info');
  const [syncing, setSyncing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const handleSyncNow = async () => {
    if (syncing) return;
    setSyncing(true);
    setSyncMessage(null);
    const report = await synchronizeLocalWithCloud({
      getToken,
      profile: { displayName, email, avatarUrl: null },
    });
    setSyncing(false);
    setSyncMessage(report.message);
    setSyncTone(
      report.status === 'synced'
        ? 'success'
        : report.status === 'error'
          ? 'error'
          : 'info'
    );
    if (report.status === 'synced') {
      await queryClient.invalidateQueries();
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSyncMessage(null);
    try {
      await signOut();
      setSyncTone('info');
      setSyncMessage('Signed out. Your patterns stay saved on this device.');
    } catch {
      setSyncTone('error');
      setSyncMessage("We couldn't sign you out right now. Please try again.");
    } finally {
      setSigningOut(false);
    }
  };

  const handleClearLocalData = async () => {
    setConfirmClearOpen(false);
    try {
      await clearAllLocalUserData();
      await queryClient.invalidateQueries();
      setSyncTone('info');
      setSyncMessage('All local history, custom patterns, and learning logs on this device were cleared.');
    } catch {
      setSyncTone('error');
      setSyncMessage("We couldn't clear your device data right now. Please try again.");
    }
  };

  return (
    <ScreenContainer bottomInsetPad={40}>
      <AppHeader
        title="Profile & Settings"
        showBack
        badgeText={isSignedIn ? 'Signed In' : 'Guest'}
        badgeTone={isSignedIn ? 'mint' : 'sky'}
      />

      <View className="px-section gap-standard">
        {/* Identity Card */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <View className="flex-row items-center gap-compact">
            <View className="w-12 h-12 rounded-full bg-soft-mint border border-border items-center justify-center shrink-0">
              <MaterialIcons name="person" size={24} color={Colors.primary} />
            </View>
            <View className="flex-1">
              <Text className="font-headline text-headline-md text-on-surface">
                {isSignedIn ? displayName || 'Vibro Member' : 'Guest Mode'}
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                {isSignedIn
                  ? email || 'Authenticated Clerk account'
                  : 'Core features run offline. Sign in to sync patterns and quiz progress.'}
              </Text>
            </View>
          </View>

          {isSignedIn ? (
            <View className="flex-row gap-sm">
              <View className="flex-1">
                <SecondaryButton
                  label="Account"
                  icon="manage-accounts"
                  compact
                  onPress={() => router.push('/profile/account')}
                />
              </View>
              <View className="flex-1">
                <SecondaryButton
                  label={signingOut ? 'Signing Out...' : 'Sign Out'}
                  icon="logout"
                  compact
                  disabled={signingOut}
                  onPress={handleSignOut}
                />
              </View>
            </View>
          ) : (
            <View className="gap-sm">
              <PrimaryButton
                label="Sign In"
                icon="login"
                onPress={() => router.push('/auth/sign-in')}
              />
              <SecondaryButton
                label="Create Account"
                icon="person-add"
                onPress={() => router.push('/auth/sign-up')}
              />
              {!isClerkConfigured() ? (
                <Text className="font-body text-body-sm text-on-surface-variant">
                  Note: Cloud sign-in is not configured in this build; Guest mode remains fully
                  available offline.
                </Text>
              ) : null}
            </View>
          )}
        </View>

        {/* Local Stats */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <Text className="font-headline text-headline-sm text-on-surface">Your Activity</Text>
          <View className="flex-row gap-minimal">
            <View className="flex-1 bg-pale-mint rounded-sm px-minimal py-sm items-center">
              <Text
                className="font-headline text-headline-md text-primary"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {history.length}
              </Text>
              <Text
                className="font-label text-label-xs text-on-surface-variant text-center"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                History
              </Text>
            </View>
            <View className="flex-1 bg-pale-mint rounded-sm px-minimal py-sm items-center">
              <Text
                className="font-headline text-headline-md text-primary"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {customPatterns.length}
              </Text>
              <Text
                className="font-label text-label-xs text-on-surface-variant text-center"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                Custom
              </Text>
            </View>
            <View className="flex-1 bg-pale-mint rounded-sm px-minimal py-sm items-center">
              <Text
                className="font-headline text-headline-md text-primary"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {favoriteIds.length}
              </Text>
              <Text
                className="font-label text-label-xs text-on-surface-variant text-center"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                Saved
              </Text>
            </View>
            <View className="flex-1 bg-pale-mint rounded-sm px-minimal py-sm items-center">
              <Text
                className="font-headline text-headline-md text-primary"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {analytics.totalSessions}
              </Text>
              <Text
                className="font-label text-label-xs text-on-surface-variant text-center"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                Quizzes
              </Text>
            </View>
          </View>
        </View>

        {/* Cloud Sync & Diagnostics */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <View className="flex-row items-center justify-between">
            <Text className="font-headline text-headline-sm text-on-surface">
              Sync & Hardware Status
            </Text>
            <View className="px-compact py-minimal rounded-full bg-pale-mint">
              <Text className="font-label text-label-xs text-on-surface">
                {isConnected ? 'Online' : 'Offline'}
              </Text>
            </View>
          </View>

          <Text className="font-body text-body-sm text-on-surface-variant">
            Vibration motor:{' '}
            {capabilities?.nativeModuleAvailable
              ? capabilities.hasAmplitudeControl
                ? 'Full strength & rhythm support'
                : 'Standard rhythm support'
              : 'Basic vibration mode'}
          </Text>
          <Text className="font-body text-body-sm text-on-surface-variant">
            Cloud backup: {isSupabaseConfigured() ? 'Connected' : 'Saved on this device only'}
          </Text>

          {isSignedIn ? (
            <SecondaryButton
              label={syncing ? 'Synchronizing...' : 'Sync Local Data Now'}
              icon="sync"
              tone="mint"
              disabled={syncing}
              onPress={handleSyncNow}
            />
          ) : null}

          {syncMessage ? <Toast message={syncMessage} tone={syncTone} /> : null}
        </View>

        {/* Navigation Links */}
        <View className="bg-pure-white border border-border rounded-md overflow-hidden">
          <Pressable
            onPress={() => router.push('/profile/settings')}
            accessibilityRole="button"
            className="px-standard py-compact flex-row items-center justify-between gap-sm border-b border-border active:bg-pale-mint"
          >
            <View className="flex-row items-center gap-compact flex-1">
              <MaterialIcons name="tune" size={20} color={Colors.primary} />
              <Text className="font-label-bold text-label-lg text-on-surface flex-1">
                Haptic & Accessibility Settings
              </Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={Colors.onSurfaceVariant} />
          </Pressable>

          <Pressable
            onPress={() => router.push('/patterns/custom')}
            accessibilityRole="button"
            className="px-standard py-compact flex-row items-center justify-between gap-sm border-b border-border active:bg-pale-mint"
          >
            <View className="flex-row items-center gap-compact flex-1">
              <MaterialIcons name="vibration" size={20} color={Colors.primary} />
              <Text className="font-label-bold text-label-lg text-on-surface flex-1">
                Manage Custom Patterns
              </Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={Colors.onSurfaceVariant} />
          </Pressable>

          <Pressable
            onPress={() => setConfirmClearOpen(true)}
            accessibilityRole="button"
            className="px-standard py-compact flex-row items-center justify-between gap-sm active:bg-soft-sky"
          >
            <View className="flex-row items-center gap-compact flex-1">
              <MaterialIcons name="delete-outline" size={20} color={Colors.error} />
              <Text className="font-label-bold text-label-lg text-error flex-1">
                Clear Local Device Data
              </Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={Colors.error} />
          </Pressable>
        </View>

        {/* Privacy Notice */}
        <View className="bg-pale-mint border border-border rounded-md p-standard gap-sm">
          <Text className="font-label-bold text-label-md text-on-surface">
            Your Privacy Matters
          </Text>
          <Text className="font-body text-body-sm text-on-surface-variant leading-relaxed">
            Your privacy is important to us. Your saved haptic patterns, favourites, history, and
            learning activity are stored on your device, and can also sync to your account when you
            sign in for cloud backup. When AI assistance is used online, your message text is
            processed to understand its meaning and create relevant haptic feedback.
          </Text>
          <Text className="font-body text-body-sm text-on-surface-variant leading-relaxed">
            Vibro is designed to support accessible everyday communication, with your privacy
            and control in mind.
          </Text>
        </View>
      </View>

      <ConfirmationModal
        visible={confirmClearOpen}
        title="Clear All Local Data?"
        message="This permanently removes your local translation history, custom patterns, favourites, and learning logs from this device."
        confirmLabel="Clear Device Data"
        destructive
        onConfirm={handleClearLocalData}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </ScreenContainer>
  );
}
