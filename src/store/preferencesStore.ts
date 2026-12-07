import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import {
  ACCESSIBILITY_PROFILES,
  ACCESSIBILITY_PROFILE_DEFS,
  AccessibilityProfile,
  SPEECH_LANGUAGE_OPTIONS,
  SPEECH_RATE_OPTIONS,
  SpeechLanguageOption,
  SpeechRateOption,
  TEXT_SCALE_OPTIONS,
  TextScaleOption,
} from '@/features/accessibility/profiles';
import { LearningDifficulty } from '@/schemas/learning';
import { PatternSpeed } from '@/types/haptics';

export interface UserPreferencesState {
  vibrationEnabled: boolean;
  vibrationStrength: number; // 0.4 to 1.0
  patternSpeed: PatternSpeed;
  defaultRepetition: 1 | 2 | 3;
  quietHoursEnabled: boolean;
  quietHoursStartHour: number; // 0..23
  quietHoursEndHour: number; // 0..23
  emergencyOverrideQuietHours: boolean;
  preferredDifficulty: LearningDifficulty;
  soundFeedbackEnabled: boolean;
  speechFeedbackEnabled: boolean;
  autoSpeakImportant: boolean;
  voiceInputEnabled: boolean;
  speechRate: SpeechRateOption;
  speechLanguage: SpeechLanguageOption;
  reducedMotion: boolean;
  hapticPreviewEnabled: boolean;
  accessibilityProfile: AccessibilityProfile;
  textScale: TextScaleOption;
  highContrastMode: boolean;
  talkBackHintsEnabled: boolean;
  onboardingCompleted: boolean;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  updatePreferences: (
    patch: Partial<
      Omit<
        UserPreferencesState,
        'hydrated' | 'hydrate' | 'updatePreferences' | 'applyAccessibilityProfile'
      >
    >
  ) => Promise<void>;
  applyAccessibilityProfile: (profile: AccessibilityProfile) => Promise<void>;
}

const PREFS_STORAGE_KEY = 'hapticlang_user_preferences_v1';

const DEFAULT_PREFS = {
  vibrationEnabled: true,
  vibrationStrength: 1.0,
  patternSpeed: 'normal' as PatternSpeed,
  defaultRepetition: 1 as 1 | 2 | 3,
  quietHoursEnabled: false,
  quietHoursStartHour: 22,
  quietHoursEndHour: 7,
  emergencyOverrideQuietHours: true,
  preferredDifficulty: 'beginner' as LearningDifficulty,
  soundFeedbackEnabled: false,
  speechFeedbackEnabled: false,
  autoSpeakImportant: false,
  voiceInputEnabled: true,
  speechRate: 1.0 as SpeechRateOption,
  speechLanguage: 'auto' as SpeechLanguageOption,
  reducedMotion: false,
  hapticPreviewEnabled: true,
  accessibilityProfile: 'standard' as AccessibilityProfile,
  textScale: 1.0 as TextScaleOption,
  highContrastMode: false,
  talkBackHintsEnabled: true,
  onboardingCompleted: false,
};

function clampHour(hour: unknown, fallback: number): number {
  if (typeof hour !== 'number' || !Number.isFinite(hour)) return fallback;
  return Math.max(0, Math.min(23, Math.round(hour)));
}

function clampRepetition(rep: unknown, fallback: 1 | 2 | 3): 1 | 2 | 3 {
  if (rep === 1 || rep === 2 || rep === 3) return rep;
  return fallback;
}

function clampTextScale(val: unknown): TextScaleOption {
  if (typeof val === 'number' && (TEXT_SCALE_OPTIONS as readonly number[]).includes(val)) {
    return val as TextScaleOption;
  }
  return 1.0;
}

function clampSpeechRate(val: unknown): SpeechRateOption {
  const allowed = SPEECH_RATE_OPTIONS.map((o) => o.value) as readonly number[];
  if (typeof val === 'number' && allowed.includes(val)) {
    return val as SpeechRateOption;
  }
  return 1.0;
}

function sanitizeSpeechLanguage(val: unknown): SpeechLanguageOption {
  const allowed = SPEECH_LANGUAGE_OPTIONS.map((o) => o.value) as readonly string[];
  if (typeof val === 'string' && allowed.includes(val)) {
    return val as SpeechLanguageOption;
  }
  return 'auto';
}

function sanitizeProfile(val: unknown): AccessibilityProfile {
  if (typeof val === 'string' && (ACCESSIBILITY_PROFILES as readonly string[]).includes(val)) {
    return val as AccessibilityProfile;
  }
  return 'standard';
}

