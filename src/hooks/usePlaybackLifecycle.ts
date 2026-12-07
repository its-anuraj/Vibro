import { useCallback, useId, useMemo } from 'react';
import { useFocusEffect } from 'expo-router';
import { refreshHardwareCapabilities, stopPlayback } from '@/features/haptics/playback/coordinator';
import { stopAllVoiceAndAudio } from '@/services/voice/speechService';

/**
 * Ensures focused screens probe hardware capabilities on entry and cleanly stop ONLY playback
 * that belongs to that screen when blurred or unmounted.
 * Global app-background cancellation is handled once in the root layout so nested screens
 * never register conflicting AppState listeners.
 */
export function usePlaybackLifecycle(
  explicitOwnerId?: string,
  extraVoiceOwners: string[] = []
): string {
  const autoId = useId();
  const ownerId = useMemo(
    () => explicitOwnerId ?? `screen_${autoId}`,
    [autoId, explicitOwnerId]
  );
  const extraOwnersKey = extraVoiceOwners.join('|');

  useFocusEffect(
    useCallback(() => {
      refreshHardwareCapabilities();
      return () => {
        stopPlayback('idle', { ownerId });
        void stopAllVoiceAndAudio(ownerId);
        if (extraOwnersKey) {
          for (const extraOwner of extraOwnersKey.split('|')) {
            if (extraOwner) {
              void stopAllVoiceAndAudio(extraOwner);
            }
          }
        }
      };
    }, [ownerId, extraOwnersKey])
  );

  return ownerId;
}
