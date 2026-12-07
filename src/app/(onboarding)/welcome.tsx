import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { PrimaryButton } from '@/components/ui/Buttons';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import {
  ACCESSIBILITY_PROFILE_DEFS,
  ACCESSIBILITY_PROFILES,
} from '@/features/accessibility/profiles';
import { usePreferencesStore } from '@/store/preferencesStore';
import { Colors } from '@/theme/tokens';

const SLIDES = [
  {
    icon: 'vibration' as const,
    title: 'Feel Information.',
    body: 'Turn meaningful messages like cab arrivals, turns, deliveries, and alerts into crisp tactile vibration patterns.',
    badge: '1 of 3',
  },
  {
    icon: 'hub' as const,
    title: 'Predictable By Design.',
    body: 'The same alert always creates the same clear vibration rhythm, making every signal easy to recognize over time.',
    badge: '2 of 3',
  },
  {
    icon: 'school' as const,
    title: 'Learn Your Tactile Language.',
    body: 'Explore the pattern library, practice blind recognition quizzes, and build custom signals that fit your routine.',
    badge: '3 of 3',
  },
] as const;

export default function OnboardingWelcomeScreen() {
  const router = useRouter();
  const updatePreferences = usePreferencesStore((s) => s.updatePreferences);
  const accessibilityProfile = usePreferencesStore((s) => s.accessibilityProfile);
  const applyAccessibilityProfile = usePreferencesStore((s) => s.applyAccessibilityProfile);
  const [step, setStep] = useState(0);

  const safeStep = Math.max(0, Math.min(step, SLIDES.length - 1));
  const slide = SLIDES[safeStep];

  const handleSkip = async () => {
    await updatePreferences({ onboardingCompleted: true });
    router.replace('/(tabs)');
  };

  const handleNext = () => {
    if (safeStep < SLIDES.length - 1) {
      setStep((s) => Math.min(s + 1, SLIDES.length - 1));
    } else {
      router.push('/(onboarding)/permissions');
    }
  };

  return (
    <ScreenContainer showOfflineBanner={false}>
      <View className="flex-1 px-section py-compact justify-between">
        <View className="flex-row items-center justify-between">
          <View className="px-compact py-minimal rounded-full bg-soft-mint">
            <Text className="font-label text-label-sm text-on-soft-mint">{slide.badge}</Text>
          </View>
          <Pressable
            onPress={handleSkip}
            accessibilityRole="button"
            accessibilityLabel="Skip onboarding"
            className="min-h-11 px-compact justify-center"
          >
            <Text className="font-label-bold text-label-md text-primary">Skip</Text>
          </Pressable>
        </View>

        <View className="bg-pure-white border border-border rounded-lg p-section gap-compact items-center">
          <View className="w-16 h-16 rounded-full bg-soft-mint border border-border items-center justify-center">
            <MaterialIcons name={slide.icon} size={30} color={Colors.primary} />
          </View>
          <Text className="font-headline text-headline-lg text-on-surface text-center">
            {slide.title}
          </Text>
          <Text className="font-body text-body-md text-on-surface-variant text-center">
            {slide.body}
          </Text>

          <View className="flex-row items-center gap-sm pt-sm">
            {SLIDES.map((_, idx) => (
              <View
                key={`dot-${idx}`}
                className={`h-2 rounded-full ${
                  idx === safeStep ? 'w-7 bg-primary' : 'w-2 bg-soft-mint'
                }`}
              />
            ))}
          </View>
        </View>

        <View className="gap-compact">
          <View className="bg-pure-white border border-border rounded-md p-compact gap-sm">
            <Text className="font-label-bold text-label-sm text-on-surface">
              Choose Your Accessibility Mode (optional)
            </Text>
            <View className="flex-row flex-wrap gap-sm" accessibilityRole="radiogroup">
              {ACCESSIBILITY_PROFILES.map((id) => {
                const def = ACCESSIBILITY_PROFILE_DEFS[id];
                const selected = accessibilityProfile === id;
                return (
                  <Pressable
                    key={id}
                    onPress={() => void applyAccessibilityProfile(id)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    className={`min-h-11 px-compact py-minimal rounded-full border justify-center ${
                      selected
                        ? 'bg-primary border-primary'
                        : 'bg-surface border-border active:bg-pale-mint'
                    }`}
                  >
                    <Text
                      className={`font-label text-label-sm ${
                        selected ? 'text-on-primary' : 'text-on-surface-variant'
                      }`}
                    >
                      {def.shortTitle}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <PrimaryButton
            label={safeStep < SLIDES.length - 1 ? 'Continue' : 'Check Device Compatibility'}
            icon="arrow-forward"
            onPress={handleNext}
          />
          <Text className="font-body text-body-sm text-on-surface-variant text-center">
            No account required — core translation, vibration, and learning work offline.
          </Text>
        </View>
      </View>
    </ScreenContainer>
  );
}
