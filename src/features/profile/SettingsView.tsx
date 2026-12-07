import React, { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { AppHeader } from '@/components/ui/AppHeader';
import { SecondaryButton, SectionHeader } from '@/components/ui/Buttons';
import { Toast } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import {
  announceAccessibilityMessage,
  buildInclusiveCapabilityReport,
  openSystemAccessibilityOrAppSettings,
} from '@/features/accessibility/accessibilityService';
import {
  ACCESSIBILITY_PROFILE_DEFS,
  ACCESSIBILITY_PROFILES,
  AccessibilityProfile,
  SPEECH_LANGUAGE_OPTIONS,
  SPEECH_RATE_OPTIONS,
  TEXT_SCALE_OPTIONS,
  TextScaleOption,
} from '@/features/accessibility/profiles';
import { TalkBackGuideModal } from '@/features/accessibility/TalkBackGuideModal';
import { useScreenReaderStatus } from '@/features/accessibility/useScreenReaderStatus';
import { encodeSemanticMeaning } from '@/features/haptics/engine/encoder';
import { playHapticPattern } from '@/features/haptics/playback/coordinator';
import {
  getSupportedSpeechLanguages,
  getVoiceRecognitionAvailability,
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

const STRENGTH_OPTIONS = [
  { label: 'Gentle', value: 0.5 },
  { label: 'Balanced', value: 0.75 },
  { label: 'Strong', value: 1.0 },
] as const;

const SPEED_OPTIONS: { label: string; value: PatternSpeed }[] = [
  { label: 'Slow', value: 'slow' },
  { label: 'Normal', value: 'normal' },
  { label: 'Fast', value: 'fast' },
];

export function SettingsView({ showBack = true }: { showBack?: boolean }) {
  const router = useRouter();
  const screenReaderActive = useScreenReaderStatus();
  const [guideOpen, setGuideOpen] = useState(false);

  const {
    vibrationEnabled,
    vibrationStrength,
    patternSpeed,
    defaultRepetition,
    quietHoursEnabled,
    quietHoursStartHour,
    quietHoursEndHour,
    emergencyOverrideQuietHours,
    soundFeedbackEnabled,
    speechFeedbackEnabled,
    autoSpeakImportant,
    voiceInputEnabled,
    speechRate,
    speechLanguage,
    reducedMotion,
    hapticPreviewEnabled,
    accessibilityProfile,
    textScale,
    highContrastMode,
    updatePreferences,
    applyAccessibilityProfile,
  } = usePreferencesStore();

  const capabilities = usePlaybackStore((s) => s.capabilities);
  const lastAdaptationNote = usePlaybackStore((s) => s.lastAdaptationNote);
  const speechStatus = useSpeechStore((s) => s.speechStatus);
  const lastSpokenText = useSpeechStore((s) => s.lastSpokenText);
  const speechError = useSpeechStore((s) => s.speechError);

  const [supportedLanguages, setSupportedLanguages] = useState<string[]>([]);
  const [micCheckMessage, setMicCheckMessage] = useState<string | null>(null);
  const [micPermanentlyDenied, setMicPermanentlyDenied] = useState(false);
  const [appPickerOpen, setAppPickerOpen] = useState(false);

  const notificationStatus = useNotificationStore((s) => s.status);
  const installedApps = useNotificationStore((s) => s.installedApps);
  const loadingApps = useNotificationStore((s) => s.loadingApps);
  const refreshNotificationStatus = useNotificationStore((s) => s.refreshStatus);
  const loadInstalledApps = useNotificationStore((s) => s.loadInstalledApps);
  const toggleAppPackage = useNotificationStore((s) => s.toggleAppPackage);
  const clearMonitoredApps = useNotificationStore((s) => s.clearMonitoredApps);
  const setMonitoringEnabled = useNotificationStore((s) => s.setMonitoringEnabled);
  const setBackgroundHapticsEnabled = useNotificationStore((s) => s.setBackgroundHapticsEnabled);
  const setEmergencyPassThrough = useNotificationStore((s) => s.setEmergencyPassThrough);
  const openAccessSettings = useNotificationStore((s) => s.openAccessSettings);
  const openBatterySettings = useNotificationStore((s) => s.openBatterySettings);
  const rebindService = useNotificationStore((s) => s.rebindService);

  const voiceAvailability = getVoiceRecognitionAvailability();
  const capabilityReport = buildInclusiveCapabilityReport({
    capabilities,
    voiceAvailability,
    screenReaderActive,
  });

  useEffect(() => {
    let cancelled = false;
    void refreshNotificationStatus();
    void getSupportedSpeechLanguages().then((langs) => {
      if (!cancelled) {
        setSupportedLanguages(langs);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [refreshNotificationStatus]);

  const handleOpenAppPicker = async () => {
    setAppPickerOpen(true);
    await loadInstalledApps();
  };

  const automaticHapticEnabled =
    notificationStatus.monitoringEnabled && notificationStatus.backgroundHapticsEnabled;

  const handleToggleAutomaticNotifications = async (enabled: boolean) => {
    await setMonitoringEnabled(enabled);
    await setBackgroundHapticsEnabled(enabled);
  };

  const handleRepeatOrTestSpeech = async () => {
    if (lastSpokenText) {
      await replayLastSpeech({ ownerId: 'screen_settings' });
    } else {
      await speakAccessible(
        'Vibro spoken accessibility feedback is working at your selected speech speed.',
        {
          id: 'settings_sample_tts',
          ownerId: 'screen_settings',
          force: true,
        }
      );
    }
  };

  const handleCheckMicPermission = async () => {
    const outcome = await requestVoiceCommandPermission();
    setMicPermanentlyDenied(outcome.status === 'permanently_denied');
    if (outcome.granted) {
      setMicCheckMessage('Microphone permission granted. Push-to-talk voice controls are ready.');
      announceAccessibilityMessage('Microphone permission granted.');
    } else {
      setMicCheckMessage(
        outcome.message ?? 'Microphone permission was not granted. Typed input remains available.'
      );
      announceAccessibilityMessage(
        outcome.message ?? 'Microphone permission denied.'
      );
    }
  };

  const handleSelectProfile = async (profileId: AccessibilityProfile) => {
    await applyAccessibilityProfile(profileId);
    const def = ACCESSIBILITY_PROFILE_DEFS[profileId];
    const msg = `${def.title} activated. ${def.description}`;
    AccessibilityInfo.announceForAccessibility?.(msg);
    if (def.preset.speechFeedbackEnabled) {
      void speakAccessible(msg, { force: true });
    }
  };

  const handlePreviewTest = async () => {
    const sample = encodeSemanticMeaning({
      eventType: 'notification',
      direction: 'none',
      urgency: 'normal',
      distance: 'unknown',
    });
    await playHapticPattern(sample, {
      ownerId: 'screen_settings',
      source: 'user',
    });
  };

  return (
    <ScreenContainer bottomInsetPad={showBack ? 40 : 96}>
      <AppHeader
        title="Settings & Accessibility"
        subtitle="Tailor touch, contrast, and speech"
        showBack={showBack}
        singleLineTitle
        badgeText={ACCESSIBILITY_PROFILE_DEFS[accessibilityProfile].shortTitle}
        badgeTone="mint"
      />

      <View className="px-section gap-standard">
        {/* Accessibility Profile Hub */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <SectionHeader
            title="Accessibility Profile"
            actionLabel={screenReaderActive ? 'TalkBack On' : 'TalkBack Guide'}
            onAction={() => setGuideOpen(true)}
          />
          <Text className="font-body text-body-sm text-on-surface-variant">
            Choose a preset tuned for your sensory preferences, then fine-tune any slider below.
          </Text>

          <View className="gap-sm">
            {ACCESSIBILITY_PROFILES.map((id) => {
              const def = ACCESSIBILITY_PROFILE_DEFS[id];
              const selected = accessibilityProfile === id;
              return (
                <Pressable
                  key={id}
                  onPress={() => void handleSelectProfile(id)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${def.title}. ${def.description}`}
                  className={`min-h-12 px-compact py-sm rounded-input border flex-row items-center gap-compact ${
                    selected
                      ? 'bg-pale-mint border-primary'
                      : 'bg-surface border-border active:bg-pale-mint'
                  }`}
                >
                  <View
                    className={`w-10 h-10 rounded-sm items-center justify-center ${
                      selected ? 'bg-primary' : 'bg-soft-mint'
                    }`}
                  >
                    <MaterialIcons
                      name={def.icon}
                      size={20}
                      color={selected ? Colors.onPrimary : Colors.primary}
                    />
                  </View>
                  <View className="flex-1 gap-minimal">
                    <Text className="font-label-bold text-label-md text-on-surface">
                      {def.title}
                    </Text>
                    <Text className="font-body text-body-sm text-on-surface-variant">
                      {def.description}
                    </Text>
                  </View>
                  <MaterialIcons
                    name={selected ? 'radio-button-checked' : 'radio-button-unchecked'}
                    size={22}
                    color={selected ? Colors.primary : Colors.onSurfaceVariant}
                  />
                </Pressable>
              );
            })}
          </View>

          <SecondaryButton
            label="Open TalkBack & Tactile Guide"
            icon="help-outline"
            tone="mint"
            compact
            onPress={() => setGuideOpen(true)}
          />
        </View>

        {/* Display, Text Scale & Spoken Output */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-standard">
          <SectionHeader title="Display & Spoken Feedback" />

          <View className="gap-sm">
            <Text className="font-label-bold text-label-md text-on-surface">
              Text Size Scale
            </Text>
            <View className="flex-row gap-sm" accessibilityRole="radiogroup">
              {TEXT_SCALE_OPTIONS.map((scale: TextScaleOption) => {
                const active = textScale === scale;
                const label =
                  scale === 1.0 ? 'Standard (1.0x)' : scale === 1.15 ? 'Large (1.15x)' : 'XL (1.3x)';
                return (
                  <Pressable
                    key={scale}
                    onPress={() => void updatePreferences({ textScale: scale })}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    accessibilityLabel={label}
                    className={`flex-1 min-h-11 px-sm py-sm rounded-input border items-center justify-center ${
                      active
                        ? 'bg-primary border-primary'
                        : 'bg-surface border-border active:bg-pale-mint'
                    }`}
                  >
                    <Text
                      className={`font-label-bold text-label-sm ${
                        active ? 'text-on-primary' : 'text-on-surface-variant'
                      }`}
                    >
                      {scale === 1.0 ? '1.0x' : scale === 1.15 ? '1.15x' : '1.3x'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View className="flex-row items-center justify-between gap-compact pt-sm border-t border-border">
            <View className="flex-1 gap-minimal">
              <Text className="font-label-bold text-label-lg text-on-surface">
                High Contrast Borders & Text
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                Strengthens outlines and darkens key labels for low-vision clarity.
              </Text>
            </View>
            <Switch
              value={highContrastMode}
              accessibilityLabel="High Contrast Borders and Text"
              onValueChange={(val) => {
                void updatePreferences({ highContrastMode: val });
                AccessibilityInfo.announceForAccessibility?.(
                  val ? 'High contrast mode enabled.' : 'Standard contrast mode restored.'
                );
              }}
              trackColor={{ false: Colors.border, true: Colors.sageGreen }}
              thumbColor={highContrastMode ? Colors.primary : Colors.pureWhite}
            />
          </View>

          <View className="flex-row items-center justify-between gap-compact pt-sm border-t border-border">
            <View className="flex-1 gap-minimal">
              <Text className="font-label-bold text-label-lg text-on-surface">
                Spoken Accessibility Feedback (TTS)
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                Speak alert fallbacks and quiz answer explanations via expo-speech.
              </Text>
            </View>
            <Switch
              value={speechFeedbackEnabled}
              accessibilityLabel="Spoken Accessibility Feedback"
              onValueChange={(val) => void updatePreferences({ speechFeedbackEnabled: val })}
              trackColor={{ false: Colors.border, true: Colors.sageGreen }}
              thumbColor={speechFeedbackEnabled ? Colors.primary : Colors.pureWhite}
            />
          </View>
        </View>

        {/* Audio, Speech & Voice Accessibility */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-standard">
          <SectionHeader title="Voice, Speech & Sensory Controls" />

          <View className="flex-row items-center justify-between gap-compact">
            <View className="flex-1 gap-minimal">
              <Text className="font-label-bold text-label-lg text-on-surface">
                Auto-Speak Meanings & Errors
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                Automatically read detected meanings, validation notices, and quiz explanations aloud.
              </Text>
            </View>
            <Switch
              value={autoSpeakImportant}
              accessibilityLabel="Auto-Speak Meanings and Errors"
              onValueChange={(val) => {
                void updatePreferences({ autoSpeakImportant: val });
                announceAccessibilityMessage(
                  val ? 'Auto-speak important updates enabled.' : 'Auto-speak disabled.'
                );
              }}
              trackColor={{ false: Colors.border, true: Colors.sageGreen }}
              thumbColor={autoSpeakImportant ? Colors.primary : Colors.pureWhite}
            />
          </View>

          <View className="flex-row items-center justify-between gap-compact pt-sm border-t border-border">
            <View className="flex-1 gap-minimal">
              <Text className="font-label-bold text-label-lg text-on-surface">
                Voice Input (Push-to-Talk Mic)
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                Dictate messages on Create and speak safe commands in Learn and History.
              </Text>
            </View>
            <Switch
              value={voiceInputEnabled}
              accessibilityLabel="Enable Voice Input Microphone"
              onValueChange={(val) => {
                void updatePreferences({ voiceInputEnabled: val });
                announceAccessibilityMessage(
                  val ? 'Voice input enabled.' : 'Voice input disabled.'
                );
              }}
              trackColor={{ false: Colors.border, true: Colors.sageGreen }}
              thumbColor={voiceInputEnabled ? Colors.primary : Colors.pureWhite}
            />
          </View>

          <View className="gap-sm pt-sm border-t border-border">
            <Text className="font-label-bold text-label-md text-on-surface">
              Speech Rate
            </Text>
            <View className="flex-row gap-sm" accessibilityRole="radiogroup">
              {SPEECH_RATE_OPTIONS.map((opt) => {
                const active = Math.abs(speechRate - opt.value) < 0.05;
                return (
                  <Pressable
                    key={opt.label}
                    onPress={() => void updatePreferences({ speechRate: opt.value })}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    accessibilityLabel={`Speech speed ${opt.label}`}
                    className={`flex-1 min-h-11 rounded-input border items-center justify-center ${
                      active
                        ? 'bg-primary border-primary'
                        : 'bg-surface border-border active:bg-pale-mint'
                    }`}
                  >
                    <Text
                      className={`font-label-bold text-label-sm ${
                        active ? 'text-on-primary' : 'text-on-surface-variant'
                      }`}
                    >
                      {opt.label} ({opt.value}x)
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View className="gap-sm pt-sm border-t border-border">
            <Text className="font-label-bold text-label-md text-on-surface">
              Speech & Recognition Language
            </Text>
            <View className="flex-row flex-wrap gap-sm" accessibilityRole="radiogroup">
              {SPEECH_LANGUAGE_OPTIONS.map((opt) => {
                const active = speechLanguage === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => void updatePreferences({ speechLanguage: opt.value })}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    accessibilityLabel={`Language ${opt.label}`}
                    className={`min-w-[28%] flex-1 min-h-11 px-compact rounded-input border items-center justify-center ${
                      active
                        ? 'bg-primary border-primary'
                        : 'bg-surface border-border active:bg-pale-mint'
                    }`}
                  >
                    <Text
                      numberOfLines={1}
                      className={`font-label-bold text-label-sm ${
                        active ? 'text-on-primary' : 'text-on-surface-variant'
                      }`}
                    >
                      {opt.value === 'auto' ? 'Auto (IN)' : opt.value}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {supportedLanguages.length > 0 ? (
              <Text className="font-body text-body-sm text-on-surface-variant">
                Device TTS languages detected: {supportedLanguages.slice(0, 6).join(', ')}
                {supportedLanguages.length > 6 ? ` (+${supportedLanguages.length - 6} more)` : ''}
              </Text>
            ) : (
              <Text className="font-body text-body-sm text-on-surface-variant">
                Fallback device voice is used automatically if an offline language pack is absent.
              </Text>
            )}
          </View>

          <View className="gap-sm pt-sm border-t border-border">
            <Text className="font-label-bold text-label-md text-on-surface">
              Audio Playback & Mic Controls
            </Text>
            <View className="flex-row gap-sm">
              <View className="flex-1">
                <SecondaryButton
                  label={lastSpokenText ? 'Repeat Last' : 'Test Speech'}
                  icon="replay"
                  tone="mint"
                  compact
                  onPress={() => void handleRepeatOrTestSpeech()}
                />
              </View>
              <View className="flex-1">
                <SecondaryButton
                  label="Stop Speech"
                  icon="stop-circle"
                  tone="default"
                  compact
                  disabled={speechStatus !== 'playing' && speechStatus !== 'paused'}
                  onPress={() => void stopSpeech()}
                />
              </View>
            </View>

            <SecondaryButton
              label="Check Microphone Permission"
              icon="mic"
              tone="mint"
              compact
              onPress={() => void handleCheckMicPermission()}
            />

            {micCheckMessage ? (
              <Toast
                message={micCheckMessage}
                tone={micPermanentlyDenied ? 'warning' : 'info'}
              />
            ) : null}

            {micPermanentlyDenied ? (
              <SecondaryButton
                label="Open App Settings"
                icon="settings"
                tone="default"
                compact
                onPress={() => void openSystemAccessibilityOrAppSettings()}
              />
            ) : null}

            {speechError ? <Toast message={speechError} tone="warning" /> : null}
          </View>

          <View className="gap-sm pt-sm border-t border-border">
            <Text className="font-label-bold text-label-md text-on-surface">
              Honest Device Capability Status
            </Text>
            <Text className="font-body text-body-sm text-on-surface-variant">
              Screen Reader: {capabilityReport.screenReaderLabel} · Vibration:{' '}
              {capabilityReport.tactileReady ? 'Ready' : 'Visual Fallback'} · Voice Input:{' '}
              {capabilityReport.voiceInputReady ? 'Available' : 'Unavailable in Runtime'}
            </Text>
            {capabilityReport.honestHardwareNotes.map((note) => (
              <Text key={note} className="font-body text-body-sm text-on-surface-variant">
                • {note}
              </Text>
            ))}
          </View>
        </View>

        <View className="bg-pure-white border border-border rounded-md p-standard gap-standard">
          <View className="flex-row items-center justify-between gap-compact">
            <View className="flex-1 gap-minimal">
              <Text className="font-label-bold text-label-lg text-on-surface">
                Enable Vibration Playback
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                Turn off to use visual pulse timelines silently without vibrating.
              </Text>
            </View>
            <Switch
              value={vibrationEnabled}
              onValueChange={(val) => updatePreferences({ vibrationEnabled: val })}
              trackColor={{ false: Colors.border, true: Colors.sageGreen }}
              thumbColor={vibrationEnabled ? Colors.primary : Colors.pureWhite}
            />
          </View>

          <View className="gap-sm pt-sm border-t border-border">
            <Text className="font-label-bold text-label-md text-on-surface">
              Preferred Vibration Strength
            </Text>
            <Text className="font-body text-body-sm text-on-surface-variant">
              {capabilities?.hasAmplitudeControl
                ? 'Supported by this device motor (scales pulse amplitude within hardware limits).'
                : 'Your device uses timing-based vibration; amplitude scaling has limited effect.'}
            </Text>
            <View className="flex-row gap-sm">
              {STRENGTH_OPTIONS.map((opt) => {
                const active = Math.abs(vibrationStrength - opt.value) < 0.08;
                return (
                  <Pressable
                    key={opt.label}
                    onPress={() => updatePreferences({ vibrationStrength: opt.value })}
                    className={`flex-1 min-h-11 rounded-input border items-center justify-center ${
                      active
                        ? 'bg-primary border-primary'
                        : 'bg-surface border-border active:bg-pale-mint'
                    }`}
                  >
                    <Text
                      className={`font-label-bold text-label-md ${
                        active ? 'text-on-primary' : 'text-on-surface-variant'
                      }`}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <SecondaryButton
              label="Test Current Feel"
              icon="vibration"
              tone="mint"
              compact
              onPress={handlePreviewTest}
            />

            {lastAdaptationNote ? <Toast message={lastAdaptationNote} tone="info" /> : null}
          </View>

          <View className="gap-sm pt-sm border-t border-border">
            <Text className="font-label-bold text-label-md text-on-surface">
              Pattern Speed
            </Text>
            <Text className="font-body text-body-sm text-on-surface-variant">
              Slow down vibrations for easier recognition or speed up quick cues.
            </Text>
            <View className="flex-row gap-sm" accessibilityRole="radiogroup">
              {SPEED_OPTIONS.map((opt) => {
                const active = patternSpeed === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => updatePreferences({ patternSpeed: opt.value })}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    className={`flex-1 min-h-11 rounded-input border items-center justify-center ${
                      active
                        ? 'bg-primary border-primary'
                        : 'bg-surface border-border active:bg-pale-mint'
                    }`}
                  >
                    <Text
                      className={`font-label-bold text-label-md ${
                        active ? 'text-on-primary' : 'text-on-surface-variant'
                      }`}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View className="gap-sm pt-sm border-t border-border">
            <Text className="font-label-bold text-label-md text-on-surface">
              Pattern Repetition
            </Text>
            <View className="flex-row gap-sm" accessibilityRole="radiogroup">
              {([1, 2, 3] as const).map((rep) => {
                const active = defaultRepetition === rep;
                return (
                  <Pressable
                    key={rep}
                    onPress={() => updatePreferences({ defaultRepetition: rep })}
                    accessibilityRole="radio"
                    accessibilityLabel={`Repeat ${rep} ${rep === 1 ? 'time' : 'times'}`}
                    accessibilityState={{ checked: active }}
                    className={`flex-1 min-h-11 rounded-input border items-center justify-center ${
                      active
                        ? 'bg-primary border-primary'
                        : 'bg-surface border-border active:bg-pale-mint'
                    }`}
                  >
                    <Text
                      className={`font-label-bold text-label-md ${
                        active ? 'text-on-primary' : 'text-on-surface-variant'
                      }`}
                      style={{ fontVariant: ['tabular-nums'] }}
                    >
                      {rep}x
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        <View className="bg-pure-white border border-border rounded-md p-standard gap-standard">
          <View className="flex-row items-center justify-between gap-compact">
            <View className="flex-1 gap-minimal">
              <Text className="font-label-bold text-label-lg text-on-surface">
                Quiet Hours ({String(quietHoursStartHour).padStart(2, '0')}:00 –{' '}
                {String(quietHoursEndHour).padStart(2, '0')}:00)
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                Silence routine notification vibrations overnight while keeping manual practice active.
              </Text>
            </View>
            <Switch
              value={quietHoursEnabled}
              accessibilityLabel="Enable Quiet Hours"
              onValueChange={(val) => updatePreferences({ quietHoursEnabled: val })}
              trackColor={{ false: Colors.border, true: Colors.sageGreen }}
              thumbColor={quietHoursEnabled ? Colors.primary : Colors.pureWhite}
            />
          </View>

          {quietHoursEnabled ? (
            <>
              <View className="flex-row gap-compact pt-sm border-t border-border">
                <View className="flex-1 gap-minimal">
                  <Text className="font-label text-label-sm text-on-surface-variant">
                    Start Hour
                  </Text>
                  <View className="flex-row items-center gap-xs">
                    <Pressable
                      onPress={() =>
                        updatePreferences({ quietHoursStartHour: (quietHoursStartHour + 23) % 24 })
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Decrease Quiet Hours start hour"
                      className="w-10 h-10 rounded-input border border-border bg-surface items-center justify-center"
                    >
                      <Text className="font-label-bold text-label-md text-on-surface">-</Text>
                    </Pressable>
                    <Text
                      className="font-label-bold text-label-md text-on-surface flex-1 text-center"
                      style={{ fontVariant: ['tabular-nums'] }}
                    >
                      {String(quietHoursStartHour).padStart(2, '0')}:00
                    </Text>
                    <Pressable
                      onPress={() =>
                        updatePreferences({ quietHoursStartHour: (quietHoursStartHour + 1) % 24 })
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Increase Quiet Hours start hour"
                      className="w-10 h-10 rounded-input border border-border bg-surface items-center justify-center"
                    >
                      <Text className="font-label-bold text-label-md text-on-surface">+</Text>
                    </Pressable>
                  </View>
                </View>

                <View className="flex-1 gap-minimal">
                  <Text className="font-label text-label-sm text-on-surface-variant">
                    End Hour
                  </Text>
                  <View className="flex-row items-center gap-xs">
                    <Pressable
                      onPress={() =>
                        updatePreferences({ quietHoursEndHour: (quietHoursEndHour + 23) % 24 })
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Decrease Quiet Hours end hour"
                      className="w-10 h-10 rounded-input border border-border bg-surface items-center justify-center"
                    >
                      <Text className="font-label-bold text-label-md text-on-surface">-</Text>
                    </Pressable>
                    <Text
                      className="font-label-bold text-label-md text-on-surface flex-1 text-center"
                      style={{ fontVariant: ['tabular-nums'] }}
                    >
                      {String(quietHoursEndHour).padStart(2, '0')}:00
                    </Text>
                    <Pressable
                      onPress={() =>
                        updatePreferences({ quietHoursEndHour: (quietHoursEndHour + 1) % 24 })
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Increase Quiet Hours end hour"
                      className="w-10 h-10 rounded-input border border-border bg-surface items-center justify-center"
                    >
                      <Text className="font-label-bold text-label-md text-on-surface">+</Text>
                    </Pressable>
                  </View>
                </View>
              </View>

              <View className="flex-row items-center justify-between gap-compact pt-sm border-t border-border">
                <View className="flex-1 gap-minimal">
                  <Text className="font-label-bold text-label-md text-on-surface">
                    Allow Emergency Alerts During Quiet Hours
                  </Text>
                  <Text className="font-body text-body-sm text-on-surface-variant">
                    Critical safety alerts still vibrate even while Quiet Hours are on.
                  </Text>
                </View>
                <Switch
                  value={emergencyOverrideQuietHours}
                  accessibilityLabel="Allow Emergency Alerts During Quiet Hours"
                  onValueChange={(val) => updatePreferences({ emergencyOverrideQuietHours: val })}
                  trackColor={{ false: Colors.border, true: Colors.sageGreen }}
                  thumbColor={emergencyOverrideQuietHours ? Colors.primary : Colors.pureWhite}
                />
              </View>
            </>
          ) : null}
        </View>

        {/* Notification Access & Playback Preferences */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-standard">
          <SectionHeader title="Notification Alerts" />

          <View className="gap-sm">
            <View className="flex-row items-center justify-between gap-compact">
              <Text className="font-label-bold text-label-md text-on-surface">
                Notification Access
              </Text>
              <View
                className={`px-compact py-0.5 rounded-full ${
                  notificationStatus.permissionGranted ? 'bg-soft-mint' : 'bg-surface border border-border'
                }`}
              >
                <Text
                  className={`font-label text-label-sm ${
                    notificationStatus.permissionGranted ? 'text-on-soft-mint' : 'text-on-surface-variant'
                  }`}
                >
                  {Platform.OS === 'ios'
                    ? 'iOS Restricted'
                    : !notificationStatus.supported
                      ? 'Android Device Only'
                      : notificationStatus.permissionGranted
                        ? notificationStatus.serviceConnected
                          ? 'Active'
                          : 'Enabled (Reconnect)'
                        : 'Off'}
                </Text>
              </View>
            </View>
            <Text className="font-body text-body-sm text-on-surface-variant">
              Enable Vibro under Android Notification Access so allowed messages, OTPs, payments,
              and calls vibrate automatically even when Vibro is closed.
            </Text>

            {Platform.OS !== 'ios' ? (
              <View className="flex-row flex-wrap gap-sm">
                <SecondaryButton
                  label={
                    notificationStatus.permissionGranted
                      ? 'Manage Notification Access'
                      : 'Enable Notification Access'
                  }
                  icon="notifications-active"
                  compact
                  onPress={() => void openAccessSettings()}
                />
                {notificationStatus.permissionGranted && !notificationStatus.serviceConnected ? (
                  <SecondaryButton
                    label="Reconnect Service"
                    icon="refresh"
                    compact
                    onPress={() => void rebindService()}
                  />
                ) : null}
                {notificationStatus.permissionGranted && !notificationStatus.batteryOptimizationIgnored ? (
                  <SecondaryButton
                    label="Battery Reliability"
                    icon="battery-charging-full"
                    compact
                    onPress={() => void openBatterySettings()}
                  />
                ) : null}
              </View>
            ) : null}
          </View>

          <View className="flex-row items-center justify-between gap-compact pt-sm border-t border-border">
            <View className="flex-1 gap-minimal">
              <Text className="font-label-bold text-label-lg text-on-surface">
                Automatic Haptic Notifications
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                Automatically convert incoming alerts to touch in foreground and background.
              </Text>
            </View>
            <Switch
              value={automaticHapticEnabled}
              accessibilityLabel="Automatic Haptic Notifications"
              onValueChange={(val) => void handleToggleAutomaticNotifications(val)}
              trackColor={{ false: Colors.border, true: Colors.sageGreen }}
              thumbColor={automaticHapticEnabled ? Colors.primary : Colors.pureWhite}
            />
          </View>

          <View className="flex-row items-center justify-between gap-compact pt-sm border-t border-border">
            <View className="flex-1 gap-minimal">
              <Text className="font-label-bold text-label-md text-on-surface">
                Emergency Alert Pass-Through
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                Always convert critical safety and security alerts even if apps are filtered.
              </Text>
            </View>
            <Switch
              value={notificationStatus.emergencyPassThrough}
              accessibilityLabel="Emergency Alert Pass-Through"
              onValueChange={(val) => void setEmergencyPassThrough(val)}
              trackColor={{ false: Colors.border, true: Colors.sageGreen }}
              thumbColor={notificationStatus.emergencyPassThrough ? Colors.primary : Colors.pureWhite}
            />
          </View>

          <Pressable
            onPress={() => void handleOpenAppPicker()}
            accessibilityRole="button"
            accessibilityLabel="Choose monitored notification apps"
            className="min-h-12 px-compact py-sm rounded-input border border-border bg-surface flex-row items-center justify-between gap-compact active:bg-pale-mint"
          >
            <View className="flex-1">
              <Text className="font-label-bold text-label-md text-on-surface">
                Monitored Apps
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                {notificationStatus.monitoredPackages.length === 0
                  ? 'All meaningful apps (Automatic)'
                  : `${notificationStatus.monitoredPackages.length} selected apps`}
              </Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={Colors.onSurfaceVariant} />
          </Pressable>
        </View>

        <View className="bg-pure-white border border-border rounded-md p-standard gap-standard">
          <View className="flex-row items-center justify-between gap-compact">
            <View className="flex-1 gap-minimal">
              <Text className="font-label-bold text-label-lg text-on-surface">
                Haptic Confirmation Cue
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                Trigger a light selection pulse when starting a pattern.
              </Text>
            </View>
            <Switch
              value={soundFeedbackEnabled}
              onValueChange={(val) => updatePreferences({ soundFeedbackEnabled: val })}
              trackColor={{ false: Colors.border, true: Colors.sageGreen }}
              thumbColor={soundFeedbackEnabled ? Colors.primary : Colors.pureWhite}
            />
          </View>

          <View className="flex-row items-center justify-between gap-compact pt-sm border-t border-border">
            <View className="flex-1 gap-minimal">
              <Text className="font-label-bold text-label-lg text-on-surface">
                Reduced Motion
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                Minimizes visual transitions while keeping tactile timelines clear.
              </Text>
            </View>
            <Switch
              value={reducedMotion}
              onValueChange={(val) => updatePreferences({ reducedMotion: val })}
              trackColor={{ false: Colors.border, true: Colors.sageGreen }}
              thumbColor={reducedMotion ? Colors.primary : Colors.pureWhite}
            />
          </View>

          <View className="flex-row items-center justify-between gap-compact pt-sm border-t border-border">
            <View className="flex-1 gap-minimal">
              <Text className="font-label-bold text-label-lg text-on-surface">
                Auto-Preview Highlights
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                Highlight individual pulse bars as vibrations play.
              </Text>
            </View>
            <Switch
              value={hapticPreviewEnabled}
              onValueChange={(val) => updatePreferences({ hapticPreviewEnabled: val })}
              trackColor={{ false: Colors.border, true: Colors.sageGreen }}
              thumbColor={hapticPreviewEnabled ? Colors.primary : Colors.pureWhite}
            />
          </View>
        </View>

        {/* Quick Navigation to Tools, History & Account */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <SectionHeader title="Tools, History & Account" />
          <View className="gap-sm">
            {[
              {
                label: 'Message Translator',
                sub: 'Convert text notifications or phrases into tactile patterns',
                icon: 'translate' as const,
                route: '/translator',
              },
              {
                label: 'Pattern Library',
                sub: 'Browse all official Vibro signals and meanings',
                icon: 'grid-view' as const,
                route: '/patterns',
              },
              {
                label: 'Custom Pattern Editor',
                sub: 'Design and test your own vibration sequences',
                icon: 'tune' as const,
                route: '/patterns/custom',
              },
              {
                label: 'Translation History',
                sub: 'Replay and manage past message conversions',
                icon: 'history' as const,
                route: '/(tabs)/history',
              },
              {
                label: 'Profile & Cloud Backup',
                sub: 'Hardware diagnostics, local storage wipe & optional sync',
                icon: 'person' as const,
                route: '/profile',
              },
            ].map((item) => (
              <Pressable
                key={item.route}
                onPress={() => router.push(item.route as never)}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                className="min-h-12 px-compact py-sm rounded-input border border-border bg-surface flex-row items-center justify-between gap-compact active:bg-pale-mint"
              >
                <View className="flex-row items-center gap-compact flex-1">
                  <View className="w-9 h-9 rounded-sm bg-soft-mint items-center justify-center">
                    <MaterialIcons name={item.icon} size={18} color={Colors.primary} />
                  </View>
                  <View className="flex-1">
                    <Text className="font-label-bold text-label-md text-on-surface">
                      {item.label}
                    </Text>
                    <Text className="font-body text-body-sm text-on-surface-variant">
                      {item.sub}
                    </Text>
                  </View>
                </View>
                <MaterialIcons name="chevron-right" size={20} color={Colors.onSurfaceVariant} />
              </Pressable>
            ))}
          </View>
        </View>
      </View>
      <TalkBackGuideModal
        visible={guideOpen}
        screenReaderActive={screenReaderActive}
        onClose={() => setGuideOpen(false)}
      />

      <Modal
        visible={appPickerOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setAppPickerOpen(false)}
      >
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-pure-white rounded-t-lg p-standard gap-compact max-h-[75%]">
            <View className="flex-row items-center justify-between gap-compact">
              <Text className="font-headline text-headline-sm text-on-surface">
                Monitored Apps
              </Text>
              <Pressable
                onPress={() => setAppPickerOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close monitored apps picker"
                className="min-h-10 px-compact py-minimal rounded-input border border-border justify-center"
              >
                <Text className="font-label-bold text-label-sm text-on-surface">Done</Text>
              </Pressable>
            </View>

            <SecondaryButton
              label="Monitor All Meaningful Apps (Default)"
              icon="done-all"
              compact
              onPress={() => void clearMonitoredApps()}
            />

            <ScrollView className="max-h-80" contentContainerStyle={{ gap: 8 }}>
              {loadingApps ? (
                <Text className="font-body text-body-sm text-on-surface-variant py-4 text-center">
                  Loading installed apps...
                </Text>
              ) : installedApps.length === 0 ? (
                <Text className="font-body text-body-sm text-on-surface-variant py-4 text-center">
                  Installed app list is available on Android devices with Notification Access enabled.
                </Text>
              ) : (
                installedApps.map((app) => {
                  const selected = notificationStatus.monitoredPackages.includes(app.packageName);
                  return (
                    <Pressable
                      key={app.packageName}
                      onPress={() => void toggleAppPackage(app.packageName)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      className={`px-compact py-sm rounded-input border flex-row items-center justify-between ${
                        selected ? 'bg-pale-mint border-primary' : 'bg-surface border-border'
                      }`}
                    >
                      <Text className="font-label-bold text-label-md text-on-surface flex-1" numberOfLines={1}>
                        {app.appName}
                      </Text>
                      <MaterialIcons
                        name={selected ? 'check-box' : 'check-box-outline-blank'}
                        size={20}
                        color={selected ? Colors.primary : Colors.onSurfaceVariant}
                      />
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScreenContainer>
  );
}
