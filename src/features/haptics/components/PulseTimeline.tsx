import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { classifyPulseLabel } from '@/features/haptics/codebook/v1';
import { HapticSegment } from '@/types/haptics';

interface PulseTimelineProps {
  segments: HapticSegment[];
  activeSegmentIndex?: number | null;
  selectedIndex?: number | null;
  onSelectSegment?: (index: number) => void;
  compact?: boolean;
  accentTone?: 'sage' | 'warning' | 'error' | 'info';
}

export function PulseTimeline({
  segments,
  activeSegmentIndex = null,
  selectedIndex = null,
  onSelectSegment,
  compact = false,
  accentTone = 'sage',
}: PulseTimelineProps) {
  if (segments.length === 0) {
    return (
      <View className="bg-surface border border-border rounded-input p-standard items-center">
        <Text className="font-body text-body-sm text-on-surface-variant">
          No pulse segments configured.
        </Text>
      </View>
    );
  }

  const pulseColorClass = (seg: HapticSegment, isActive: boolean) => {
    if (isActive) return 'bg-on-primary-container';
    if (accentTone === 'warning') return 'bg-warning';
    if (accentTone === 'error') return 'bg-error';
    if (accentTone === 'info') return 'bg-info';
    return seg.durationMs >= 260 ? 'bg-primary' : 'bg-sage-green';
  };

  if (compact) {
    return (
      <View
        className="flex-row items-end gap-minimal h-4"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {segments.slice(0, 14).map((seg, idx) => {
          if (seg.type === 'pause') {
            const width = seg.durationMs >= 180 ? 10 : 6;
            return (
              <View
                key={`mini-${idx}`}
                className="h-1 rounded-sm bg-soft-mint"
                style={{ width }}
              />
            );
          }
          const width = Math.max(8, Math.min(28, Math.round(seg.durationMs / 16)));
          const height = Math.max(8, Math.min(16, Math.round(8 + (seg.durationMs / 400) * 8)));
          return (
            <View
              key={`mini-${idx}`}
              className={`rounded-sm ${pulseColorClass(seg, false)}`}
              style={{ width, height }}
            />
          );
        })}
      </View>
    );
  }

  return (
    <View className="bg-surface border border-border rounded-input p-compact">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          alignItems: 'flex-end',
          gap: 6,
          minWidth: '100%',
          paddingHorizontal: 4,
          paddingVertical: 4,
        }}
      >
        {segments.map((seg, idx) => {
          const isActive = activeSegmentIndex === idx;
          const isSelected = selectedIndex === idx;
          const isPause = seg.type === 'pause';
          const barWidth = isPause
            ? Math.max(24, Math.min(40, Math.round(seg.durationMs / 6)))
            : Math.max(32, Math.min(68, Math.round(seg.durationMs / 6)));
          const barHeight = isPause
            ? 10
            : Math.max(24, Math.min(56, Math.round(22 + (seg.durationMs / 450) * 34)));
          const label = isPause ? 'Pause' : seg.label ?? classifyPulseLabel(seg.durationMs);

          const Wrapper = onSelectSegment ? Pressable : View;

          return (
            <Wrapper
              key={`seg-${idx}`}
              onPress={onSelectSegment ? () => onSelectSegment(idx) : undefined}
              accessibilityRole={onSelectSegment ? 'button' : undefined}
              accessibilityLabel={`${label} ${seg.durationMs} milliseconds`}
              className={`items-center justify-end gap-minimal p-minimal rounded-sm ${
                isSelected ? 'bg-soft-mint border border-primary' : ''
              }`}
              style={{ minWidth: barWidth }}
            >
              <View
                className={`rounded-sm ${
                  isPause ? 'bg-soft-mint' : pulseColorClass(seg, isActive)
                }`}
                style={{
                  width: barWidth - 8,
                  height: barHeight,
                  opacity: activeSegmentIndex !== null && !isActive && !isPause ? 0.45 : 1,
                }}
              />
              <Text className="font-label text-label-xs text-on-surface-variant">{label}</Text>
              <Text
                className="font-label text-label-xs text-muted-text"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {seg.durationMs}ms
              </Text>
            </Wrapper>
          );
        })}
      </ScrollView>
    </View>
  );
}
