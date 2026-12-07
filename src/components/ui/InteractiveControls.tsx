import React from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Colors } from '@/theme/tokens';
import { PrimaryButton, SecondaryButton } from './Buttons';

export function CategoryChip({
  label,
  selected = false,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      className={`min-h-9 px-compact py-minimal rounded-full border items-center justify-center ${
        selected
          ? 'bg-primary border-primary'
          : 'bg-pure-white border-border active:bg-pale-mint'
      }`}
    >
      <Text
        className={`font-label text-label-md text-center ${
          selected ? 'text-on-primary' : 'text-on-surface-variant'
        }`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function ProgressBar({
  progress,
  accessibilityLabel,
}: {
  progress: number;
  accessibilityLabel: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  return (
    <View
      className="w-full h-2.5 rounded-full bg-soft-mint overflow-hidden"
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: clamped }}
    >
      <View className="h-full rounded-full bg-primary" style={{ width: `${clamped}%` }} />
    </View>
  );
}

export function QuizOption({
  label,
  state,
  disabled,
  onPress,
}: {
  label: string;
  state: 'idle' | 'selected' | 'correct' | 'incorrect';
  disabled?: boolean;
  onPress: () => void;
}) {
  const borderBg =
    state === 'correct'
      ? 'bg-soft-mint border-primary'
      : state === 'incorrect'
        ? 'bg-soft-sky border-error'
        : state === 'selected'
          ? 'bg-pale-mint border-primary'
          : 'bg-pure-white border-border active:bg-pale-mint';

  const iconName =
    state === 'correct'
      ? 'check-circle'
      : state === 'incorrect'
        ? 'cancel'
        : state === 'selected'
          ? 'radio-button-checked'
          : 'radio-button-unchecked';

  const iconColor =
    state === 'correct'
      ? Colors.primary
      : state === 'incorrect'
        ? Colors.error
        : state === 'selected'
          ? Colors.primary
          : Colors.onSurfaceVariant;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: state === 'selected', disabled }}
      className={`w-full min-h-12 px-standard py-sm rounded-input border flex-row items-center justify-between gap-compact ${borderBg}`}
    >
      <Text className="font-label-bold text-label-lg text-on-surface flex-1">{label}</Text>
      <MaterialIcons name={iconName} size={22} color={iconColor} />
    </Pressable>
  );
}

export function ConfirmationModal({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View className="flex-1 bg-black/35 justify-center px-section">
        <View className="bg-pure-white border border-border rounded-lg p-section gap-standard">
          <View className="gap-minimal">
            <Text className="font-headline text-headline-md text-on-surface">{title}</Text>
            <Text className="font-body text-body-md text-on-surface-variant">{message}</Text>
          </View>
          <View className="gap-sm">
            <PrimaryButton
              label={confirmLabel}
              onPress={onConfirm}
              variant={destructive ? 'danger' : 'primary'}
            />
            <SecondaryButton label={cancelLabel} onPress={onCancel} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function Toast({
  message,
  tone = 'success',
}: {
  message: string | null;
  tone?: 'success' | 'info' | 'warning' | 'error';
}) {
  if (!message) return null;

  const styleMap = {
    success: {
      bg: 'bg-soft-mint border-border',
      icon: 'check-circle' as const,
      iconColor: Colors.primary,
      text: 'text-on-soft-mint',
    },
    info: {
      bg: 'bg-soft-sky border-border',
      icon: 'info' as const,
      iconColor: Colors.info,
      text: 'text-on-soft-sky',
    },
    warning: {
      bg: 'bg-pale-mint border-warning',
      icon: 'warning-amber' as const,
      iconColor: Colors.warning,
      text: 'text-on-surface',
    },
    error: {
      bg: 'bg-soft-sky border-error',
      icon: 'error-outline' as const,
      iconColor: Colors.error,
      text: 'text-on-error',
    },
  }[tone];

  return (
    <View
      className={`rounded-input border px-compact py-sm flex-row items-center gap-sm ${styleMap.bg}`}
      accessibilityLiveRegion="polite"
    >
      <MaterialIcons name={styleMap.icon} size={20} color={styleMap.iconColor} />
      <Text className={`font-body text-body-sm flex-1 ${styleMap.text}`}>{message}</Text>
    </View>
  );
}
