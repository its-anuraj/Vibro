import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { QueryClientContext } from '@tanstack/react-query';
import { Href, useRouter } from 'expo-router';
import { clearAllLocalUserData } from '@/database/repositories';
import { AppHeader } from '@/components/ui/AppHeader';
import { PrimaryButton, SecondaryButton } from '@/components/ui/Buttons';
import { ConfirmationModal, Toast } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { TalkBackGuideModal } from '@/features/accessibility/TalkBackGuideModal';
import {
  announceAccessibilityMessage,
  openSystemAccessibilityOrAppSettings,
} from '@/features/accessibility/accessibilityService';
import {
  ACCESSIBILITY_PROFILE_DEFS,
  AccessibilityProfile,
  getAccessibleTheme,
  SPEECH_LANGUAGE_OPTIONS,
  SPEECH_RATE_OPTIONS,
  TEXT_SCALE_OPTIONS,
  TextScaleOption,
} from '@/features/accessibility/profiles';
import { useScreenReaderStatus } from '@/features/accessibility/useScreenReaderStatus';
import { useAppAuth } from '@/features/auth/AuthContext';
import { playStandardSignal } from '@/features/haptics/playback/coordinator';
import { syncPreferencesToNativeListener } from '@/features/notifications/processor';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { isClerkConfigured, isSupabaseConfigured } from '@/schemas/env';
import { synchronizeLocalWithCloud } from '@/services/sync/syncService';
import {
  replayLastSpeech,
  requestVoiceCommandPermission,
  speakAccessible,
  stopSpeech,
} from '@/services/voice/speechService';
import { useNotificationStore } from '@/store/notificationStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { useSpeechStore } from '@/store/speechStore';
import { Colors } from '@/theme/tokens';
import { PatternSpeed } from '@/types/haptics';

type IconName = React.ComponentProps<typeof MaterialIcons>['name'];
type StrengthLevel = 0.5 | 0.75 | 1.0;

interface FeedbackState {
  message: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}

const PRESET_OPTIONS: {
  id: AccessibilityProfile;
  label: string;
  description: string;
}[] = [
  {
    id: 'standard',
    label: 'Default',
    description: 'Balanced vibration, voice, and display.',
  },
  {
    id: 'blind',
    label: 'Screen Reader',
    description: 'Spoken guidance, larger text, and stronger borders.',
  },
  {
    id: 'deaf_hoh',
    label: 'Deaf / HoH',
    description: 'Stronger repeated vibrations without automatic speech.',
  },
  {
    id: 'touch_first',
    label: 'Touch-First',
    description: 'Slower pulses, extra-large text, and fewer animations.',
  },
];

const TEXT_SCALE_LABELS: Record<TextScaleOption, string> = {
  1.0: 'Normal',
  1.15: 'Large',
  1.3: 'Extra Large',
};

const STRENGTH_OPTIONS: { value: StrengthLevel; label: string }[] = [
  { value: 0.5, label: 'Gentle' },
  { value: 0.75, label: 'Medium' },
  { value: 1.0, label: 'Strong' },
];

function resolveStrengthBucket(strength: number): StrengthLevel {
  if (strength <= 0.62) return 0.5;
  if (strength < 0.88) return 0.75;
  return 1.0;
}

const SPEED_OPTIONS: { value: PatternSpeed; label: string }[] = [
  { value: 'slow', label: 'Slow' },
  { value: 'normal', label: 'Normal' },
  { value: 'fast', label: 'Fast' },
];

const REPEAT_OPTIONS: { value: 1 | 2 | 3; label: string }[] = [
  { value: 1, label: '1x' },
  { value: 2, label: '2x' },
  { value: 3, label: '3x' },
];

function formatHour(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  if (normalized === 0) return '12:00 AM';
  if (normalized < 12) return `${normalized}:00 AM`;
  if (normalized === 12) return '12:00 PM';
  return `${normalized - 12}:00 PM`;
}

