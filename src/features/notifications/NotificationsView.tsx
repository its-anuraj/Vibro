import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { AppHeader } from '@/components/ui/AppHeader';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import {
  ListeningIndicator,
  MicrophoneButton,
} from '@/features/accessibility/components/AudioAccessibilityControls';
import { stopPlayback } from '@/features/haptics/playback/coordinator';
import { STANDARD_SIGNALS } from '@/features/haptics/codebook/signals';
import { replayNotificationEvent } from '@/features/notifications/processor';
import { executeNotificationVoiceCommand } from '@/features/notifications/voiceCommands';
import { useNotificationEvents } from '@/hooks/useDataQueries';
import { usePlaybackLifecycle } from '@/hooks/usePlaybackLifecycle';
import { NotificationCategory, NotificationEventRecord } from '@/schemas/notification';
import {
  stopAllVoiceAndAudio,
  stopManagedVoiceRecognition,
} from '@/services/voice/speechService';
import { usePlaybackStore } from '@/store/playbackStore';
import { useSpeechStore } from '@/store/speechStore';
import { Colors } from '@/theme/tokens';
import { formatRelativeTimestamp } from '@/utils/date';

const NOTIF_VOICE_OWNER_ID = 'screen_notifications_voice';

const CATEGORY_ICON_MAP: Record<
  NotificationCategory,
  React.ComponentProps<typeof MaterialIcons>['name']
> = {
  emergency: 'warning',
  incoming_call: 'call',
  missed_call: 'phone-missed',
  otp: 'pin',
  payment: 'account-balance-wallet',
  delivery: 'local-shipping',
  important_message: 'mark-chat-unread',
  message: 'chat',
  reminder: 'event',
  social: 'favorite-border',
  app_update: 'system-update',
  app_alert: 'error-outline',
  navigation: 'navigation',
  general: 'notifications',
};

const HAPTIC_LABEL_MAP: Record<NotificationCategory, string> = {
  emergency: 'Emergency alert',
  incoming_call: 'Incoming call',
  missed_call: 'Missed call',
  otp: 'Verification code',
  payment: 'Payment alert',
  delivery: 'Delivery update',
  important_message: 'Urgent message',
  message: 'Message',
  reminder: 'Reminder',
  social: 'Social activity',
  app_update: 'App update',
  app_alert: 'Device alert',
  navigation: 'Navigation',
  general: 'Tactile alert',
};

function getHapticStatusBadge(item: NotificationEventRecord): {
  converted: boolean;
  label: string;
} {
  if (item.deliveryStatus === 'muted_quiet_hours') {
    return { converted: false, label: 'Quiet Hours · Muted' };
  }
  if (item.deliveryStatus === 'muted_settings') {
    return { converted: false, label: 'Vibration off' };
  }
  if (item.deliveryStatus === 'fallback_uncertain' || !item.signalId) {
    return { converted: false, label: 'No tactile pattern' };
  }
  if (item.deliveryStatus === 'dismissed') {
    return { converted: true, label: `${HAPTIC_LABEL_MAP[item.category]} · Dismissed` };
  }
  if (item.deliveryStatus === 'handled_in_background') {
    return { converted: true, label: `${HAPTIC_LABEL_MAP[item.category]} · Haptic felt` };
  }
  if (item.deliveryStatus === 'queued') {
    return { converted: true, label: `${HAPTIC_LABEL_MAP[item.category]} · Queued` };
  }
  return { converted: true, label: `${HAPTIC_LABEL_MAP[item.category]} · Tactile converted` };
}

