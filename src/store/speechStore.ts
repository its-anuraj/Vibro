import { create } from 'zustand';

export type SpeechPlaybackStatus =
  | 'idle'
  | 'playing'
  | 'paused'
  | 'completed'
  | 'stopped'
  | 'error';

export type MicrophoneStatus =
  | 'idle'
  | 'preparing'
  | 'listening'
  | 'processing'
  | 'completed'
  | 'error'
  | 'permission_denied'
  | 'permanently_denied'
  | 'unavailable';

interface SpeechAndVoiceState {
  speechStatus: SpeechPlaybackStatus;
  activeSpeechId: string | null;
  activeSpeechOwner: string | null;
  activeSpeechText: string | null;
  lastSpokenText: string | null;
  speechError: string | null;
  micStatus: MicrophoneStatus;
  activeMicOwner: string | null;
  micTranscript: string;
  micError: string | null;
  setSpeechState: (
    patch: Partial<
      Omit<
        SpeechAndVoiceState,
        'setSpeechState' | 'setMicState' | 'resetSpeechState' | 'resetMicState'
      >
    >
  ) => void;
  setMicState: (
    patch: Partial<
      Omit<
        SpeechAndVoiceState,
        'setSpeechState' | 'setMicState' | 'resetSpeechState' | 'resetMicState'
      >
    >
  ) => void;
  resetSpeechState: () => void;
  resetMicState: () => void;
}

export const useSpeechStore = create<SpeechAndVoiceState>((set) => ({
  speechStatus: 'idle',
  activeSpeechId: null,
  activeSpeechOwner: null,
  activeSpeechText: null,
  lastSpokenText: null,
  speechError: null,
  micStatus: 'idle',
  activeMicOwner: null,
  micTranscript: '',
  micError: null,

  setSpeechState: (patch) => set(patch),
  setMicState: (patch) => set(patch),

  resetSpeechState: () =>
    set({
      speechStatus: 'idle',
      activeSpeechId: null,
      activeSpeechOwner: null,
      activeSpeechText: null,
      speechError: null,
    }),

  resetMicState: () =>
    set({
      micStatus: 'idle',
      activeMicOwner: null,
      micTranscript: '',
      micError: null,
    }),
}));
