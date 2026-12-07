import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { formatDurationCompact } from '@/features/haptics/engine/validator';
import { PulseTimeline } from '@/features/haptics/components/PulseTimeline';
import { Colors } from '@/theme/tokens';
import { LibraryPattern } from '@/types/haptics';

interface PatternCardProps {
  pattern: LibraryPattern;
  isFavorite: boolean;
  isPlaying: boolean;
  onPress: () => void;
  onPlayToggle: () => void;
  onToggleFavorite: () => void;
}

export function PatternCard({
  pattern,
  isFavorite,
  isPlaying,
  onPress,
  onPlayToggle,
  onToggleFavorite,
}: PatternCardProps) {
  const pillStyle =
    pattern.category === 'Alerts' || pattern.category === 'Safety' || pattern.category === 'Notifications'
      ? 'bg-soft-sky text-on-soft-sky'
      : 'bg-soft-mint text-on-soft-mint';

  const accentTone =
    pattern.category === 'Alerts'
      ? 'warning'
      : pattern.category === 'Safety'
        ? 'error'
        : pattern.category === 'Notifications'
          ? 'info'
          : 'sage';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${pattern.name}, ${pattern.category}, ${pattern.meaning}`}
      className="bg-pure-white border border-border rounded-md p-standard flex-row items-center justify-between gap-compact active:bg-pale-mint"
    >
      <View className="flex-1 gap-minimal">
        <View className="flex-row items-center flex-wrap gap-minimal">
          <Text className="font-headline text-headline-sm text-on-surface">{pattern.name}</Text>
          <View className={`px-sm py-[2px] rounded-full ${pillStyle.split(' ')[0]}`}>
            <Text className={`font-label text-label-sm ${pillStyle.split(' ')[1]}`}>
              {pattern.category}
            </Text>
          </View>
          {pattern.isCustom ? (
            <View className="px-sm py-[2px] rounded-full bg-pale-mint border border-border">
              <Text className="font-label text-label-xs text-primary">Custom</Text>
            </View>
          ) : (
            <View className="px-sm py-[2px] rounded-full bg-surface border border-border">
              <Text className="font-label text-label-xs text-on-surface-variant">
                v{pattern.codebookVersion}
              </Text>
            </View>
          )}
        </View>

        <Text className="font-body text-body-sm text-on-surface-variant" numberOfLines={2}>
          {pattern.meaning}
        </Text>

        <View className="flex-row items-center gap-compact">
          <PulseTimeline segments={pattern.segments} compact accentTone={accentTone} />
          <Text
            className="font-label text-label-xs text-muted-text"
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {formatDurationCompact(pattern.totalDurationMs)}
          </Text>
        </View>
      </View>

      <View className="flex-row items-center gap-minimal">
        <Pressable
          onPress={onToggleFavorite}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={
            isFavorite ? `Remove ${pattern.name} from favourites` : `Add ${pattern.name} to favourites`
          }
          className="w-11 h-11 rounded-full bg-surface border border-border items-center justify-center active:bg-soft-mint"
        >
          <MaterialIcons
            name={isFavorite ? 'bookmark' : 'bookmark-border'}
            size={20}
            color={isFavorite ? Colors.primary : Colors.onSurfaceVariant}
          />
        </Pressable>

        <Pressable
          onPress={onPlayToggle}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? `Stop ${pattern.name}` : `Play ${pattern.name}`}
          className={`w-11 h-11 rounded-full border items-center justify-center ${
            isPlaying
              ? 'bg-primary border-primary'
              : 'bg-pale-mint border-border active:bg-soft-mint'
          }`}
        >
          <MaterialIcons
            name={isPlaying ? 'stop' : 'play-arrow'}
            size={22}
            color={isPlaying ? Colors.onPrimary : Colors.primary}
          />
        </Pressable>
      </View>
    </Pressable>
  );
}
