import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { AppHeader } from '@/components/ui/AppHeader';
import { IconButton, PrimaryButton, SectionHeader } from '@/components/ui/Buttons';
import { Toast } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { EXAMPLE_MESSAGES, findOfficialPatternById, OFFICIAL_PATTERNS } from '@/constants/patterns';
import { announceAccessibilityMessage } from '@/features/accessibility/accessibilityService';
import {
  ListeningIndicator,
  MicrophoneButton,
  SpeakerButton,
} from '@/features/accessibility/components/AudioAccessibilityControls';
import { useAppAuth } from '@/features/auth/AuthContext';
import { playHapticSegments, stopPlayback } from '@/features/haptics/playback/coordinator';
import { understandUserMessage } from '@/features/translator/engine/messageUnderstanding';
import {
  useCustomPatterns,
  useFavoritePatternIds,
  useNotificationEvents,
} from '@/hooks/useDataQueries';
import { useDynamicGreeting } from '@/hooks/useDynamicGreeting';
import { usePlaybackLifecycle } from '@/hooks/usePlaybackLifecycle';
import { MessageInputSchema } from '@/schemas/semantic';
import {
  stopAllVoiceAndAudio,
  stopManagedVoiceRecognition,
} from '@/services/voice/speechService';
import { useNotificationStore } from '@/store/notificationStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { useSpeechStore } from '@/store/speechStore';
import { useTranslatorStore } from '@/store/translatorStore';
import { Colors } from '@/theme/tokens';

const HOME_VOICE_OWNER_ID = 'screen_home_voice';

