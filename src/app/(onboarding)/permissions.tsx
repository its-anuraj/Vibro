import React, { useEffect } from 'react';
import { Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { AppHeader } from '@/components/ui/AppHeader';
import { PrimaryButton, SecondaryButton } from '@/components/ui/Buttons';
import { Toast } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { OFFICIAL_PATTERNS } from '@/constants/patterns';
import { encodeSemanticMeaning } from '@/features/haptics/engine/encoder';
import {
  playHapticPattern,
  refreshHardwareCapabilities,
  stopPlayback,
} from '@/features/haptics/playback/coordinator';
import { useNotificationStore } from '@/store/notificationStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { Colors } from '@/theme/tokens';

export default function OnboardingPermissionsScreen() {
  const router = useRouter();
  const updatePreferences = usePreferencesStore((s) => s.updatePreferences);
  const capabilities = usePlaybackStore((s) => s.capabilities);
  const status = usePlaybackStore((s) => s.status);
  const statusMessage = usePlaybackStore((s) => s.statusMessage);
  const notificationStatus = useNotificationStore((s) => s.status);
  const refreshNotificationStatus = useNotificationStore((s) => s.refreshStatus);
  const openAccessSettings = useNotificationStore((s) => s.openAccessSettings);

  useEffect(() => {
    refreshHardwareCapabilities();
    void refreshNotificationStatus();
    return () => {
      stopPlayback('idle', { ownerId: 'screen_onboarding_permissions' });
    };
  }, [refreshNotificationStatus]);

  const handleTestPulse = async () => {
    const sample = encodeSemanticMeaning(OFFICIAL_PATTERNS[0].semantic);
    await playHapticPattern(sample, {
      ownerId: 'screen_onboarding_permissions',
      source: 'user',
    });
  };

  const handleFinish = async () => {
    stopPlayback('idle', { ownerId: 'screen_onboarding_permissions' });
    await updatePreferences({ onboardingCompleted: true });
    router.replace('/(tabs)');
  };

  return (
    <ScreenContainer showOfflineBanner={false}>
      <AppHeader
        title="Device Readiness"
        subtitle="Verify how tactile patterns feel on this phone."
        showBack
      />

      <View className="px-section gap-standard flex-1 justify-between pb-compact">
        <View className="gap-compact">
          <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
            <View className="flex-row items-center gap-compact">
              <View className="w-11 h-11 rounded-sm bg-soft-mint items-center justify-center shrink-0">
                <MaterialIcons name="smartphone" size={22} color={Colors.primary} />
              </View>
              <View className="flex-1">
                <Text className="font-headline text-headline-sm text-on-surface">
                  Vibration Hardware Check
                </Text>
                <Text className="font-body text-body-sm text-on-surface-variant">
                  {capabilities?.platform === 'android'
                    ? `Android API ${capabilities.sdkInt ?? 'Standard'}`
                    : capabilities?.platform ?? 'Checking device...'}
                </Text>
              </View>
            </View>

            <View className="bg-pale-mint rounded-sm p-compact gap-minimal">
              <Text className="font-label text-label-sm text-on-surface">
                Motor Detected: {capabilities?.hasVibrator ? 'Yes' : 'No / Unavailable'}
              </Text>
              <Text className="font-label text-label-sm text-on-surface">
                Amplitude Control:{' '}
                {capabilities?.hasAmplitudeControl
                  ? 'Supported'
                  : 'Timing-only fallback (supported)'}
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant pt-minimal">
                {capabilities?.reason}
              </Text>
            </View>

            <SecondaryButton
              label={status === 'playing' ? 'Stop Test Pulse' : 'Test Sample Pattern (Left Turn)'}
              icon={status === 'playing' ? 'stop' : 'vibration'}
              tone="mint"
              onPress={() => {
                if (status === 'playing') {
                  stopPlayback('stopped', { ownerId: 'screen_onboarding_permissions' });
                } else {
                  void handleTestPulse();
                }
              }}
            />

            {statusMessage &&
            status !== 'idle' &&
            status !== 'validating' &&
            status !== 'stopping' ? (
              <Toast
                message={statusMessage}
                tone={
                  status === 'error'
                    ? 'error'
                    : status === 'unsupported'
                      ? 'warning'
                      : 'success'
                }
              />
            ) : null}
          </View>

          <View className="bg-soft-sky border border-border rounded-md p-standard gap-sm">
            <View className="flex-row items-center gap-sm">
              <MaterialIcons name="notifications-active" size={18} color={Colors.onSoftSky} />
              <Text className="font-label-bold text-label-md text-on-soft-sky">
                Android Notification Access (Optional)
              </Text>
            </View>
            <Text className="font-body text-body-sm text-on-soft-sky">
              {!notificationStatus.supported
                ? 'Vibro translates incoming Android notifications privately on device. On this platform, Voice controls and message translation remain ready to use.'
                : notificationStatus.permissionGranted
                  ? 'Notification Access is enabled — manage automatic notification haptics, quiet hours, and intensity anytime in Settings.'
                  : 'Allow Notification Access so Vibro can convert messages, OTPs, payments, and calls into touch privately on your device. You can skip and enable it later in Settings.'}
            </Text>
            {notificationStatus.supported && !notificationStatus.permissionGranted ? (
              <SecondaryButton
                label="Open Notification Access Settings"
                icon="settings"
                compact
                onPress={() => void openAccessSettings()}
              />
            ) : null}
          </View>

          <View className="bg-soft-sky border border-border rounded-md p-standard gap-minimal">
            <View className="flex-row items-center gap-sm">
              <MaterialIcons name="info-outline" size={18} color={Colors.onSoftSky} />
              <Text className="font-label-bold text-label-md text-on-soft-sky">
                Accessibility Note
              </Text>
            </View>
            <Text className="font-body text-body-sm text-on-soft-sky">
              Vibro is a supplemental tactile communication channel. It does not replace
              emergency alerts, medical alarms, or primary safety systems, and physical feel
              varies by device motor.
            </Text>
          </View>
        </View>

        <View className="gap-sm">
          <PrimaryButton label="Start Using Vibro" icon="check" onPress={handleFinish} />
          <SecondaryButton label="Skip for Now" compact onPress={handleFinish} />
        </View>
      </View>
    </ScreenContainer>
  );
}
