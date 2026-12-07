import React, { useEffect, useRef, useState } from 'react';
import { View, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { ErrorState, LoadingState } from '@/components/feedback/FeedbackStates';
import { AppHeader } from '@/components/ui/AppHeader';
import { PrimaryButton, SecondaryButton } from '@/components/ui/Buttons';
import { MessageInput } from '@/components/ui/InputField';
import { CategoryChip } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { EXAMPLE_MESSAGES } from '@/constants/patterns';
import { announceAccessibilityMessage } from '@/features/accessibility/accessibilityService';
import {
  ListeningIndicator,
  MicrophoneButton,
  SpeakerButton,
} from '@/features/accessibility/components/AudioAccessibilityControls';
import { useAppAuth } from '@/features/auth/AuthContext';
import { MessageDetailsCard } from '@/features/translator/components/MessageDetailsCard';
import { understandUserMessage } from '@/features/translator/engine/messageUnderstanding';
import { MessageInputSchema } from '@/schemas/semantic';
import { TranslatorServiceError } from '@/services/ai/translator';
import { speakAccessible, stopAllVoiceAndAudio } from '@/services/voice/speechService';
import { usePlaybackStore } from '@/store/playbackStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { useTranslatorStore } from '@/store/translatorStore';

export function TranslatorView({ showBack = false }: { showBack?: boolean }) {
  const router = useRouter();
  const { isSignedIn, getToken } = useAppAuth();
  const {
    messageInput,
    aiResult,
    understanding,
    mappedOutcome,
    isTranslating,
    errorMessage,
    setMessageInput,
    setTranslating,
    setUnderstandingResult,
    setTranslationError,
    changeUnderstandingEvent,
    updateConfigField,
    confirmUnderstanding,
    enableManualSelection,
    compileRichPattern,
    clearError,
  } = useTranslatorStore();

  const capabilities = usePlaybackStore((s) => s.capabilities);
  const autoSpeakImportant = usePreferencesStore((s) => s.autoSpeakImportant);
  const [validationError, setValidationError] = useState<string | null>(null);
  const requestSeqRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      void stopAllVoiceAndAudio('screen_create');
      void stopAllVoiceAndAudio('screen_create_input');
    };
  }, []);

  const handleUnderstandMessage = async () => {
    if (isTranslating) return;
    setValidationError(null);
    clearError();

    const parsed = MessageInputSchema.safeParse({ message: messageInput });
    if (!parsed.success) {
      const errMsg = parsed.error.issues[0]?.message ?? 'Please enter a valid message.';
      setValidationError(errMsg);
      announceAccessibilityMessage(errMsg);
      if (autoSpeakImportant) {
        void speakAccessible(errMsg, {
          id: 'create_validation_error',
          ownerId: 'screen_create',
          force: true,
        });
      }
      return;
    }

    const requestId = ++requestSeqRef.current;
    setTranslating(true);

    try {
      const token = isSignedIn ? await getToken() : null;
      const result = await understandUserMessage(parsed.data.message, {
        authToken: token,
      });
      if (requestId !== requestSeqRef.current) return;
      setUnderstandingResult(result);
      const summaryAnnouncement = `Detected ${result.eventLabel}. ${result.meaningSummary}`;
      announceAccessibilityMessage(summaryAnnouncement);
      if (autoSpeakImportant) {
        void speakAccessible(summaryAnnouncement, {
          id: 'create_understanding_result',
          ownerId: 'screen_create',
          force: true,
        });
      }
    } catch (err) {
      if (requestId !== requestSeqRef.current) return;
      const fallbackErr =
        err instanceof TranslatorServiceError
          ? err.message
          : "We couldn't understand that message right now. Try again or pick the meaning below.";
      setTranslationError(fallbackErr);
      announceAccessibilityMessage(fallbackErr);
      if (autoSpeakImportant) {
        void speakAccessible(fallbackErr, {
          id: 'create_understanding_error',
          ownerId: 'screen_create',
          force: true,
        });
      }
    }
  };

  const handleGeneratePattern = () => {
    const outcome = compileRichPattern(capabilities);
    if (outcome.playable && outcome.pattern) {
      router.push('/translator/result');
    }
  };

  const showDetailsCard = Boolean(understanding ?? aiResult);

  return (
    <ScreenContainer bottomInsetPad={104}>
      <AppHeader
        title="Create Haptic Message"
        subtitle="Turn your words into a feeling someone can experience."
        showBack={showBack}
        singleLineTitle
      />

      <View className="px-section gap-standard">
        <MessageInput
          value={messageInput}
          onChangeText={(txt) => {
            setValidationError(null);
            setMessageInput(txt);
          }}
          onClear={() => {
            setValidationError(null);
            setMessageInput('');
          }}
          placeholder="Type any instruction, alert, or status update..."
          error={validationError}
          headerAccessory={
            <View className="flex-row items-center gap-minimal">
              {(messageInput ?? '').trim().length > 0 ? (
                <SpeakerButton
                  speechId="create_typed_message"
                  ownerId="screen_create"
                  text={`Your message: ${messageInput}`}
                  iconOnly
                  compact
                  accessibilityLabel="Speak typed message"
                />
              ) : null}
              <MicrophoneButton
                ownerId="screen_create_input"
                label="Speak"
                compact
                onInterimTranscript={(interim) => {
                  setValidationError(null);
                  setMessageInput(interim);
                }}
                onFinalTranscript={(finalText) => {
                  setValidationError(null);
                  clearError();
                  setMessageInput(finalText);
                  announceAccessibilityMessage(
                    `Captured message: ${finalText}. Review or press Understand Message.`
                  );
                  if (autoSpeakImportant) {
                    void speakAccessible(
                      `Captured message: ${finalText}. Review or press Understand Message.`,
                      {
                        id: 'create_captured_speech',
                        ownerId: 'screen_create',
                        force: true,
                      }
                    );
                  }
                }}
              />
            </View>
          }
          footerAccessory={<ListeningIndicator ownerId="screen_create_input" />}
        />

        <View className="gap-sm">
          <Text className="font-label text-label-md text-on-surface-variant">Try an example</Text>
          <View className="flex-row flex-wrap gap-sm">
            {EXAMPLE_MESSAGES.map((example) => (
              <CategoryChip
                key={example}
                label={example}
                selected={messageInput.trim() === example}
                onPress={() => {
                  setValidationError(null);
                  setMessageInput(example);
                }}
              />
            ))}
          </View>
        </View>

        <View className="gap-sm">
          <PrimaryButton
            label={isTranslating ? 'Understanding...' : 'Understand Message'}
            icon="psychology"
            loading={isTranslating}
            onPress={handleUnderstandMessage}
          />
          {!showDetailsCard ? (
            <SecondaryButton
              label="Select Meaning Manually"
              icon="tune"
              tone="mint"
              onPress={() => {
                clearError();
                enableManualSelection();
              }}
            />
          ) : null}
        </View>

        {isTranslating ? <LoadingState message="Understanding message context..." /> : null}

        {errorMessage ? (
          <ErrorState
            title="Couldn't read that message"
            message={errorMessage}
            retryLabel="Try Again"
            onRetry={handleUnderstandMessage}
            secondaryLabel="Choose Meaning Manually"
            onSecondary={() => {
              clearError();
              enableManualSelection();
            }}
          />
        ) : null}

        {understanding ? (
          <MessageDetailsCard
            understanding={understanding}
            mappedOutcome={mappedOutcome}
            isTranslating={isTranslating}
            onSelectEvent={changeUnderstandingEvent}
            onUpdateField={updateConfigField}
            onConfirmUnderstanding={confirmUnderstanding}
            onGeneratePattern={handleGeneratePattern}
            onRecheckMeaning={handleUnderstandMessage}
          />
        ) : null}
      </View>
    </ScreenContainer>
  );
}