export const usePreferencesStore = create<UserPreferencesState>((set, get) => ({
  ...DEFAULT_PREFS,
  hydrated: false,

  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const raw = await AsyncStorage.getItem(PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<typeof DEFAULT_PREFS>;
        const validSpeed: PatternSpeed =
          parsed.patternSpeed === 'slow' ||
          parsed.patternSpeed === 'normal' ||
          parsed.patternSpeed === 'fast'
            ? parsed.patternSpeed
            : DEFAULT_PREFS.patternSpeed;

        set({
          ...DEFAULT_PREFS,
          ...parsed,
          vibrationStrength:
            typeof parsed.vibrationStrength === 'number'
              ? Math.max(0.4, Math.min(1, parsed.vibrationStrength))
              : 1.0,
          patternSpeed: validSpeed,
          defaultRepetition: clampRepetition(parsed.defaultRepetition, 1),
          quietHoursStartHour: clampHour(parsed.quietHoursStartHour, 22),
          quietHoursEndHour: clampHour(parsed.quietHoursEndHour, 7),
          accessibilityProfile: sanitizeProfile(parsed.accessibilityProfile),
          textScale: clampTextScale(parsed.textScale),
          speechRate: clampSpeechRate(parsed.speechRate),
          speechLanguage: sanitizeSpeechLanguage(parsed.speechLanguage),
          hydrated: true,
        });
        return;
      }
    } catch {
      // Ignore corrupt cache and recover with defaults
    }
    set({ hydrated: true });
  },

  updatePreferences: async (patch) => {
    const current = get();
    const next = {
      vibrationEnabled: patch.vibrationEnabled ?? current.vibrationEnabled,
      vibrationStrength:
        patch.vibrationStrength !== undefined
          ? Math.max(0.4, Math.min(1, patch.vibrationStrength))
          : current.vibrationStrength,
      patternSpeed: patch.patternSpeed ?? current.patternSpeed,
      defaultRepetition: clampRepetition(patch.defaultRepetition, current.defaultRepetition),
      quietHoursEnabled: patch.quietHoursEnabled ?? current.quietHoursEnabled,
      quietHoursStartHour:
        patch.quietHoursStartHour !== undefined
          ? clampHour(patch.quietHoursStartHour, current.quietHoursStartHour)
          : current.quietHoursStartHour,
      quietHoursEndHour:
        patch.quietHoursEndHour !== undefined
          ? clampHour(patch.quietHoursEndHour, current.quietHoursEndHour)
          : current.quietHoursEndHour,
      emergencyOverrideQuietHours:
        patch.emergencyOverrideQuietHours ?? current.emergencyOverrideQuietHours,
      preferredDifficulty: patch.preferredDifficulty ?? current.preferredDifficulty,
      soundFeedbackEnabled: patch.soundFeedbackEnabled ?? current.soundFeedbackEnabled,
      speechFeedbackEnabled: patch.speechFeedbackEnabled ?? current.speechFeedbackEnabled,
      autoSpeakImportant: patch.autoSpeakImportant ?? current.autoSpeakImportant,
      voiceInputEnabled: patch.voiceInputEnabled ?? current.voiceInputEnabled,
      speechRate:
        patch.speechRate !== undefined
          ? clampSpeechRate(patch.speechRate)
          : current.speechRate,
      speechLanguage:
        patch.speechLanguage !== undefined
          ? sanitizeSpeechLanguage(patch.speechLanguage)
          : current.speechLanguage,
      reducedMotion: patch.reducedMotion ?? current.reducedMotion,
      hapticPreviewEnabled: patch.hapticPreviewEnabled ?? current.hapticPreviewEnabled,
      accessibilityProfile:
        patch.accessibilityProfile !== undefined
          ? sanitizeProfile(patch.accessibilityProfile)
          : current.accessibilityProfile,
      textScale:
        patch.textScale !== undefined ? clampTextScale(patch.textScale) : current.textScale,
      highContrastMode: patch.highContrastMode ?? current.highContrastMode,
      talkBackHintsEnabled: patch.talkBackHintsEnabled ?? current.talkBackHintsEnabled,
      onboardingCompleted: patch.onboardingCompleted ?? current.onboardingCompleted,
    };
    set(next);
    try {
      await AsyncStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Non-fatal persistence warning
    }
  },

  applyAccessibilityProfile: async (profile) => {
    const def = ACCESSIBILITY_PROFILE_DEFS[profile];
    await get().updatePreferences({
      accessibilityProfile: profile,
      ...def.preset,
    });
  },
}));
