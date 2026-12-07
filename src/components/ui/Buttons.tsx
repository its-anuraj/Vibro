import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { getAccessibleTheme } from '@/features/accessibility/profiles';
import { usePreferencesStore } from '@/store/preferencesStore';
import { Colors } from '@/theme/tokens';

type IconName = React.ComponentProps<typeof MaterialIcons>['name'];

interface PrimaryButtonProps {
  label: string;
  onPress: () => void;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'danger';
  accessibilityHint?: string;
  testID?: string;
}

export function PrimaryButton({
  label,
  onPress,
  icon,
  loading = false,
  disabled = false,
  variant = 'primary',
  accessibilityHint,
  testID,
}: PrimaryButtonProps) {
  const highContrastMode = usePreferencesStore((s) => s.highContrastMode);
  const textScale = usePreferencesStore((s) => s.textScale);
  const a11yTheme = getAccessibleTheme(highContrastMode, textScale);
  const isDisabled = disabled || loading;
  const bgClass =
    variant === 'danger'
      ? 'bg-error active:opacity-90'
      : 'bg-primary active:bg-on-primary-container';
  const textClass = variant === 'danger' ? 'text-on-error' : 'text-on-primary';
  const iconColor = variant === 'danger' ? Colors.onError : Colors.onPrimary;

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={
        highContrastMode && variant === 'primary'
          ? {
              backgroundColor: a11yTheme.primaryBg,
              borderColor: a11yTheme.borderColor,
              borderWidth: 2,
            }
          : undefined
      }
      className={`min-h-12 px-standard py-compact rounded-input flex-row items-center justify-center gap-sm ${bgClass} ${
        isDisabled ? 'opacity-50' : ''
      }`}
    >
      {loading ? (
        <ActivityIndicator size="small" color={iconColor} />
      ) : icon ? (
        <MaterialIcons name={icon} size={20} color={iconColor} />
      ) : null}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
        className={`font-label-bold text-label-lg text-center ${textClass}`}
        style={
          textScale !== 1.0
            ? { fontSize: a11yTheme.scaleFont(15), lineHeight: a11yTheme.scaleFont(20) }
            : undefined
        }
      >
        {label}
      </Text>
    </Pressable>
  );
}

interface SecondaryButtonProps {
  label: string;
  onPress: () => void;
  icon?: IconName;
  disabled?: boolean;
  tone?: 'default' | 'mint' | 'danger';
  compact?: boolean;
  accessibilityHint?: string;
  testID?: string;
}

export function SecondaryButton({
  label,
  onPress,
  icon,
  disabled = false,
  tone = 'default',
  compact = false,
  accessibilityHint,
  testID,
}: SecondaryButtonProps) {
  const highContrastMode = usePreferencesStore((s) => s.highContrastMode);
  const textScale = usePreferencesStore((s) => s.textScale);
  const a11yTheme = getAccessibleTheme(highContrastMode, textScale);
  const bgClass =
    tone === 'mint'
      ? 'bg-pale-mint border-border active:bg-soft-mint'
      : tone === 'danger'
        ? 'bg-pure-white border-error active:bg-soft-sky'
        : 'bg-pure-white border-border active:bg-pale-mint';
  const textColorClass =
    tone === 'danger' ? 'text-error' : tone === 'mint' ? 'text-on-soft-mint' : 'text-primary';
  const iconColor =
    tone === 'danger'
      ? Colors.error
      : highContrastMode
        ? a11yTheme.primaryBg
        : Colors.primary;

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      style={
        highContrastMode && tone !== 'danger'
          ? { borderColor: a11yTheme.borderColor, borderWidth: 2 }
          : undefined
      }
      className={`${compact ? 'min-h-11 px-sm py-sm gap-minimal' : 'min-h-12 px-standard py-compact gap-sm'} rounded-input border flex-row items-center justify-center ${bgClass} ${
        disabled ? 'opacity-50' : ''
      }`}
    >
      {icon ? <MaterialIcons name={icon} size={compact ? 17 : 18} color={iconColor} /> : null}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.82}
        className={`font-label-bold text-center ${compact ? 'text-label-md' : 'text-label-lg'} ${textColorClass}`}
        style={
          textScale !== 1.0 || (highContrastMode && tone !== 'danger')
            ? {
                fontSize: a11yTheme.scaleFont(compact ? 13 : 15),
                lineHeight: a11yTheme.scaleFont(compact ? 18 : 20),
                color: highContrastMode && tone !== 'danger' ? a11yTheme.primaryBg : undefined,
              }
            : undefined
        }
      >
        {label}
      </Text>
    </Pressable>
  );
}

interface IconButtonProps {
  icon: IconName;
  accessibilityLabel: string;
  onPress: () => void;
  active?: boolean;
  size?: number;
  disabled?: boolean;
  testID?: string;
}

export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  active = false,
  size = 20,
  disabled = false,
  testID,
}: IconButtonProps) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, selected: active }}
      className={`w-11 h-11 rounded-full border items-center justify-center ${
        active
          ? 'bg-primary border-primary'
          : 'bg-pale-mint border-border active:bg-soft-mint'
      } ${disabled ? 'opacity-50' : ''}`}
    >
      <MaterialIcons
        name={icon}
        size={size}
        color={active ? Colors.onPrimary : Colors.primary}
      />
    </Pressable>
  );
}

export function SectionHeader({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const highContrastMode = usePreferencesStore((s) => s.highContrastMode);
  const textScale = usePreferencesStore((s) => s.textScale);
  const a11yTheme = getAccessibleTheme(highContrastMode, textScale);

  return (
    <View className="flex-row items-center justify-between gap-sm">
      <Text
        numberOfLines={1}
        className="font-headline text-headline-sm text-on-surface flex-1"
        style={
          textScale !== 1.0 || highContrastMode
            ? {
                fontSize: a11yTheme.scaleFont(17),
                lineHeight: a11yTheme.scaleFont(24),
                color: a11yTheme.primaryText,
              }
            : undefined
        }
        accessibilityRole="header"
      >
        {title}
      </Text>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          className="min-h-9 justify-center px-sm shrink-0"
        >
          <Text
            className="font-label text-label-md text-primary"
            style={
              textScale !== 1.0 || highContrastMode
                ? {
                    fontSize: a11yTheme.scaleFont(13),
                    color: a11yTheme.primaryBg,
                  }
                : undefined
            }
          >
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
