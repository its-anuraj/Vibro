import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { getAccessibleTheme } from '@/features/accessibility/profiles';
import { usePreferencesStore } from '@/store/preferencesStore';

export function VibroLogoMark({ size = 40 }: { size?: number }) {
  return (
    <View
      className="rounded-sm bg-soft-mint border border-border flex-row items-center justify-center gap-[3px]"
      style={{ width: size, height: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View className="w-[2.5px] h-2.5 rounded-full bg-primary" />
      <View className="w-[2.5px] h-4 rounded-full bg-primary" />
      <View className="w-[2.5px] h-3 rounded-full bg-primary" />
      <View className="w-[2.5px] h-2 rounded-full bg-primary" />
    </View>
  );
}

/** @deprecated Prefer VibroLogoMark. Retained for backwards compatibility. */
export const HapticLangLogoMark = VibroLogoMark;

interface AppHeaderProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  backLabel?: string;
  onBack?: () => void;
  badgeText?: string;
  badgeTone?: 'mint' | 'sky' | 'warning';
  rightSlot?: React.ReactNode;
  showBrand?: boolean;
  singleLineTitle?: boolean;
}

export function AppHeader({
  title,
  subtitle,
  showBack = false,
  backLabel = 'Go back',
  onBack,
  badgeText,
  badgeTone = 'mint',
  rightSlot,
  showBrand = false,
  singleLineTitle = false,
}: AppHeaderProps) {
  const router = useRouter();
  const highContrastMode = usePreferencesStore((s) => s.highContrastMode);
  const textScale = usePreferencesStore((s) => s.textScale);
  const a11yTheme = getAccessibleTheme(highContrastMode, textScale);

  const handleBack = () => {
    if (onBack) {
      onBack();
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  const badgeBg =
    badgeTone === 'sky'
      ? 'bg-soft-sky'
      : badgeTone === 'warning'
        ? 'bg-pale-mint border border-warning'
        : 'bg-soft-mint';
  const badgeTextColor =
    badgeTone === 'sky'
      ? 'text-on-soft-sky'
      : badgeTone === 'warning'
        ? 'text-on-warning'
        : 'text-on-soft-mint';

  if (showBack) {
    const autoScale = Boolean(singleLineTitle || badgeText);
    return (
      <View className="px-section pt-compact pb-standard flex-row items-center justify-between gap-compact">
        <View className="flex-row items-center gap-compact flex-1">
          <Pressable
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel={backLabel}
            style={
              highContrastMode
                ? { borderColor: a11yTheme.borderColor, borderWidth: 2 }
                : undefined
            }
            className="w-11 h-11 rounded-full bg-pale-mint border border-border items-center justify-center active:bg-soft-mint shrink-0"
          >
            <MaterialIcons name="arrow-back" size={20} color={a11yTheme.primaryBg} />
          </Pressable>
          <View className="flex-1 gap-minimal">
            <Text
              className="font-headline text-headline-md text-on-surface"
              style={
                textScale !== 1.0 || highContrastMode
                  ? {
                      fontSize: a11yTheme.scaleFont(21),
                      lineHeight: a11yTheme.scaleFont(28),
                      color: a11yTheme.primaryText,
                    }
                  : undefined
              }
              numberOfLines={1}
              adjustsFontSizeToFit={autoScale}
              minimumFontScale={singleLineTitle ? 0.72 : 0.78}
              accessibilityRole="header"
            >
              {title}
            </Text>
            {subtitle ? (
              <Text
                className="font-body text-body-sm text-on-surface-variant"
                style={
                  textScale !== 1.0 || highContrastMode
                    ? {
                        fontSize: a11yTheme.scaleFont(13),
                        lineHeight: a11yTheme.scaleFont(19),
                        color: a11yTheme.secondaryText,
                      }
                    : undefined
                }
                numberOfLines={singleLineTitle ? 2 : 1}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
        </View>
        {badgeText ? (
          <View className={`px-compact py-minimal rounded-full shrink-0 ${badgeBg}`}>
            <Text className={`font-label text-label-sm ${badgeTextColor}`}>{badgeText}</Text>
          </View>
        ) : null}
        {rightSlot ? <View className="shrink-0">{rightSlot}</View> : null}
      </View>
    );
  }

  return (
    <View className="px-section pt-compact pb-standard gap-compact">
      {showBrand ? (
        <View className="flex-row items-center justify-between gap-compact">
          <View className="flex-row items-center gap-compact">
            <VibroLogoMark />
            <Text className="font-headline text-headline-sm text-on-surface">Vibro</Text>
          </View>
          {rightSlot}
        </View>
      ) : null}

      <View className="flex-row items-center justify-between gap-compact">
        <View className="flex-1 gap-minimal">
          <Text
            className="font-headline text-headline-lg text-on-surface"
            style={
              textScale !== 1.0 || highContrastMode
                ? {
                    fontSize: a11yTheme.scaleFont(26),
                    lineHeight: a11yTheme.scaleFont(34),
                    color: a11yTheme.primaryText,
                  }
                : undefined
            }
            numberOfLines={singleLineTitle ? 1 : undefined}
            adjustsFontSizeToFit={singleLineTitle}
            minimumFontScale={singleLineTitle ? 0.72 : undefined}
            accessibilityRole="header"
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              className="font-body text-body-md text-on-surface-variant"
              style={
                textScale !== 1.0 || highContrastMode
                  ? {
                      fontSize: a11yTheme.scaleFont(15),
                      lineHeight: a11yTheme.scaleFont(22),
                      color: a11yTheme.secondaryText,
                    }
                  : undefined
              }
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        {!showBrand && badgeText ? (
          <View className={`px-compact py-minimal rounded-full ${badgeBg}`}>
            <Text className={`font-label text-label-sm ${badgeTextColor}`}>{badgeText}</Text>
          </View>
        ) : null}
        {!showBrand ? rightSlot : null}
      </View>
    </View>
  );
}
