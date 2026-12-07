import { Colors } from '@/theme/tokens';
import { PatternSpeed } from '@/types/haptics';

export const ACCESSIBILITY_PROFILES = [
  'standard',
  'blind',
  'deaf_hoh',
  'touch_first',
] as const;

export type AccessibilityProfile = (typeof ACCESSIBILITY_PROFILES)[number];

export const TEXT_SCALE_OPTIONS = [1.0, 1.15, 1.3] as const;
export type TextScaleOption = (typeof TEXT_SCALE_OPTIONS)[number];

export const SPEECH_RATE_OPTIONS = [
  { label: 'Slow', value: 0.75 as const },
  { label: 'Normal', value: 1.0 as const },
  { label: 'Fast', value: 1.25 as const },
] as const;

export type SpeechRateOption = (typeof SPEECH_RATE_OPTIONS)[number]['value'];

export const SPEECH_LANGUAGE_OPTIONS = [
  { label: 'Auto (Indian + Hindi)', value: 'auto' as const },
  { label: 'English (India)', value: 'en-IN' as const },
  { label: 'Hindi (India)', value: 'hi-IN' as const },
  { label: 'English (UK)', value: 'en-GB' as const },
  { label: 'English (US)', value: 'en-US' as const },
] as const;

export type SpeechLanguageOption = (typeof SPEECH_LANGUAGE_OPTIONS)[number]['value'];

export interface AccessibilityProfileDefinition {
  id: AccessibilityProfile;
  title: string;
  shortTitle: string;
  description: string;
  icon: 'accessibility-new' | 'visibility-off' | 'hearing-disabled' | 'touch-app';
  preset: {
    vibrationEnabled: boolean;
    vibrationStrength: number;
    patternSpeed: PatternSpeed;
    defaultRepetition: 1 | 2 | 3;
    speechFeedbackEnabled: boolean;
    autoSpeakImportant: boolean;
    voiceInputEnabled: boolean;
    highContrastMode: boolean;
    textScale: TextScaleOption;
    reducedMotion: boolean;
    talkBackHintsEnabled: boolean;
  };
}

export const ACCESSIBILITY_PROFILE_DEFS: Record<
  AccessibilityProfile,
  AccessibilityProfileDefinition
> = {
  standard: {
    id: 'standard',
    title: 'Standard Mode',
    shortTitle: 'Standard',
    description: 'Balanced tactile pulses, normal speed, standard text size, and manual speech.',
    icon: 'accessibility-new',
    preset: {
      vibrationEnabled: true,
      vibrationStrength: 1.0,
      patternSpeed: 'normal',
      defaultRepetition: 1,
      speechFeedbackEnabled: false,
      autoSpeakImportant: false,
      voiceInputEnabled: true,
      highContrastMode: false,
      textScale: 1.0,
      reducedMotion: false,
      talkBackHintsEnabled: true,
    },
  },
  blind: {
    id: 'blind',
    title: 'Blind & Low Vision',
    shortTitle: 'Blind',
    description:
      'Enables spoken TTS summaries, TalkBack hints, larger text (1.15x), and high-contrast borders.',
    icon: 'visibility-off',
    preset: {
      vibrationEnabled: true,
      vibrationStrength: 1.0,
      patternSpeed: 'normal',
      defaultRepetition: 1,
      speechFeedbackEnabled: true,
      autoSpeakImportant: true,
      voiceInputEnabled: true,
      highContrastMode: true,
      textScale: 1.15,
      reducedMotion: false,
      talkBackHintsEnabled: true,
    },
  },
  deaf_hoh: {
    id: 'deaf_hoh',
    title: 'Deaf & Hard of Hearing',
    shortTitle: 'Deaf / HoH',
    description:
      'Full-strength tactile pulses repeated 2x by default with crisp visual timelines and muted speech.',
    icon: 'hearing-disabled',
    preset: {
      vibrationEnabled: true,
      vibrationStrength: 1.0,
      patternSpeed: 'normal',
      defaultRepetition: 2,
      speechFeedbackEnabled: false,
      autoSpeakImportant: false,
      voiceInputEnabled: true,
      highContrastMode: false,
      textScale: 1.0,
      reducedMotion: false,
      talkBackHintsEnabled: true,
    },
  },
  touch_first: {
    id: 'touch_first',
    title: 'Combined / Touch-First',
    shortTitle: 'Touch-First',
    description:
      'Slower clear pulse spacing (0.75x), 2x repetition, max contrast borders, reduced motion, and 1.3x text.',
    icon: 'touch-app',
    preset: {
      vibrationEnabled: true,
      vibrationStrength: 1.0,
      patternSpeed: 'slow',
      defaultRepetition: 2,
      speechFeedbackEnabled: false,
      autoSpeakImportant: false,
      voiceInputEnabled: true,
      highContrastMode: true,
      textScale: 1.3,
      reducedMotion: true,
      talkBackHintsEnabled: true,
    },
  },
};

export interface AccessibleThemeTokens {
  highContrast: boolean;
  textScale: TextScaleOption;
  surfaceBg: string;
  cardBg: string;
  cardAltBg: string;
  borderColor: string;
  borderWidth: number;
  primaryBg: string;
  onPrimaryText: string;
  primaryText: string;
  secondaryText: string;
  scaleFont: (basePx: number) => number;
}

export function getAccessibleTheme(
  highContrastMode: boolean,
  textScale: TextScaleOption = 1.0
): AccessibleThemeTokens {
  if (highContrastMode) {
    return {
      highContrast: true,
      textScale,
      surfaceBg: '#FFFFFF',
      cardBg: '#FFFFFF',
      cardAltBg: '#EAF4EE',
      borderColor: '#0F241A',
      borderWidth: 2,
      primaryBg: '#0B4F30',
      onPrimaryText: '#FFFFFF',
      primaryText: '#0A1A12',
      secondaryText: '#1D3328',
      scaleFont: (basePx: number) => Math.round(basePx * textScale),
    };
  }

  return {
    highContrast: false,
    textScale,
    surfaceBg: Colors.surface,
    cardBg: Colors.pureWhite,
    cardAltBg: Colors.paleMint,
    borderColor: Colors.border,
    borderWidth: 1,
    primaryBg: Colors.primary,
    onPrimaryText: Colors.onPrimary,
    primaryText: Colors.onSurface,
    secondaryText: Colors.onSurfaceVariant,
    scaleFont: (basePx: number) => Math.round(basePx * textScale),
  };
}
