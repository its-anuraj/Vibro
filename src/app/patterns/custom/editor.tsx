import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AppHeader } from '@/components/ui/AppHeader';
import { PrimaryButton, SecondaryButton } from '@/components/ui/Buttons';
import { InputField } from '@/components/ui/InputField';
import { CategoryChip, ConfirmationModal, Toast } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { PulseTimeline } from '@/features/haptics/components/PulseTimeline';
import {
  calculateTotalDurationMs,
  formatDurationCompact,
  validatePatternSegments,
} from '@/features/haptics/engine/validator';
import { playHapticSegments, stopPlayback } from '@/features/haptics/playback/coordinator';
import {
  useDeleteCustomPatternMutation,
  useSaveCustomPatternMutation,
} from '@/hooks/useDataQueries';
import { usePlaybackLifecycle } from '@/hooks/usePlaybackLifecycle';
import { CustomPatternFormSchema } from '@/schemas/pattern';
import { PulsePresetDuration, useEditorStore } from '@/store/editorStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { PATTERN_CATEGORIES } from '@/types/haptics';

export default function CustomPatternEditorScreen() {
  const playbackOwnerId = usePlaybackLifecycle('screen_custom_editor');
  const router = useRouter();
  const {
    editingId,
    name,
    description,
    category,
    segments,
    durationPreset,
    repeatCount,
    selectedIndex,
    setName,
    setDescription,
    setCategory,
    setDurationPreset,
    setRepeatCount,
    setSelectedIndex,
    addSegment,
    updateSegmentDuration,
    removeSegment,
  } = useEditorStore();

  const saveMutation = useSaveCustomPatternMutation();
  const deleteMutation = useDeleteCustomPatternMutation();
  const playbackStatus = usePlaybackStore((s) => s.status);
  const activePatternId = usePlaybackStore((s) => s.activePatternId);
  const activeSegmentIndex = usePlaybackStore((s) => s.activeSegmentIndex);

  const [formError, setFormError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
        navTimerRef.current = null;
      }
    };
  }, []);

  const pulseCount = segments.filter((s) => s.type === 'pulse').length;
  const pauseCount = segments.filter((s) => s.type === 'pause').length;
  const totalDurationMs = calculateTotalDurationMs(segments);

  const previewId = editingId ?? 'custom_editor_preview';
  const isPlaying = playbackStatus === 'playing' && activePatternId === previewId;

  const handleTestVibration = async () => {
    setFormError(null);
    if (isPlaying) {
      stopPlayback('stopped', { ownerId: playbackOwnerId });
      return;
    }
    if (pulseCount === 0) {
      setFormError('Add at least one pulse before testing vibration.');
      return;
    }
    try {
      validatePatternSegments(segments);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Pattern segments are invalid.');
      return;
    }
    const ok = await playHapticSegments(previewId, segments, {
      repeatCount,
      ownerId: playbackOwnerId,
      source: 'user',
    });
    if (ok) {
      setToastMsg('Preview vibration played.');
    } else {
      const msg = usePlaybackStore.getState().statusMessage;
      if (msg) setFormError(msg);
    }
  };

  const handleAddSegment = (kind: 'short' | 'long' | 'pause') => {
    setFormError(null);
    if (segments.length >= 24) {
      setFormError('Patterns can hold up to 24 segments.');
      return;
    }
    addSegment(kind);
  };

  const handleSave = async () => {
    if (saveMutation.isPending) return;
    setFormError(null);
    setToastMsg(null);
    const parsed = CustomPatternFormSchema.safeParse({
      name,
      description,
      category,
      segments,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Please check your custom pattern details.');
      return;
    }

    try {
      const saved = await saveMutation.mutateAsync({
        id: editingId ?? undefined,
        name: parsed.data.name,
        description: parsed.data.description,
        category: parsed.data.category,
        segments: parsed.data.segments,
      });

      setToastMsg(`${saved.name} saved to your custom patterns.`);
      navTimerRef.current = setTimeout(() => {
        router.replace(`/patterns/${saved.id}`);
      }, 350);
    } catch {
      setFormError("We couldn't save your pattern right now. Please try again.");
    }
  };

  const handleDelete = async () => {
    if (!editingId || deleteMutation.isPending) return;
    setConfirmDeleteOpen(false);
    setFormError(null);
    try {
      await deleteMutation.mutateAsync(editingId);
      router.replace('/patterns/custom');
    } catch {
      setFormError("We couldn't delete this pattern right now. Please try again.");
    }
  };

  const selectedSegment =
    selectedIndex !== null && selectedIndex < segments.length
      ? segments[selectedIndex]
      : null;

  return (
    <ScreenContainer bottomInsetPad={40}>
      <AppHeader
        title={editingId ? 'Edit Custom Pattern' : 'Create Custom Pattern'}
        showBack
      />

      <View className="px-section gap-section">
        {/* Pattern Identity Form */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <InputField
            label="Pattern Name"
            value={name}
            onChangeText={setName}
            placeholder="e.g., Gentle Doorbell"
            maxLength={60}
          />

          <InputField
            label="Meaning"
            value={description}
            onChangeText={setDescription}
            placeholder="What does this signal communicate?"
            maxLength={200}
          />

          <View className="gap-minimal">
            <Text className="font-label text-label-md text-on-surface">Category</Text>
            <View className="flex-row flex-wrap gap-sm">
              {PATTERN_CATEGORIES.map((cat) => (
                <CategoryChip
                  key={cat}
                  label={cat}
                  selected={category === cat}
                  onPress={() => setCategory(cat)}
                />
              ))}
            </View>
          </View>

          <Text className="font-body text-body-sm text-on-surface-variant">
            Custom patterns stay separate from built-in Vibro signals.
          </Text>
        </View>

        {/* Interactive Pulse Timeline Builder */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <View className="flex-row items-center justify-between gap-compact">
            <Text className="font-headline text-headline-sm text-on-surface">Pulse Timeline</Text>
            <Text
              className="font-label text-label-sm text-primary"
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {pulseCount} pulses · {pauseCount} pauses · {formatDurationCompact(totalDurationMs)}
            </Text>
          </View>

          <PulseTimeline
            segments={segments}
            activeSegmentIndex={isPlaying ? activeSegmentIndex : null}
            selectedIndex={selectedIndex}
            onSelectSegment={(idx) =>
              setSelectedIndex(selectedIndex === idx ? null : idx)
            }
          />

          {selectedSegment !== null && selectedIndex !== null ? (
            <View className="bg-pale-mint border border-border rounded-sm px-compact py-sm flex-row items-center justify-between gap-sm">
              <Text
                className="font-label text-label-sm text-on-surface flex-1"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
              >
                Selected: {selectedSegment.type === 'pulse' ? 'Pulse' : 'Pause'} (
                {selectedSegment.durationMs}ms)
              </Text>
              <Pressable
                onPress={() => updateSegmentDuration(selectedIndex, -30)}
                accessibilityRole="button"
                accessibilityLabel="Shorten segment by 30 milliseconds"
                className="min-h-11 px-sm rounded-sm bg-pure-white border border-border justify-center items-center shrink-0"
              >
                <Text className="font-label-bold text-label-sm text-primary" numberOfLines={1}>
                  -30ms
                </Text>
              </Pressable>
              <Pressable
                onPress={() => updateSegmentDuration(selectedIndex, 30)}
                accessibilityRole="button"
                accessibilityLabel="Lengthen segment by 30 milliseconds"
                className="min-h-11 px-sm rounded-sm bg-pure-white border border-border justify-center items-center shrink-0"
              >
                <Text className="font-label-bold text-label-sm text-primary" numberOfLines={1}>
                  +30ms
                </Text>
              </Pressable>
            </View>
          ) : null}

          <View className="flex-row gap-minimal">
            <Pressable
              onPress={() => handleAddSegment('short')}
              accessibilityRole="button"
              accessibilityLabel="Add short pulse"
              className="flex-1 min-h-11 px-minimal rounded-input bg-pale-mint border border-border items-center justify-center active:bg-soft-mint"
            >
              <Text
                className="font-label-bold text-label-sm text-on-soft-mint text-center"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                + Short
              </Text>
            </Pressable>
            <Pressable
              onPress={() => handleAddSegment('long')}
              accessibilityRole="button"
              accessibilityLabel="Add long pulse"
              className="flex-1 min-h-11 px-minimal rounded-input bg-pale-mint border border-border items-center justify-center active:bg-soft-mint"
            >
              <Text
                className="font-label-bold text-label-sm text-on-soft-mint text-center"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                + Long
              </Text>
            </Pressable>
            <Pressable
              onPress={() => handleAddSegment('pause')}
              accessibilityRole="button"
              accessibilityLabel="Add pause"
              className="flex-1 min-h-11 px-minimal rounded-input bg-pale-mint border border-border items-center justify-center active:bg-soft-mint"
            >
              <Text
                className="font-label-bold text-label-sm text-on-surface-variant text-center"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                + Pause
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setFormError(null);
                removeSegment();
              }}
              accessibilityRole="button"
              accessibilityLabel="Remove selected or last segment"
              className="flex-1 min-h-11 px-minimal rounded-input bg-pure-white border border-border items-center justify-center active:bg-soft-sky"
            >
              <Text
                className="font-label-bold text-label-sm text-on-surface-variant text-center"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                Remove
              </Text>
            </Pressable>
          </View>

          {/* Duration & Repeat Presets */}
          <View className="flex-row gap-compact pt-sm border-t border-border">
            <View className="flex-1 gap-minimal">
              <Text className="font-label text-label-sm text-on-surface-variant">
                New Segment Feel
              </Text>
              <View className="flex-row gap-minimal">
                {(['soft', 'medium', 'firm'] as PulsePresetDuration[]).map((p) => {
                  const active = durationPreset === p;
                  return (
                    <Pressable
                      key={p}
                      onPress={() => setDurationPreset(p)}
                      className={`flex-1 min-h-11 px-minimal rounded-sm border items-center justify-center ${
                        active
                          ? 'bg-soft-mint border-primary'
                          : 'bg-pure-white border-border'
                      }`}
                    >
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                        className={`font-label text-label-xs text-center ${
                          active ? 'text-on-soft-mint' : 'text-on-surface-variant'
                        }`}
                      >
                        {p.charAt(0).toUpperCase() + p.slice(1)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View className="flex-1 gap-minimal">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Preview Repeat
              </Text>
              <View className="flex-row gap-minimal">
                {([1, 2, 3] as const).map((cnt) => {
                  const active = repeatCount === cnt;
                  return (
                    <Pressable
                      key={cnt}
                      onPress={() => setRepeatCount(cnt)}
                      className={`flex-1 min-h-11 px-minimal rounded-sm border items-center justify-center ${
                        active
                          ? 'bg-soft-mint border-primary'
                          : 'bg-pure-white border-border'
                      }`}
                    >
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.85}
                        className={`font-label text-label-sm text-center ${
                          active ? 'text-on-soft-mint' : 'text-on-surface-variant'
                        }`}
                        style={{ fontVariant: ['tabular-nums'] }}
                      >
                        {cnt}x
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        </View>

        {formError ? <Toast message={formError} tone="error" /> : null}
        {toastMsg ? <Toast message={toastMsg} tone="success" /> : null}

        <View className="flex-row gap-compact">
          <View className="flex-1">
            <SecondaryButton
              label={isPlaying ? 'Stop' : 'Test Vibration'}
              icon={isPlaying ? 'stop' : 'vibration'}
              onPress={handleTestVibration}
            />
          </View>
          <View className="flex-1">
            <PrimaryButton
              label="Save Pattern"
              icon="check"
              loading={saveMutation.isPending}
              onPress={handleSave}
            />
          </View>
        </View>

        {editingId ? (
          <SecondaryButton
            label={deleteMutation.isPending ? 'Removing Pattern...' : 'Delete Custom Pattern'}
            icon="delete-outline"
            tone="danger"
            disabled={deleteMutation.isPending}
            onPress={() => setConfirmDeleteOpen(true)}
          />
        ) : null}
      </View>

      <ConfirmationModal
        visible={confirmDeleteOpen}
        title="Delete Custom Pattern?"
        message="Are you sure you want to remove this custom tactile pattern?"
        confirmLabel="Delete"
        destructive
        onConfirm={handleDelete}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </ScreenContainer>
  );
}