export function NotificationsView({ showBack = true }: { showBack?: boolean }) {
  const playbackOwnerId = usePlaybackLifecycle('screen_notifications', [NOTIF_VOICE_OWNER_ID]);
  const { data: events = [] } = useNotificationEvents(60);

  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const [isVoiceBusy, setIsVoiceBusy] = useState(false);
  const [voiceRetryNonce, setVoiceRetryNonce] = useState(0);
  const [activeReplayId, setActiveReplayId] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const playbackStatus = usePlaybackStore((s) => s.status);
  const activePatternId = usePlaybackStore((s) => s.activePatternId);

  const isActivelyPlaying = playbackStatus === 'playing' || playbackStatus === 'validating';
  const effectiveActiveReplayId = isActivelyPlaying ? activeReplayId : null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void stopAllVoiceAndAudio(NOTIF_VOICE_OWNER_ID);
    };
  }, []);

  const sortedEvents = useMemo(
    () =>
      [...events]
        .filter((ev) => ev.deliveryStatus !== 'suppressed_noise')
        .sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()),
    [events]
  );

  const handleToggleItemReplay = async (item: NotificationEventRecord) => {
    if (!item.signalId) return;

    const patternId = STANDARD_SIGNALS[item.signalId]?.patternId;
    if (
      isActivelyPlaying &&
      (effectiveActiveReplayId === item.id || (patternId && activePatternId === patternId))
    ) {
      stopPlayback('stopped', { ownerId: playbackOwnerId });
      setActiveReplayId(null);
      return;
    }

    setActiveReplayId(item.id);
    const started = await replayNotificationEvent(item, { ownerId: playbackOwnerId });
    if (!started && mountedRef.current) {
      setActiveReplayId(null);
    }
  };

  const handleVoiceCommandTranscript = async (transcript: string) => {
    const clean = transcript.trim();
    if (!clean) return;

    setIsVoiceBusy(true);
    try {
      const outcome = await executeNotificationVoiceCommand(clean, sortedEvents);
      if (!mountedRef.current) return;
      setVoiceFeedback(outcome.message);
      useSpeechStore.getState().resetMicState();
    } finally {
      if (mountedRef.current) {
        setIsVoiceBusy(false);
      }
    }
  };

  return (
    <ScreenContainer bottomInsetPad={showBack ? 40 : 96}>
      <AppHeader
        title="Notifications"
        subtitle="Recent tactile alerts"
        showBack={showBack}
        singleLineTitle
      />

      <View className="px-section gap-standard">
        {/* Element 1: Accessible Voice Control */}
        <View className="bg-pure-white border border-border rounded-md p-compact gap-sm">
          <View className="flex-row items-center justify-between gap-compact">
            <View className="flex-1">
              <Text className="font-label-bold text-label-md text-on-surface" numberOfLines={1}>
                Voice Control
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant" numberOfLines={1}>
                {voiceFeedback ?? 'Ask to play or repeat recent alerts'}
              </Text>
            </View>
            <MicrophoneButton
              ownerId={NOTIF_VOICE_OWNER_ID}
              compact
              label="Voice"
              activeLabel="Listening"
              activeTone="mint"
              preStartAnnouncement="Speak now."
              continuous
              manualFinalizeOnStop
              retryNonce={voiceRetryNonce}
              disabled={isVoiceBusy}
              onBeforeStart={() => setVoiceFeedback(null)}
              onCancel={() => {
                setIsVoiceBusy(false);
                setVoiceFeedback(null);
              }}
              accessibilityLabel="Voice command for notifications"
              onFinalTranscript={(text) => {
                void handleVoiceCommandTranscript(text);
              }}
            />
          </View>

          <ListeningIndicator
            ownerId={NOTIF_VOICE_OWNER_ID}
            variant="minimal"
            idlePrompt="Speak naturally now."
            primaryActionLabel="Stop & Run"
            processingLabel="Running command..."
            isBusy={isVoiceBusy}
            onCancel={() => {
              setIsVoiceBusy(false);
              setVoiceFeedback(null);
            }}
            onPrimaryAction={() => stopManagedVoiceRecognition(NOTIF_VOICE_OWNER_ID)}
            onRetry={() => setVoiceRetryNonce((n) => n + 1)}
          />
        </View>

        {/* Element 2: Chronological Notifications List */}
        {sortedEvents.length === 0 ? (
          <View className="bg-pure-white border border-border rounded-md p-standard items-center gap-sm py-8">
            <View className="w-12 h-12 rounded-full bg-surface items-center justify-center border border-border">
              <MaterialIcons name="notifications-none" size={24} color={Colors.onSurfaceVariant} />
            </View>
            <Text className="font-label-bold text-label-lg text-on-surface">
              No notifications yet
            </Text>
            <Text className="font-body text-body-sm text-on-surface-variant text-center">
              Incoming alerts will appear here when converted to touch.
            </Text>
          </View>
        ) : (
          <View className="gap-sm">
            {sortedEvents.map((item) => {
              const statusBadge = getHapticStatusBadge(item);
              const isPlayingThis = isActivelyPlaying && effectiveActiveReplayId === item.id;
              const canPlay = Boolean(item.signalId);

              return (
                <Pressable
                  key={item.id}
                  onPress={() => void handleToggleItemReplay(item)}
                  disabled={!canPlay}
                  accessibilityRole={canPlay ? 'button' : 'text'}
                  accessibilityLabel={`${item.appName}, ${item.title}. ${statusBadge.label}. ${
                    canPlay ? 'Tap to feel haptic pattern.' : ''
                  }`}
                  className={`bg-pure-white border rounded-md p-compact gap-xs ${
                    isPlayingThis
                      ? 'border-primary bg-pale-mint'
                      : 'border-border active:bg-pale-mint'
                  }`}
                >
                  <View className="flex-row items-center justify-between gap-sm">
                    <View className="flex-row items-center gap-xs flex-1">
                      <View className="w-7 h-7 rounded-sm bg-soft-mint items-center justify-center shrink-0">
                        <MaterialIcons
                          name={CATEGORY_ICON_MAP[item.category] ?? 'notifications'}
                          size={15}
                          color={Colors.primary}
                        />
                      </View>
                      <Text
                        className="font-label-bold text-label-sm text-on-surface flex-1"
                        numberOfLines={1}
                      >
                        {item.appName}
                      </Text>
                    </View>
                    <Text className="font-body text-body-sm text-on-surface-variant shrink-0">
                      {formatRelativeTimestamp(item.receivedAt)}
                    </Text>
                  </View>

                  <View className="gap-minimal pl-9">
                    <Text className="font-label-bold text-label-md text-on-surface" numberOfLines={1}>
                      {item.title}
                    </Text>
                    {item.bodyPreview ? (
                      <Text
                        className="font-body text-body-sm text-on-surface-variant"
                        numberOfLines={2}
                      >
                        {item.bodyPreview}
                      </Text>
                    ) : null}

                    <View className="flex-row items-center justify-between pt-minimal">
                      <View
                        className={`flex-row items-center gap-minimal px-sm py-0.5 rounded-full ${
                          statusBadge.converted ? 'bg-soft-mint' : 'bg-surface'
                        }`}
                      >
                        <View
                          className={`w-2 h-2 rounded-full ${
                            statusBadge.converted ? 'bg-primary' : 'bg-on-surface-variant'
                          }`}
                        />
                        <Text
                          numberOfLines={1}
                          className={`font-label text-label-sm ${
                            statusBadge.converted ? 'text-on-soft-mint' : 'text-on-surface-variant'
                          }`}
                        >
                          {isPlayingThis ? 'Playing pattern...' : statusBadge.label}
                        </Text>
                      </View>

                      {canPlay ? (
                        <MaterialIcons
                          name={isPlayingThis ? 'stop-circle' : 'vibration'}
                          size={18}
                          color={isPlayingThis ? Colors.primary : Colors.onSurfaceVariant}
                        />
                      ) : null}
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    </ScreenContainer>
  );
}