export default function HomeScreen() {
  const playbackOwnerId = usePlaybackLifecycle('screen_home');
  const router = useRouter();
  const greeting = useDynamicGreeting();
  const { isSignedIn, getToken } = useAppAuth();
  const startDraftFromHome = useTranslatorStore((s) => s.startDraftFromHome);
  const setTranslating = useTranslatorStore((s) => s.setTranslating);
  const setUnderstandingResult = useTranslatorStore((s) => s.setUnderstandingResult);
  const compileRichPattern = useTranslatorStore((s) => s.compileRichPattern);
  const setTranslationError = useTranslatorStore((s) => s.setTranslationError);

  const [draft, setDraft] = useState('');
  const [sampleIdx, setSampleIdx] = useState(0);
  const [voiceStatusNote, setVoiceStatusNote] = useState<string | null>(null);
  const [isVoiceTranslating, setIsVoiceTranslating] = useState(false);
  const [voiceRetryNonce, setVoiceRetryNonce] = useState(0);

  const mountedRef = useRef(true);
  const draftBeforeVoiceRef = useRef('');
  const translatingVoiceRef = useRef(false);

  const playbackStatus = usePlaybackStore((s) => s.status);
  const activePatternId = usePlaybackStore((s) => s.activePatternId);
  const capabilities = usePlaybackStore((s) => s.capabilities);
  const notificationStatus = useNotificationStore((s) => s.status);

  const { data: customPatterns = [] } = useCustomPatterns();
  const { data: favoriteIds = [] } = useFavoritePatternIds();
  const { data: notificationEvents = [] } = useNotificationEvents(5);

  const favoritePatterns = useMemo(() => {
    const all = [...OFFICIAL_PATTERNS, ...customPatterns];
    return all.filter((p) => favoriteIds.includes(p.id)).slice(0, 4);
  }, [customPatterns, favoriteIds]);

  const handleInsertSample = () => {
    const sample = EXAMPLE_MESSAGES[sampleIdx % EXAMPLE_MESSAGES.length];
    setDraft(sample);
    setSampleIdx((i) => i + 1);
  };

  const handleTranslateNavigate = () => {
    startDraftFromHome(draft.trim() || EXAMPLE_MESSAGES[0]);
    router.push('/translator');
  };

  const handlePlayFavoriteOrPattern = async (id: string) => {
    if (playbackStatus === 'playing' && activePatternId === id) {
      stopPlayback('stopped', { ownerId: playbackOwnerId });
      return;
    }
    const found =
      findOfficialPatternById(id) ?? customPatterns.find((c) => c.id === id);
    if (!found) return;
    await playHapticSegments(found.id, found.segments, {
      ownerId: playbackOwnerId,
      source: 'user',
    });
  };

  const notifSummary = !notificationStatus.supported
    ? 'Configure alert rules and notification history.'
    : !notificationStatus.permissionGranted
      ? 'Android Notification Access needed to feel allowed alerts privately.'
      : `${notificationStatus.monitoredPackages.length} monitored apps, ${notificationEvents.length} recent events.`;

  const homeSummaryText = `${greeting}. Convert Message to Touch is ready. Quick actions: Explore Patterns, Start Learning, Create Pattern. Notification Alerts: ${notifSummary}`;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void stopAllVoiceAndAudio(HOME_VOICE_OWNER_ID);
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      return () => {
        void stopAllVoiceAndAudio(HOME_VOICE_OWNER_ID);
      };
    }, [])
  );

  const handleVoiceStart = () => {
    draftBeforeVoiceRef.current = draft;
    setVoiceStatusNote(null);
  };

  const handleVoiceCancel = () => {
    translatingVoiceRef.current = false;
    setIsVoiceTranslating(false);
    setDraft(draftBeforeVoiceRef.current);
    setVoiceStatusNote(null);
  };

  const handleHomeVoiceFinalTranscript = async (finalText: string) => {
    const cleanText = finalText.trim();
    if (!cleanText || translatingVoiceRef.current) return;

    const parsed = MessageInputSchema.safeParse({ message: cleanText });
    if (!parsed.success) {
      setDraft(cleanText);
      setVoiceStatusNote(
        parsed.error.issues[0]?.message ?? 'Please enter a valid message to translate.'
      );
      return;
    }

    setDraft(cleanText);
    setVoiceStatusNote(null);
    startDraftFromHome(cleanText);

    translatingVoiceRef.current = true;
    setIsVoiceTranslating(true);
    setTranslating(true);

    try {
      const token = isSignedIn ? await getToken() : null;
      const result = await understandUserMessage(parsed.data.message, {
        authToken: token,
      });
      if (!mountedRef.current) return;

      setUnderstandingResult(result);
      const outcome = compileRichPattern(capabilities);
      useSpeechStore.getState().resetMicState();

      if (!result.requiresConfirmation && outcome.playable && outcome.pattern) {
        announceAccessibilityMessage(`Translated to ${outcome.pattern.name}.`);
        router.push('/translator/result');
      } else {
        announceAccessibilityMessage(`Detected ${result.eventLabel}. Review message details.`);
        router.push('/translator');
      }
    } catch {
      if (!mountedRef.current) return;
      const fallbackErr =
        "We couldn't translate that voice message right now. Review your draft or tap Translate Message.";
      setTranslationError(fallbackErr);
      setVoiceStatusNote(fallbackErr);
      useSpeechStore.getState().resetMicState();
    } finally {
      translatingVoiceRef.current = false;
      if (mountedRef.current) {
        setIsVoiceTranslating(false);
      }
    }
  };

  return (
    <ScreenContainer bottomInsetPad={96}>
      <AppHeader
        showBrand
        title={greeting}
        subtitle="Feel the information around you."
        rightSlot={
          <IconButton
            icon="person"
            accessibilityLabel="Profile and Settings"
            onPress={() => router.push('/profile')}
          />
        }
      />

      <View className="px-section gap-standard">
        {/* Main Feature Card: Convert Message to Touch */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <View className="gap-minimal">
            <View className="flex-row items-center justify-between gap-sm">
              <Text className="font-headline text-headline-md text-on-surface flex-1">
                Convert Message to Touch
              </Text>
              <View className="flex-row items-center gap-minimal shrink-0">
                <SpeakerButton
                  speechId="home_summary"
                  ownerId={playbackOwnerId}
                  text={homeSummaryText}
                  iconOnly
                  compact
                  accessibilityLabel="Listen to Home summary"
                />
                <MicrophoneButton
                  ownerId={HOME_VOICE_OWNER_ID}
                  compact
                  label="Voice"
                  activeLabel="Listening"
                  activeTone="mint"
                  preStartAnnouncement="Speak now."
                  continuous
                  manualFinalizeOnStop
                  retryNonce={voiceRetryNonce}
                  disabled={isVoiceTranslating}
                  onBeforeStart={handleVoiceStart}
                  onCancel={handleVoiceCancel}
                  accessibilityLabel="Voice dictation or navigation command"
                  onInterimTranscript={(interim) => {
                    setVoiceStatusNote(null);
                    setDraft(interim);
                  }}
                  onFinalTranscript={(text) => {
                    void handleHomeVoiceFinalTranscript(text);
                  }}
                />
              </View>
            </View>
            <Text className="font-body text-body-sm text-on-surface-variant">
              Turn meaningful messages into simple tactile patterns.
            </Text>
          </View>

          <ListeningIndicator
            ownerId={HOME_VOICE_OWNER_ID}
            variant="minimal"
            idlePrompt="Speak naturally now."
            primaryActionLabel="Stop & Translate"
            processingLabel="Translating..."
            isBusy={isVoiceTranslating}
            onCancel={handleVoiceCancel}
            onPrimaryAction={() => stopManagedVoiceRecognition(HOME_VOICE_OWNER_ID)}
            onRetry={() => setVoiceRetryNonce((n) => n + 1)}
          />
          {voiceStatusNote ? <Toast message={voiceStatusNote} tone="info" /> : null}

          <View className="relative">
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Enter a message you want to feel..."
              placeholderTextColor={Colors.mutedText}
              multiline
              numberOfLines={3}
              maxLength={500}
              textAlignVertical="top"
              accessibilityLabel="Message to translate into a haptic pattern"
              className="w-full min-h-[74px] px-standard py-compact pr-14 rounded-input bg-surface border border-border font-body text-body-md text-on-surface"
            />
            <View className="absolute right-2 bottom-2">
              <IconButton
                icon={draft.length > 0 ? 'close' : 'auto-fix-high'}
                accessibilityLabel={draft.length > 0 ? 'Clear draft' : 'Insert sample message'}
                onPress={() => {
                  if (draft.length > 0) setDraft('');
                  else handleInsertSample();
                }}
              />
            </View>
          </View>

          <PrimaryButton
            label="Translate Message"
            icon="vibration"
            onPress={handleTranslateNavigate}
          />
        </View>

        {/* Quick Actions */}
        <View className="gap-compact">
          <SectionHeader title="Quick Actions" />
          <View className="flex-row gap-compact">
            <Pressable
              onPress={() => router.push('/patterns')}
              accessibilityRole="button"
              accessibilityLabel="Explore Patterns"
              className="flex-1 bg-pure-white border border-border rounded-md p-compact justify-between gap-sm min-h-[84px] active:bg-pale-mint"
            >
              <View className="w-9 h-9 rounded-sm bg-soft-mint items-center justify-center">
                <MaterialIcons name="grid-view" size={20} color={Colors.primary} />
              </View>
              <Text className="font-label text-label-md text-on-surface">Explore Patterns</Text>
            </Pressable>

            <Pressable
              onPress={() => router.push('/(tabs)/learn')}
              accessibilityRole="button"
              accessibilityLabel="Start Learning"
              className="flex-1 bg-pure-white border border-border rounded-md p-compact justify-between gap-sm min-h-[84px] active:bg-pale-mint"
            >
              <View className="w-9 h-9 rounded-sm bg-soft-sky items-center justify-center">
                <MaterialIcons name="school" size={20} color={Colors.onSoftSky} />
              </View>
              <Text className="font-label text-label-md text-on-surface">Start Learning</Text>
            </Pressable>

            <Pressable
              onPress={() => router.push('/patterns/custom')}
              accessibilityRole="button"
              accessibilityLabel="Create Pattern"
              className="flex-1 bg-pure-white border border-border rounded-md p-compact justify-between gap-sm min-h-[84px] active:bg-pale-mint"
            >
              <View className="w-9 h-9 rounded-sm bg-pale-mint items-center justify-center">
                <MaterialIcons name="tune" size={20} color={Colors.primary} />
              </View>
              <Text className="font-label text-label-md text-on-surface">Create Pattern</Text>
            </Pressable>
          </View>
        </View>

        {/* Live Android Notification Alerts */}
        <Pressable
          onPress={() => router.push('/(tabs)/notifications' as never)}
          accessibilityRole="button"
          accessibilityLabel="Open Android notification tactile alerts and monitored apps"
          className="bg-pure-white border border-border rounded-md p-standard gap-sm active:bg-pale-mint"
        >
          <View className="flex-row items-center justify-between gap-compact">
            <View className="w-10 h-10 rounded-sm bg-soft-mint items-center justify-center shrink-0">
              <MaterialIcons
                name={
                  notificationStatus.supported && notificationStatus.permissionGranted
                    ? 'notifications-active'
                    : 'notifications'
                }
                size={20}
                color={Colors.primary}
              />
            </View>
            <Text className="font-headline text-headline-sm text-on-surface flex-1" numberOfLines={1}>
              Notification Alerts
            </Text>
            <View
              className={`px-compact py-minimal rounded-full shrink-0 ${
                notificationStatus.supported && notificationStatus.permissionGranted
                  ? 'bg-soft-mint'
                  : 'bg-soft-sky'
              }`}
            >
              <Text
                numberOfLines={1}
                className={`font-label text-label-sm ${
                  notificationStatus.supported && notificationStatus.permissionGranted
                    ? 'text-on-soft-mint'
                    : 'text-on-soft-sky'
                }`}
              >
                {!notificationStatus.supported
                  ? 'Setup Info'
                  : !notificationStatus.permissionGranted
                    ? 'Needs Access'
                    : notificationStatus.serviceConnected
                      ? 'Active'
                      : 'Rebind'}
              </Text>
            </View>
          </View>
          <Text className="font-body text-body-sm text-on-surface-variant">
            {!notificationStatus.supported
              ? 'Configure on-device alert rules and view notification history.'
              : !notificationStatus.permissionGranted
                ? 'Grant Android Notification Access to feel allowed alerts privately.'
                : `${notificationStatus.monitoredPackages.length} monitored apps · ${notificationEvents.length} recent events`}
          </Text>
        </Pressable>

        {/* Favourite Patterns (P1.3) */}
        {favoritePatterns.length > 0 ? (
          <View className="gap-compact">
            <SectionHeader
              title="Favourites"
              actionLabel="Library"
              onAction={() => router.push('/patterns')}
            />
            <View className="gap-sm">
              {favoritePatterns.map((p) => {
                const playing = playbackStatus === 'playing' && activePatternId === p.id;
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => handlePlayFavoriteOrPattern(p.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Play favourite pattern ${p.name}`}
                    className="bg-pure-white border border-border rounded-md px-standard py-compact flex-row items-center justify-between gap-compact active:bg-pale-mint"
                  >
                    <View className="flex-row items-center gap-compact flex-1">
                      <View className="w-10 h-10 rounded-sm bg-soft-mint items-center justify-center">
                        <MaterialIcons name="bookmark" size={20} color={Colors.primary} />
                      </View>
                      <View className="flex-1">
                        <Text className="font-label-bold text-label-lg text-on-surface">
                          {p.name}
                        </Text>
                        <Text className="font-body text-body-sm text-on-surface-variant" numberOfLines={1}>
                          {p.category} · {p.pulseSequenceText}
                        </Text>
                      </View>
                    </View>
                    <MaterialIcons
                      name={playing ? 'stop-circle' : 'play-circle-outline'}
                      size={26}
                      color={playing ? Colors.primary : Colors.onSurfaceVariant}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <Text className="font-body text-body-sm text-on-surface-variant text-center pt-minimal">
          Communication beyond screens and sound.
        </Text>
      </View>
    </ScreenContainer>
  );
}
