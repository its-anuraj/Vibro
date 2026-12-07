import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { PrimaryButton, SecondaryButton } from '@/components/ui/Buttons';
import { Colors } from '@/theme/tokens';

export function OfflineBanner() {
  return (
    <View
      className="mx-section mt-minimal mb-minimal bg-soft-sky border border-border rounded-input px-compact py-sm flex-row items-center gap-sm"
      accessibilityLiveRegion="polite"
    >
      <MaterialIcons name="cloud-off" size={18} color={Colors.onSoftSky} />
      <Text className="font-body text-body-sm text-on-soft-sky flex-1">
        You&apos;re offline. Your saved patterns are still available.
      </Text>
    </View>
  );
}

export function LoadingState({ message = 'Loading...' }: { message?: string }) {
  return (
    <View
      className="bg-pale-mint border border-border rounded-md p-standard flex-row items-center gap-compact"
      accessibilityLiveRegion="polite"
    >
      <ActivityIndicator size="small" color={Colors.primary} />
      <Text className="font-body text-body-md text-on-surface flex-1">{message}</Text>
    </View>
  );
}

export function EmptyState({
  icon = 'inbox',
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: React.ComponentProps<typeof MaterialIcons>['name'];
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View className="bg-pure-white border border-border rounded-md p-section items-center gap-sm">
      <View className="w-11 h-11 rounded-full bg-pale-mint items-center justify-center">
        <MaterialIcons name={icon} size={22} color={Colors.primary} />
      </View>
      <Text className="font-headline text-headline-sm text-on-surface text-center">{title}</Text>
      <Text className="font-body text-body-sm text-on-surface-variant text-center">
        {description}
      </Text>
      {actionLabel && onAction ? (
        <View className="pt-xs w-full">
          <PrimaryButton label={actionLabel} onPress={onAction} />
        </View>
      ) : null}
    </View>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  retryLabel = 'Try Again',
  onRetry,
  secondaryLabel,
  onSecondary,
}: {
  title?: string;
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  return (
    <View
      className="bg-pure-white border border-error rounded-md p-standard gap-compact"
      accessibilityLiveRegion="polite"
    >
      <View className="flex-row items-center gap-sm">
        <MaterialIcons name="error-outline" size={20} color={Colors.error} />
        <Text className="font-headline text-headline-sm text-on-surface flex-1">{title}</Text>
      </View>
      <Text className="font-body text-body-sm text-on-surface-variant">{message}</Text>
      <View className="gap-sm pt-minimal">
        {onRetry ? <PrimaryButton label={retryLabel} onPress={onRetry} icon="refresh" /> : null}
        {secondaryLabel && onSecondary ? (
          <SecondaryButton label={secondaryLabel} onPress={onSecondary} />
        ) : null}
      </View>
    </View>
  );
}