function resolveAppVersion(): string {
  try {
    return Constants?.expoConfig?.version ?? '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function getInitials(name: string | null | undefined, email: string | null | undefined): string {
  const source = (name || email || 'Guest').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function SectionHeading({
  title,
  textScale,
  highContrastMode,
}: {
  title: string;
  textScale: TextScaleOption;
  highContrastMode: boolean;
}) {
  const theme = getAccessibleTheme(highContrastMode, textScale);
  return (
    <Text
      accessibilityRole="header"
      className="font-label-bold text-label-md uppercase tracking-wider text-on-surface-variant px-minimal"
      style={{
        fontSize: theme.scaleFont(12),
        lineHeight: theme.scaleFont(16),
        color: highContrastMode ? theme.primaryText : theme.secondaryText,
      }}
    >
      {title}
    </Text>
  );
}

function SettingsCard({
  children,
  highContrastMode,
  textScale,
}: {
  children: React.ReactNode;
  highContrastMode: boolean;
  textScale: TextScaleOption;
}) {
  const theme = getAccessibleTheme(highContrastMode, textScale);
  return (
    <View
      className="bg-pure-white rounded-md border border-border overflow-hidden"
      style={
        highContrastMode
          ? {
              borderColor: theme.borderColor,
              borderWidth: theme.borderWidth,
            }
          : undefined
      }
    >
      {children}
    </View>
  );
}

function SettingsDivider({ highContrastMode }: { highContrastMode: boolean }) {
  return (
    <View
      className="h-[1px] mx-standard"
      style={{
        backgroundColor: highContrastMode ? '#94A3B8' : '#E2EAE6',
      }}
    />
  );
}

function SettingsToggleRow({
  label,
  subtitle,
  value,
  onValueChange,
  accessibilityLabel,
  textScale,
  highContrastMode,
  disabled = false,
}: {
  label: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  accessibilityLabel?: string;
  textScale: TextScaleOption;
  highContrastMode: boolean;
  disabled?: boolean;
}) {
  const theme = getAccessibleTheme(highContrastMode, textScale);
  return (
    <View className={`px-standard py-compact flex-row items-center justify-between gap-compact ${disabled ? 'opacity-60' : ''}`}>
      <View className="flex-1 gap-minimal">
        <Text
          className="font-label-bold text-label-lg text-on-surface"
          style={{
            fontSize: theme.scaleFont(15),
            lineHeight: theme.scaleFont(21),
            color: theme.primaryText,
          }}
        >
          {label}
        </Text>
        {subtitle ? (
          <Text
            className="font-body text-body-sm text-on-surface-variant"
            style={{
              fontSize: theme.scaleFont(13),
              lineHeight: theme.scaleFont(18),
              color: theme.secondaryText,
            }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ checked: value, disabled }}
        trackColor={{ false: '#CBD5E1', true: theme.primaryBg }}
        thumbColor={Colors.pureWhite}
      />
    </View>
  );
}

function SettingsNavigationRow({
  icon,
  label,
  subtitle,
  valueText,
  onPress,
  accessibilityLabel,
  destructive = false,
  textScale,
  highContrastMode,
  loading = false,
}: {
  icon: IconName;
  label: string;
  subtitle?: string;
  valueText?: string;
  onPress: () => void;
  accessibilityLabel?: string;
  destructive?: boolean;
  textScale: TextScaleOption;
  highContrastMode: boolean;
  loading?: boolean;
}) {
  const theme = getAccessibleTheme(highContrastMode, textScale);
  const iconColor = destructive ? Colors.error : theme.primaryBg;
  const iconBg = destructive ? 'bg-soft-sky' : 'bg-pale-mint';

  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: loading, busy: loading }}
      className="px-standard py-compact flex-row items-center justify-between gap-compact active:bg-pale-mint"
    >
      <View className="flex-row items-center gap-compact flex-1">
        <View className={`w-9 h-9 rounded-full items-center justify-center shrink-0 ${iconBg}`}>
          {loading ? (
            <ActivityIndicator size="small" color={iconColor} />
          ) : (
            <MaterialIcons name={icon} size={18} color={iconColor} />
          )}
        </View>
        <View className="flex-1 gap-minimal">
          <Text
            className={`font-label-bold text-label-lg ${destructive ? 'text-error' : 'text-on-surface'}`}
            style={{
              fontSize: theme.scaleFont(15),
              lineHeight: theme.scaleFont(21),
              color: destructive ? Colors.error : theme.primaryText,
            }}
          >
            {label}
          </Text>
          {subtitle ? (
            <Text
              className="font-body text-body-sm text-on-surface-variant"
              style={{
                fontSize: theme.scaleFont(12.5),
                lineHeight: theme.scaleFont(17),
                color: theme.secondaryText,
              }}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>

      <View className="flex-row items-center gap-minimal shrink-0">
        {valueText ? (
          <Text
            className="font-label text-label-sm text-on-surface-variant"
            style={{
              fontSize: theme.scaleFont(12.5),
              color: theme.secondaryText,
            }}
          >
            {valueText}
          </Text>
        ) : null}
        <MaterialIcons
          name="chevron-right"
          size={20}
          color={destructive ? Colors.error : Colors.onSurfaceVariant}
        />
      </View>
    </Pressable>
  );
}

function SettingsChipRow<T extends string | number>({
  label,
  helperText,
  options,
  selectedValue,
  onSelect,
  accessibilityPrefix,
  textScale,
  highContrastMode,
  disabled = false,
}: {
  label: string;
  helperText?: string;
  options: { value: T; label: string }[];
  selectedValue: T;
  onSelect: (value: T, optionLabel: string) => void;
  accessibilityPrefix?: string;
  textScale: TextScaleOption;
  highContrastMode: boolean;
  disabled?: boolean;
}) {
  const theme = getAccessibleTheme(highContrastMode, textScale);
  return (
    <View className={`px-standard py-compact gap-sm ${disabled ? 'opacity-60' : ''}`}>
      <View className="gap-minimal">
        <Text
          className="font-label-bold text-label-lg text-on-surface"
          style={{
            fontSize: theme.scaleFont(15),
            lineHeight: theme.scaleFont(20),
            color: theme.primaryText,
          }}
        >
          {label}
        </Text>
        {helperText ? (
          <Text
            className="font-body text-body-sm text-on-surface-variant"
            style={{
              fontSize: theme.scaleFont(12.5),
              lineHeight: theme.scaleFont(17),
              color: theme.secondaryText,
            }}
          >
            {helperText}
          </Text>
        ) : null}
      </View>

      <View className="flex-row flex-wrap gap-sm">
        {options.map((opt) => {
          const active = opt.value === selectedValue;
          const a11yLabel = accessibilityPrefix
            ? `${accessibilityPrefix} ${opt.label}`
            : `${label} ${opt.label}`;
          return (
            <Pressable
              key={String(opt.value)}
              disabled={disabled}
              onPress={() => onSelect(opt.value, opt.label)}
              accessibilityRole="button"
              accessibilityLabel={a11yLabel}
              accessibilityState={{ selected: active, disabled }}
              className={`min-h-10 px-compact py-sm rounded-full border items-center justify-center ${
                active
                  ? 'bg-primary border-primary'
                  : 'bg-pale-mint border-border active:bg-soft-mint'
              }`}
              style={
                highContrastMode
                  ? {
                      borderColor: theme.borderColor,
                      borderWidth: 2,
                      backgroundColor: active ? theme.primaryBg : Colors.pureWhite,
                    }
                  : undefined
              }
            >
              <Text
                className={`font-label-bold text-label-md ${
                  active ? 'text-on-primary' : 'text-on-surface'
                }`}
                style={{
                  fontSize: theme.scaleFont(13),
                  color: active ? Colors.onPrimary : theme.primaryText,
                }}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function SettingsView({ showBack = false }: { showBack?: boolean }) {
  const router = useRouter();
  const queryClient = useContext(QueryClientContext);
  const auth = useAppAuth();
  const { isConnected } = useNetworkStatus();
  const screenReaderEnabled = useScreenReaderStatus();

  const vibrationEnabled = usePreferencesStore((s) => s.vibrationEnabled);
  const vibrationStrength = usePreferencesStore((s) => s.vibrationStrength);
  const patternSpeed = usePreferencesStore((s) => s.patternSpeed);
  const defaultRepetition = usePreferencesStore((s) => s.defaultRepetition);
  const quietHoursEnabled = usePreferencesStore((s) => s.quietHoursEnabled);
  const quietHoursStartHour = usePreferencesStore((s) => s.quietHoursStartHour);
  const quietHoursEndHour = usePreferencesStore((s) => s.quietHoursEndHour);
  const emergencyOverrideQuietHours = usePreferencesStore(
    (s) => s.emergencyOverrideQuietHours
  );
  const soundFeedbackEnabled = usePreferencesStore((s) => s.soundFeedbackEnabled);
  const speechFeedbackEnabled = usePreferencesStore((s) => s.speechFeedbackEnabled);
  const autoSpeakImportant = usePreferencesStore((s) => s.autoSpeakImportant);
  const voiceInputEnabled = usePreferencesStore((s) => s.voiceInputEnabled);
  const speechRate = usePreferencesStore((s) => s.speechRate);
  const speechLanguage = usePreferencesStore((s) => s.speechLanguage);
  const reducedMotion = usePreferencesStore((s) => s.reducedMotion);
  const hapticPreviewEnabled = usePreferencesStore((s) => s.hapticPreviewEnabled);
  const accessibilityProfile = usePreferencesStore((s) => s.accessibilityProfile);
  const textScale = usePreferencesStore((s) => s.textScale);
  const highContrastMode = usePreferencesStore((s) => s.highContrastMode);
  const updatePreferences = usePreferencesStore((s) => s.updatePreferences);
  const applyAccessibilityProfile = usePreferencesStore((s) => s.applyAccessibilityProfile);

  const notificationStatus = useNotificationStore((s) => s.status);
  const installedApps = useNotificationStore((s) => s.installedApps);
  const loadingApps = useNotificationStore((s) => s.loadingApps);
  const refreshStatus = useNotificationStore((s) => s.refreshStatus);
  const loadInstalledApps = useNotificationStore((s) => s.loadInstalledApps);
  const toggleAppPackage = useNotificationStore((s) => s.toggleAppPackage);
  const selectRecommendedApps = useNotificationStore((s) => s.selectRecommendedApps);
  const clearMonitoredApps = useNotificationStore((s) => s.clearMonitoredApps);
  const setMonitoringEnabled = useNotificationStore((s) => s.setMonitoringEnabled);
  const setBackgroundHapticsEnabled = useNotificationStore(
    (s) => s.setBackgroundHapticsEnabled
  );
  const setEmergencyPassThrough = useNotificationStore((s) => s.setEmergencyPassThrough);
  const openAccessSettings = useNotificationStore((s) => s.openAccessSettings);
  const openBatterySettings = useNotificationStore((s) => s.openBatterySettings);
  const rebindService = useNotificationStore((s) => s.rebindService);

  const capabilities = usePlaybackStore((s) => s.capabilities);
  const speechStatus = useSpeechStore((s) => s.speechStatus);
  const lastSpokenText = useSpeechStore((s) => s.lastSpokenText);
  const speechError = useSpeechStore((s) => s.speechError);

  const [appsModalVisible, setAppsModalVisible] = useState(false);
  const [guideVisible, setGuideVisible] = useState(false);
  const [resetModalVisible, setResetModalVisible] = useState(false);
  const [clearDataModalVisible, setClearDataModalVisible] = useState(false);
  const [syncingBackup, setSyncingBackup] = useState(false);
  const [clearingData, setClearingData] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const a11yTheme = getAccessibleTheme(highContrastMode, textScale);
  const appVersion = useMemo(() => resolveAppVersion(), []);
  const clerkEnabled = isClerkConfigured();
  const supabaseEnabled = isSupabaseConfigured();

  const showToast = (message: string, tone: FeedbackState['tone'] = 'success') => {
    setFeedback({ message, tone });
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setFeedback(null);
      toastTimerRef.current = null;
    }, 3200);
  };

  useEffect(() => {
    void refreshStatus();
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      void stopSpeech({ ownerId: 'settings-voice-test' });
    };
  }, [refreshStatus]);

  const activePresetOption =
    PRESET_OPTIONS.find((item) => item.id === accessibilityProfile) ?? PRESET_OPTIONS[0];
  const presetDescription = activePresetOption.description;

  const isBackgroundAlertsEnabled =
    notificationStatus.monitoringEnabled && notificationStatus.backgroundHapticsEnabled;
  const monitoredCount = notificationStatus.monitoredPackages.length;

  const notificationAccessMeta = useMemo(() => {
    if (!notificationStatus.supported) {
      return {
        label: 'Android App',
        toneBg: 'bg-soft-sky',
        toneText: 'text-on-soft-sky',
        summary:
          'Enable Vibro under Android Notification Access so alerts vibrate even when Vibro is closed.',
      };
    }
    if (notificationStatus.permissionGranted && notificationStatus.serviceConnected) {
      return {
        label: 'Connected',
        toneBg: 'bg-soft-mint',
        toneText: 'text-on-soft-mint',
        summary: 'Vibro can gently vibrate for chosen notifications even when minimized.',
      };
    }
    if (notificationStatus.permissionGranted && !notificationStatus.serviceConnected) {
      return {
        label: 'Paused',
        toneBg: 'bg-pale-mint',
        toneText: 'text-on-surface',
        summary: 'Notification access is granted. Tap Reconnect if alerts pause after updates.',
      };
    }
    return {
      label: 'Needs Access',
      toneBg: 'bg-soft-sky',
      toneText: 'text-on-soft-sky',
      summary:
        'Enable Vibro under Android Notification Access so you feel alerts even when Vibro is closed.',
    };
  }, [
    notificationStatus.permissionGranted,
    notificationStatus.serviceConnected,
    notificationStatus.supported,
  ]);

  const capabilityNote = useMemo(() => {
    if (!capabilities) return undefined;
    if (!capabilities.hasVibrator) {
      return "This device doesn't have a built-in vibration motor.";
    }
    if (!capabilities.hasAmplitudeControl && vibrationStrength < 1.0) {
      return 'Your device adjusts strength using pulse length instead of motor power.';
    }
    return undefined;
  }, [capabilities, vibrationStrength]);

  const handleSelectPreset = async (profileId: AccessibilityProfile, label: string) => {
    await applyAccessibilityProfile(profileId);
    await syncPreferencesToNativeListener();
    showToast(`Applied ${label} preset.`, 'info');
    if (ACCESSIBILITY_PROFILE_DEFS[profileId].preset.speechFeedbackEnabled) {
      announceAccessibilityMessage(`${label} mode active.`);
    }
  };

  const handleVibrationToggle = async (next: boolean) => {
    await updatePreferences({ vibrationEnabled: next });
    await syncPreferencesToNativeListener();
    showToast(next ? 'Vibration turned on.' : 'Vibration paused.', 'info');
  };

  const handleTestVibration = async () => {
    if (!vibrationEnabled) {
      showToast('Turn on Vibration above to test a pattern.', 'warning');
      return;
    }
    const played = await playStandardSignal('CONFIRMATION', {
      source: 'user',
      ownerId: 'settings-haptic-test',
    });
    if (played) {
      showToast('Played a short test vibration.', 'success');
    } else {
      showToast('Could not play vibration on this device.', 'warning');
    }
  };

  const handleVoiceAction = async () => {
    if (lastSpokenText) {
      const ok = await replayLastSpeech({ ownerId: 'settings-voice-test' });
      showToast(ok ? 'Repeating last spoken phrase.' : 'Could not start speech.', ok ? 'info' : 'warning');
      return;
    }
    const ok = await speakAccessible('Voice feedback is working at your chosen speed and language.', {
      id: 'settings-voice-sample',
      ownerId: 'settings-voice-test',
      force: true,
      bypassDedup: true,
    });
    showToast(ok ? 'Playing sample voice message.' : 'Could not start speech.', ok ? 'info' : 'warning');
  };

  const handleCheckMicPermission = async () => {
    const result = await requestVoiceCommandPermission();
    if (result.granted) {
      showToast('Microphone permission granted.', 'success');
    } else {
      showToast(
        result.message ?? 'Allow microphone access in phone settings to use voice input.',
        'warning'
      );
    }
  };

  const handleOpenAppsPicker = async () => {
    setAppsModalVisible(true);
    await loadInstalledApps();
  };

  const handleAccountNavigation = () => {
    if (!auth.isSignedIn && clerkEnabled) {
      router.push('/auth/sign-in');
      return;
    }
    if (auth.isSignedIn && clerkEnabled) {
      router.push('/profile/account');
      return;
    }
    router.push('/profile');
  };

  const handleSyncBackup = async () => {
    if (!auth.isSignedIn) {
      if (clerkEnabled) {
        router.push('/auth/sign-in');
      } else {
        showToast('Sign in to back up data to the cloud.', 'info');
      }
      return;
    }
    if (!isConnected) {
      showToast("You're offline. Connect to the internet to back up.", 'warning');
      return;
    }

    setSyncingBackup(true);
    try {
      const report = await synchronizeLocalWithCloud({
        getToken: auth.getToken,
        profile: {
          displayName: auth.displayName,
          email: auth.email,
          avatarUrl: null,
        },
      });
      if (report.status === 'synced') {
        await queryClient?.invalidateQueries();
        showToast('Preferences and history backed up.', 'success');
      } else {
        showToast(report.message, report.status === 'error' ? 'error' : 'info');
      }
    } catch {
      showToast('Could not finish cloud backup right now.', 'error');
    } finally {
      setSyncingBackup(false);
    }
  };

  const handleConfirmResetDefaults = async () => {
    setResetModalVisible(false);
    await updatePreferences({
      vibrationEnabled: true,
      vibrationStrength: 1.0,
      patternSpeed: 'normal',
      defaultRepetition: 1,
      quietHoursEnabled: false,
      quietHoursStartHour: 22,
      quietHoursEndHour: 7,
      emergencyOverrideQuietHours: true,
      soundFeedbackEnabled: false,
      speechFeedbackEnabled: true,
      autoSpeakImportant: true,
      voiceInputEnabled: true,
      speechRate: 1.0,
      speechLanguage: 'auto',
      reducedMotion: false,
      hapticPreviewEnabled: true,
      accessibilityProfile: 'standard',
      textScale: 1.0,
      highContrastMode: false,
    });
    await syncPreferencesToNativeListener();
    showToast('Settings restored to defaults.', 'success');
  };

  const handleConfirmClearDeviceData = async () => {
    setClearDataModalVisible(false);
    setClearingData(true);
    try {
      await clearAllLocalUserData();
      await queryClient?.invalidateQueries();
      showToast('Saved device history and patterns cleared.', 'success');
    } catch {
      showToast('Could not clear device data cleanly.', 'error');
    } finally {
      setClearingData(false);
    }
  };

  const accountTitle = auth.isSignedIn
    ? auth.displayName || auth.email || 'Signed-in Account'
    : 'Guest Mode';
  const accountSubtitle = auth.isSignedIn
    ? auth.email ?? 'Synced with your Vibro account'
    : clerkEnabled
      ? 'Sign in to back up settings and saved history'
      : 'Everything is stored privately on this phone';

  const accountActionText = auth.isSignedIn ? 'Manage' : clerkEnabled ? 'Sign In' : 'Profile';

  return (
    <ScreenContainer>
      <AppHeader
        title="Settings"
        subtitle="Personalize how Vibro looks, sounds, and feels."
        showBack={showBack}
        badgeText={activePresetOption.label}
      />

      <View className="px-section gap-standard pb-section">
        {feedback ? <Toast message={feedback.message} tone={feedback.tone} /> : null}

        {/* 1. Account & Backup */}
        <View className="gap-sm">
          <SectionHeading
            title="Account & Backup"
            textScale={textScale}
            highContrastMode={highContrastMode}
          />
          <SettingsCard highContrastMode={highContrastMode} textScale={textScale}>
            <Pressable
              onPress={handleAccountNavigation}
              accessibilityRole="button"
              accessibilityLabel={`Account settings for ${accountTitle}`}
              className="px-standard py-compact flex-row items-center justify-between gap-compact active:bg-pale-mint"
            >
              <View className="flex-row items-center gap-compact flex-1">
                <View className="w-11 h-11 rounded-full bg-soft-mint items-center justify-center shrink-0">
                  {auth.isSignedIn ? (
                    <Text className="font-headline text-label-lg text-primary">
                      {getInitials(auth.displayName, auth.email)}
                    </Text>
                  ) : (
                    <MaterialIcons name="person-outline" size={22} color={a11yTheme.primaryBg} />
                  )}
                </View>
                <View className="flex-1 gap-minimal">
                  <Text
                    className="font-label-bold text-label-lg text-on-surface"
                    style={{
                      fontSize: a11yTheme.scaleFont(15),
                      color: a11yTheme.primaryText,
                    }}
                  >
                    {accountTitle}
                  </Text>
                  <Text
                    className="font-body text-body-sm text-on-surface-variant"
                    style={{
                      fontSize: a11yTheme.scaleFont(12.5),
                      color: a11yTheme.secondaryText,
                    }}
                  >
                    {accountSubtitle}
                  </Text>
                </View>
              </View>
              <View className="flex-row items-center gap-minimal shrink-0">
                <Text className="font-label-bold text-label-sm text-primary">
                  {accountActionText}
                </Text>
                <MaterialIcons name="chevron-right" size={20} color={Colors.onSurfaceVariant} />
              </View>
            </Pressable>

            {auth.isSignedIn && supabaseEnabled ? (
              <>
                <SettingsDivider highContrastMode={highContrastMode} />
                <SettingsNavigationRow
                  icon="cloud-done"
                  label={syncingBackup ? 'Backing Up...' : 'Back Up Now'}
                  subtitle="Save your preferences and custom patterns to the cloud."
                  onPress={handleSyncBackup}
                  loading={syncingBackup}
                  textScale={textScale}
                  highContrastMode={highContrastMode}
                />
              </>
            ) : null}
          </SettingsCard>
        </View>

        {/* 2. Appearance & Accessibility */}
        <View className="gap-sm">
          <SectionHeading
            title="Appearance & Accessibility"
            textScale={textScale}
            highContrastMode={highContrastMode}
          />
          <SettingsCard highContrastMode={highContrastMode} textScale={textScale}>
            <SettingsChipRow
              label="Sensory Mode"
              helperText={presetDescription}
              options={PRESET_OPTIONS.map((item) => ({ value: item.id, label: item.label }))}
              selectedValue={accessibilityProfile}
              onSelect={handleSelectPreset}
              accessibilityPrefix="Sensory mode"
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsChipRow
              label="Text Size"
              options={TEXT_SCALE_OPTIONS.map((scale) => ({
                value: scale,
                label: TEXT_SCALE_LABELS[scale],
              }))}
              selectedValue={textScale}
              onSelect={(scale, label) => {
                void updatePreferences({ textScale: scale });
                showToast(`Text size set to ${label}.`, 'info');
              }}
              accessibilityPrefix="Text size"
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsToggleRow
              label="High Contrast"
              subtitle="Stronger borders and darker text for clarity."
              value={highContrastMode}
              onValueChange={(next) => {
                void updatePreferences({ highContrastMode: next });
                showToast(next ? 'High contrast enabled.' : 'Standard contrast restored.', 'info');
              }}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsToggleRow
              label="Reduced Motion"
              subtitle="Minimize screen animations and transitions."
              value={reducedMotion}
              onValueChange={(next) => {
                void updatePreferences({ reducedMotion: next });
                showToast(next ? 'Reduced motion enabled.' : 'Standard motion enabled.', 'info');
              }}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
          </SettingsCard>
        </View>

        {/* 3. Vibration Experience */}
        <View className="gap-sm">
          <SectionHeading
            title="Vibration Experience"
            textScale={textScale}
            highContrastMode={highContrastMode}
          />
          <SettingsCard highContrastMode={highContrastMode} textScale={textScale}>
            <SettingsToggleRow
              label="Vibration"
              subtitle="Feel messages, alerts, and practice patterns."
              value={vibrationEnabled}
              onValueChange={handleVibrationToggle}
              accessibilityLabel="Enable Vibration"
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsChipRow
              label="Vibration Strength"
              helperText={capabilityNote}
              options={STRENGTH_OPTIONS}
              selectedValue={resolveStrengthBucket(vibrationStrength)}
              onSelect={(strength, label) => {
                void updatePreferences({ vibrationStrength: strength }).then(() =>
                  syncPreferencesToNativeListener()
                );
                showToast(`Vibration strength set to ${label}.`, 'info');
              }}
              accessibilityPrefix="Vibration strength"
              textScale={textScale}
              highContrastMode={highContrastMode}
              disabled={!vibrationEnabled}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsChipRow
              label="Vibration Speed"
              options={SPEED_OPTIONS}
              selectedValue={patternSpeed}
              onSelect={(speed, label) => {
                void updatePreferences({ patternSpeed: speed }).then(() =>
                  syncPreferencesToNativeListener()
                );
                showToast(`Vibration speed set to ${label}.`, 'info');
              }}
              accessibilityPrefix="Vibration speed"
              textScale={textScale}
              highContrastMode={highContrastMode}
              disabled={!vibrationEnabled}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsChipRow
              label="Repeat Signal"
              options={REPEAT_OPTIONS}
              selectedValue={defaultRepetition}
              onSelect={(rep, label) => {
                void updatePreferences({ defaultRepetition: rep });
                showToast(`Repeat set to ${label}.`, 'info');
              }}
              accessibilityPrefix="Repeat signal"
              textScale={textScale}
              highContrastMode={highContrastMode}
              disabled={!vibrationEnabled}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsToggleRow
              label="Instant Preview Pulse"
              subtitle="Feel a short preview when selecting or browsing patterns."
              value={hapticPreviewEnabled}
              onValueChange={(next) => {
                void updatePreferences({ hapticPreviewEnabled: next });
                showToast(next ? 'Preview pulses enabled.' : 'Preview pulses turned off.', 'info');
              }}
              textScale={textScale}
              highContrastMode={highContrastMode}
              disabled={!vibrationEnabled}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <View className="p-standard">
              <SecondaryButton
                label="Test Vibration"
                icon="vibration"
                tone="mint"
                compact
                onPress={handleTestVibration}
                disabled={!vibrationEnabled}
              />
            </View>
          </SettingsCard>
        </View>

        {/* 4. Voice & Audio */}
        <View className="gap-sm">
          <SectionHeading
            title="Voice & Audio"
            textScale={textScale}
            highContrastMode={highContrastMode}
          />
          <SettingsCard highContrastMode={highContrastMode} textScale={textScale}>
            <SettingsToggleRow
              label="Spoken Feedback"
              subtitle="Read guidance and tactile pattern explanations aloud."
              value={speechFeedbackEnabled}
              onValueChange={(next) => {
                void updatePreferences({ speechFeedbackEnabled: next });
                if (!next) void stopSpeech();
                showToast(next ? 'Spoken feedback enabled.' : 'Spoken feedback muted.', 'info');
              }}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsToggleRow
              label="Auto-Read Highlights"
              subtitle="Speak translations, urgent notifications, and quiz results aloud."
              value={autoSpeakImportant}
              onValueChange={(next) => {
                void updatePreferences({ autoSpeakImportant: next });
                showToast(
                  next ? 'Auto-read highlights enabled.' : 'Auto-read highlights turned off.',
                  'info'
                );
              }}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsToggleRow
              label="Voice Input"
              subtitle="Speak messages and commands using the microphone."
              value={voiceInputEnabled}
              onValueChange={(next) => {
                void updatePreferences({ voiceInputEnabled: next });
                showToast(next ? 'Voice input enabled.' : 'Voice input turned off.', 'info');
              }}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsToggleRow
              label="Sound Cues"
              subtitle="Play a soft tone when tapping or playing vibrations."
              value={soundFeedbackEnabled}
              onValueChange={(next) => {
                void updatePreferences({ soundFeedbackEnabled: next });
                showToast(next ? 'Sound cues turned on.' : 'Sound cues turned off.', 'info');
              }}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsChipRow
              label="Speaking Speed"
              options={SPEECH_RATE_OPTIONS.map((opt) => ({
                value: opt.value,
                label: opt.label,
              }))}
              selectedValue={speechRate}
              onSelect={(rate, label) => {
                void updatePreferences({ speechRate: rate });
                showToast(`Speaking speed set to ${label}.`, 'info');
              }}
              accessibilityPrefix="Speech speed"
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsChipRow
              label="Voice Language"
              options={SPEECH_LANGUAGE_OPTIONS.map((opt) => ({
                value: opt.value,
                label: opt.label,
              }))}
              selectedValue={speechLanguage}
              onSelect={(language, label) => {
                void updatePreferences({ speechLanguage: language });
                showToast(`Language set to ${label}.`, 'info');
              }}
              accessibilityPrefix="Language"
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <View className="p-standard gap-sm">
              {speechError ? (
                <Text className="font-body text-body-sm text-error">{speechError}</Text>
              ) : null}
              <View className="flex-row gap-sm">
                <View className="flex-1">
                  <SecondaryButton
                    label="Repeat Last"
                    accessibilityHint={
                      lastSpokenText
                        ? 'Repeats your last spoken message'
                        : 'Plays a short voice sample at your chosen speed and language'
                    }
                    icon="volume-up"
                    tone="mint"
                    compact
                    onPress={handleVoiceAction}
                  />
                </View>
                <View className="flex-1">
                  <SecondaryButton
                    label="Stop Voice"
                    icon="stop"
                    compact
                    disabled={speechStatus !== 'playing'}
                    onPress={() => void stopSpeech({ ownerId: 'settings-voice-test' })}
                  />
                </View>
              </View>
              <SecondaryButton
                label="Check Microphone Permission"
                icon="mic-none"
                compact
                onPress={handleCheckMicPermission}
              />
            </View>
          </SettingsCard>
        </View>

        {/* 5. Notification Alerts */}
        <View className="gap-sm">
          <SectionHeading
            title="Notification Alerts"
            textScale={textScale}
            highContrastMode={highContrastMode}
          />
          <SettingsCard highContrastMode={highContrastMode} textScale={textScale}>
            <View className="px-standard py-compact gap-sm">
              <View className="flex-row items-center justify-between gap-sm">
                <Text
                  className="font-label-bold text-label-lg text-on-surface"
                  style={{
                    fontSize: a11yTheme.scaleFont(15),
                    color: a11yTheme.primaryText,
                  }}
                >
                  Android Alert Access
                </Text>
                <View className={`px-compact py-minimal rounded-full ${notificationAccessMeta.toneBg}`}>
                  <Text className={`font-label-bold text-label-sm ${notificationAccessMeta.toneText}`}>
                    {notificationAccessMeta.label}
                  </Text>
                </View>
              </View>

              <Text
                className="font-body text-body-sm text-on-surface-variant"
                style={{
                  fontSize: a11yTheme.scaleFont(12.5),
                  lineHeight: a11yTheme.scaleFont(18),
                  color: a11yTheme.secondaryText,
                }}
              >
                {notificationAccessMeta.summary}
              </Text>

              {notificationStatus.supported ? (
                <View className="flex-row flex-wrap gap-sm pt-minimal">
                  {!notificationStatus.permissionGranted ? (
                    <View className="flex-1">
                      <PrimaryButton
                        label="Allow Access"
                        icon="notifications-active"
                        onPress={() => void openAccessSettings()}
                      />
                    </View>
                  ) : !notificationStatus.serviceConnected ? (
                    <View className="flex-1">
                      <SecondaryButton
                        label="Reconnect"
                        icon="sync"
                        tone="mint"
                        compact
                        onPress={() => void rebindService()}
                      />
                    </View>
                  ) : null}

                  <SecondaryButton
                    label="Refresh"
                    icon="refresh"
                    compact
                    onPress={() => {
                      void refreshStatus().then(() =>
                        showToast('Checked notification access status.', 'info')
                      );
                    }}
                  />

                  {!notificationStatus.batteryOptimizationIgnored ? (
                    <SecondaryButton
                      label="Battery"
                      icon="battery-saver"
                      compact
                      onPress={() => void openBatterySettings()}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>

            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsToggleRow
              label="Background Alerts"
              subtitle="Vibrate for incoming notifications when Vibro is minimized."
              value={isBackgroundAlertsEnabled}
              accessibilityLabel="Automatic Haptic Notifications"
              onValueChange={(next) => {
                void Promise.all([
                  setMonitoringEnabled(next),
                  setBackgroundHapticsEnabled(next),
                ]);
                showToast(
                  next ? 'Background notification alerts enabled.' : 'Background alerts paused.',
                  'info'
                );
              }}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />

            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsToggleRow
              label="Urgent Alert Override"
              subtitle="Always vibrate for urgent calls and emergency warnings."
              value={notificationStatus.emergencyPassThrough}
              accessibilityLabel="Emergency Alert Pass-Through"
              onValueChange={(next) => {
                void setEmergencyPassThrough(next);
                showToast(next ? 'Urgent alerts will break through.' : 'Urgent override off.', 'info');
              }}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />

            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsNavigationRow
              icon="apps"
              label="Choose Apps"
              subtitle="Pick which apps can trigger vibrations."
              valueText={monitoredCount > 0 ? `${monitoredCount} selected` : 'None'}
              accessibilityLabel="Choose monitored notification apps"
              onPress={handleOpenAppsPicker}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />

            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsToggleRow
              label="Quiet Hours"
              subtitle={
                quietHoursEnabled
                  ? `Paused from ${formatHour(quietHoursStartHour)} to ${formatHour(quietHoursEndHour)}`
                  : 'Mute non-urgent vibrations overnight or while resting.'
              }
              value={quietHoursEnabled}
              accessibilityLabel="Enable Quiet Hours"
              onValueChange={(next) => {
                void updatePreferences({ quietHoursEnabled: next }).then(() =>
                  syncPreferencesToNativeListener()
                );
                showToast(next ? 'Quiet Hours turned on.' : 'Quiet Hours turned off.', 'info');
              }}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />

            {quietHoursEnabled ? (
              <View className="px-standard pb-compact pt-minimal gap-sm">
                <View className="flex-row gap-sm">
                  <View className="flex-1 bg-pale-mint rounded-md px-compact py-sm gap-minimal">
                    <Text className="font-label text-label-sm text-on-surface-variant text-center">
                      Starts At
                    </Text>
                    <View className="flex-row items-center justify-between">
                      <Pressable
                        onPress={() =>
                          void updatePreferences({
                            quietHoursStartHour: (quietHoursStartHour + 23) % 24,
                          }).then(() => syncPreferencesToNativeListener())
                        }
                        accessibilityRole="button"
                        accessibilityLabel="Earlier start hour"
                        className="w-8 h-8 rounded-full bg-pure-white items-center justify-center"
                      >
                        <MaterialIcons name="remove" size={16} color={Colors.primary} />
                      </Pressable>
                      <Text className="font-label-bold text-label-md text-on-surface">
                        {formatHour(quietHoursStartHour)}
                      </Text>
                      <Pressable
                        onPress={() =>
                          void updatePreferences({
                            quietHoursStartHour: (quietHoursStartHour + 1) % 24,
                          }).then(() => syncPreferencesToNativeListener())
                        }
                        accessibilityRole="button"
                        accessibilityLabel="Later start hour"
                        className="w-8 h-8 rounded-full bg-pure-white items-center justify-center"
                      >
                        <MaterialIcons name="add" size={16} color={Colors.primary} />
                      </Pressable>
                    </View>
                  </View>

                  <View className="flex-1 bg-pale-mint rounded-md px-compact py-sm gap-minimal">
                    <Text className="font-label text-label-sm text-on-surface-variant text-center">
                      Ends At
                    </Text>
                    <View className="flex-row items-center justify-between">
                      <Pressable
                        onPress={() =>
                          void updatePreferences({
                            quietHoursEndHour: (quietHoursEndHour + 23) % 24,
                          }).then(() => syncPreferencesToNativeListener())
                        }
                        accessibilityRole="button"
                        accessibilityLabel="Earlier end hour"
                        className="w-8 h-8 rounded-full bg-pure-white items-center justify-center"
                      >
                        <MaterialIcons name="remove" size={16} color={Colors.primary} />
                      </Pressable>
                      <Text className="font-label-bold text-label-md text-on-surface">
                        {formatHour(quietHoursEndHour)}
                      </Text>
                      <Pressable
                        onPress={() =>
                          void updatePreferences({
                            quietHoursEndHour: (quietHoursEndHour + 1) % 24,
                          }).then(() => syncPreferencesToNativeListener())
                        }
                        accessibilityRole="button"
                        accessibilityLabel="Later end hour"
                        className="w-8 h-8 rounded-full bg-pure-white items-center justify-center"
                      >
                        <MaterialIcons name="add" size={16} color={Colors.primary} />
                      </Pressable>
                    </View>
                  </View>
                </View>

                <View className="flex-row items-center justify-between bg-pale-mint rounded-md px-compact py-sm">
                  <Text className="font-label-bold text-label-md text-on-surface flex-1 pr-sm">
                    Allow urgent alerts during Quiet Hours
                  </Text>
                  <Switch
                    value={emergencyOverrideQuietHours}
                    onValueChange={(next) =>
                      void updatePreferences({ emergencyOverrideQuietHours: next }).then(() =>
                        syncPreferencesToNativeListener()
                      )
                    }
                    accessibilityLabel="Allow urgent alerts during Quiet Hours"
                    trackColor={{ false: '#CBD5E1', true: a11yTheme.primaryBg }}
                    thumbColor={Colors.pureWhite}
                  />
                </View>
              </View>
            ) : null}
          </SettingsCard>
        </View>

        {/* 6. Storage & Data */}
        <View className="gap-sm">
          <SectionHeading
            title="Storage & Data"
            textScale={textScale}
            highContrastMode={highContrastMode}
          />
          <SettingsCard highContrastMode={highContrastMode} textScale={textScale}>
            <SettingsNavigationRow
              icon="history"
              label="Saved History"
              subtitle="Review past translations and played alerts."
              onPress={() => router.push('/(tabs)/history' as Href)}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsNavigationRow
              icon="grid-view"
              label="Pattern Library"
              subtitle="Browse all built-in vibration signals."
              onPress={() => router.push('/patterns' as Href)}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsNavigationRow
              icon="tune"
              label="Custom Patterns"
              subtitle="Edit or test your saved custom vibrations."
              onPress={() => router.push('/patterns/custom' as Href)}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsNavigationRow
              icon="restart-alt"
              label="Reset Preferences"
              subtitle="Restore default vibration, voice, and display settings."
              onPress={() => setResetModalVisible(true)}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsNavigationRow
              icon="delete-outline"
              label="Clear Device Data"
              subtitle="Remove saved history, favorites, and practice scores on this phone."
              destructive
              loading={clearingData}
              onPress={() => setClearDataModalVisible(true)}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
          </SettingsCard>
        </View>

        {/* 7. Help & About Vibro */}
        <View className="gap-sm">
          <SectionHeading
            title="Help & About Vibro"
            textScale={textScale}
            highContrastMode={highContrastMode}
          />
          <SettingsCard highContrastMode={highContrastMode} textScale={textScale}>
            <SettingsNavigationRow
              icon="accessibility-new"
              label="Touch & Screen Reader Guide"
              subtitle="Tips for using Vibro with TalkBack, VoiceOver, or touch."
              onPress={() => setGuideVisible(true)}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsNavigationRow
              icon="settings-accessibility"
              label="Phone Accessibility Settings"
              subtitle="Open system TalkBack, font size, and vibration controls."
              onPress={() => void openSystemAccessibilityOrAppSettings()}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <SettingsNavigationRow
              icon="shield"
              label="Privacy & Account"
              subtitle="See how Vibro stores data on your phone and cloud."
              onPress={() => router.push('/profile')}
              textScale={textScale}
              highContrastMode={highContrastMode}
            />
            <SettingsDivider highContrastMode={highContrastMode} />
            <View className="px-standard py-compact flex-row items-center justify-between gap-compact">
              <View className="flex-1 gap-minimal">
                <Text
                  className="font-label-bold text-label-lg text-on-surface"
                  style={{
                    fontSize: a11yTheme.scaleFont(15),
                    color: a11yTheme.primaryText,
                  }}
                >
                  Vibro
                </Text>
                <Text
                  className="font-body text-body-sm text-on-surface-variant"
                  style={{
                    fontSize: a11yTheme.scaleFont(12.5),
                    color: a11yTheme.secondaryText,
                  }}
                >
                  Tactile messaging and accessible notifications
                </Text>
              </View>
              <Text className="font-label text-label-sm text-on-surface-variant">
                Version {appVersion}
              </Text>
            </View>
          </SettingsCard>
        </View>
      </View>

      {/* Monitored Apps Modal */}
      <Modal
        visible={appsModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setAppsModalVisible(false)}
      >
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-pure-white rounded-t-sheet border-t border-border max-h-[82%] p-section gap-standard">
            <View className="flex-row items-center justify-between gap-compact">
              <View className="flex-1 gap-minimal">
                <Text className="font-headline text-headline-md text-on-surface">
                  Choose Apps
                </Text>
                <Text className="font-body text-body-sm text-on-surface-variant">
                  Only checked apps trigger background vibrations.
                </Text>
              </View>
              <Pressable
                onPress={() => setAppsModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close app picker"
                className="w-10 h-10 rounded-full bg-pale-mint items-center justify-center"
              >
                <MaterialIcons name="close" size={20} color={Colors.onSurface} />
              </Pressable>
            </View>

            <View className="flex-row gap-sm">
              <View className="flex-1">
                <SecondaryButton
                  label="Choose Suggested"
                  icon="auto-awesome"
                  tone="mint"
                  compact
                  onPress={() => void selectRecommendedApps()}
                />
              </View>
              <View className="flex-1">
                <SecondaryButton
                  label="Clear All"
                  icon="clear-all"
                  compact
                  onPress={() => void clearMonitoredApps()}
                />
              </View>
            </View>

            {loadingApps ? (
              <View className="py-section items-center gap-sm">
                <ActivityIndicator size="small" color={Colors.primary} />
                <Text className="font-body text-body-sm text-on-surface-variant">
                  Loading installed apps...
                </Text>
              </View>
            ) : installedApps.length === 0 ? (
              <View className="bg-pale-mint rounded-md p-standard">
                <Text className="font-body text-body-sm text-on-surface-variant">
                  No monitorable apps were returned on this device yet. Open this picker on your
                  Android phone to select messaging, navigation, or delivery apps.
                </Text>
              </View>
            ) : (
              <ScrollView className="max-h-96" showsVerticalScrollIndicator>
                <View className="gap-sm">
                  {installedApps.map((app) => {
                    const checked = notificationStatus.monitoredPackages.includes(
                      app.packageName
                    );
                    return (
                      <Pressable
                        key={app.packageName}
                        onPress={() => void toggleAppPackage(app.packageName)}
                        accessibilityRole="checkbox"
                        accessibilityLabel={app.appName}
                        accessibilityState={{ checked }}
                        className={`px-compact py-sm rounded-md border flex-row items-center justify-between gap-sm ${
                          checked ? 'bg-soft-mint border-primary' : 'bg-pure-white border-border'
                        }`}
                      >
                        <View className="flex-1 gap-minimal">
                          <View className="flex-row items-center gap-sm">
                            <Text className="font-label-bold text-label-md text-on-surface">
                              {app.appName}
                            </Text>
                            {app.recommended ? (
                              <View className="px-sm py-minimal rounded-full bg-pale-mint">
                                <Text className="font-label text-label-sm text-primary">
                                  Suggested
                                </Text>
                              </View>
                            ) : null}
                          </View>
                          <Text className="font-body text-body-sm text-on-surface-variant">
                            {app.recommended ? 'Recommended alerts app' : 'Installed app'}
                          </Text>
                        </View>
                        <MaterialIcons
                          name={checked ? 'check-box' : 'check-box-outline-blank'}
                          size={22}
                          color={checked ? Colors.primary : Colors.onSurfaceVariant}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            )}

            <PrimaryButton label="Done" onPress={() => setAppsModalVisible(false)} />
          </View>
        </View>
      </Modal>

      <TalkBackGuideModal
        visible={guideVisible}
        screenReaderActive={screenReaderEnabled}
        onClose={() => setGuideVisible(false)}
      />

      <ConfirmationModal
        visible={resetModalVisible}
        title="Reset preferences?"
        message="This restores vibration, voice, quiet hours, and display settings to their original defaults."
        confirmLabel="Reset Settings"
        cancelLabel="Cancel"
        onConfirm={() => void handleConfirmResetDefaults()}
        onCancel={() => setResetModalVisible(false)}
      />

      <ConfirmationModal
        visible={clearDataModalVisible}
        title="Clear device data?"
        message="This deletes your saved message history, custom patterns, favorites, and practice scores from this phone."
        confirmLabel="Clear Data"
        cancelLabel="Keep Data"
        destructive
        onConfirm={() => void handleConfirmClearDeviceData()}
        onCancel={() => setClearDataModalVisible(false)}
      />
    </ScreenContainer>
  );
}
