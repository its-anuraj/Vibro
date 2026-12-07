import { AccessibilityInfo, Platform } from 'react-native';
import { EventSubscription, requireOptionalNativeModule } from 'expo-modules-core';
import * as Speech from 'expo-speech';
import type {
  ExpoSpeechRecognitionErrorEvent,
  ExpoSpeechRecognitionOptions,
  ExpoSpeechRecognitionResultEvent,
} from 'expo-speech-recognition';
import { composeNavigationSignal } from '@/features/haptics/engine/hapticEngine';
import {
  normalizeParserText,
  parseNavigationInstruction,
} from '@/features/notifications/parser';
import { playEnginePattern, stopPlayback } from '@/features/haptics/playback/coordinator';
import {
  MultilingualSpeechSegment,
  segmentMultilingualSpeech,
  SpeechTargetLocale,
} from '@/services/voice/languageDetector';
import { ParsedNavigationInstruction } from '@/schemas/notification';
import { usePreferencesStore } from '@/store/preferencesStore';
import { useSpeechStore } from '@/store/speechStore';
import { HapticEnginePattern, PlaybackRequestOptions } from '@/types/haptics';

const VOICE_CONFIDENCE_THRESHOLD = 0.55;

export const ANDROID_AUDIO_INTERCEPTION_LIMITATION =
  'Android does not permit NotificationListenerService to capture third-party navigation TTS audio. Vibro instead provides opt-in push-to-talk navigation voice commands processed deterministically on-device.';

interface SpeechRecognitionNativeShape {
  start(options: ExpoSpeechRecognitionOptions): void;
  stop(): void;
  abort(): void;
  requestPermissionsAsync(): Promise<{ granted: boolean; canAskAgain?: boolean }>;
  getPermissionsAsync(): Promise<{ granted: boolean; canAskAgain?: boolean }>;
  isRecognitionAvailable(): boolean;
  supportsOnDeviceRecognition(): boolean;
  addListener(
    eventName: 'result' | 'error' | 'end' | 'start',
    listener: (payload: never) => void
  ): EventSubscription;
}

const NativeSpeechRecognizer =
  requireOptionalNativeModule<SpeechRecognitionNativeShape>('ExpoSpeechRecognition');

interface ActiveVoiceSessionController {
  ownerId: string;
  stopAndFinalize: () => void;
  cancel: () => void;
}

interface SpeechUtteranceJob {
  jobId: number;
  speechId: string;
  ownerId: string | null;
  priority: 'emergency' | 'normal';
  originalText: string;
  dedupKey?: string;
  rate: number;
  pitch: number;
  segments: MultilingualSpeechSegment[];
  currentSegIdx: number;
}

const MAX_SPEECH_QUEUE = 16;
const SPEECH_DEDUP_WINDOW_MS = 60_000;

let activeSpeechSeq = 0;
let nextSpeechJobId = 0;
let activeMicCleanup: (() => void) | null = null;
let activeVoiceSession: ActiveVoiceSessionController | null = null;
let activeSpeechJob: SpeechUtteranceJob | null = null;
let pendingSpeechQueue: SpeechUtteranceJob[] = [];
let utteranceWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
const recentSpokenDedupMap = new Map<string, number>();

let cachedVoiceRecords: Speech.Voice[] = [];
let voicesLoaded = false;
let voicesLoadPromise: Promise<Speech.Voice[]> | null = null;

function resolveEffectiveEnglishLocale(prefLanguage?: string | null): 'en-IN' | 'en-GB' | 'en-US' {
  if (prefLanguage === 'en-GB' || prefLanguage === 'en-US' || prefLanguage === 'en-IN') {
    return prefLanguage;
  }
  return 'en-IN';
}

function clearUtteranceWatchdog(): void {
  if (utteranceWatchdogTimer) {
    clearTimeout(utteranceWatchdogTimer);
    utteranceWatchdogTimer = null;
  }
}

function pruneSpeechDedupMap(now: number): void {
  for (const [k, ts] of recentSpokenDedupMap.entries()) {
    if (now - ts > SPEECH_DEDUP_WINDOW_MS * 2) {
      recentSpokenDedupMap.delete(k);
    }
  }
}

export function recordNotificationSpeechDedup(dedupKey: string, nowMs = Date.now()): void {
  if (!dedupKey) return;
  pruneSpeechDedupMap(nowMs);
  recentSpokenDedupMap.set(dedupKey, nowMs);
}

export function resetSpeechQueueState(): void {
  clearUtteranceWatchdog();
  activeSpeechSeq += 1;
  activeSpeechJob = null;
  pendingSpeechQueue = [];
  recentSpokenDedupMap.clear();
}

export function getPendingSpeechQueueCount(): number {
  return pendingSpeechQueue.length;
}

function findBestVoiceIdentifier(targetLocale: SpeechTargetLocale): string | undefined {
  if (!voicesLoaded || cachedVoiceRecords.length === 0) return undefined;
  const targetLower = targetLocale.toLowerCase();
  const baseLang = targetLower.split('-')[0];

  const rankVoice = (v: Speech.Voice): number => {
    const langLower = (v.language ?? '').toLowerCase();
    const idLower = (v.identifier ?? v.name ?? '').toLowerCase();
    let score = 0;
    if (langLower === targetLower) score += 100;
    else if (langLower === `${baseLang}-in` || langLower.startsWith(`${baseLang}_in`)) score += 75;
    else if (langLower.startsWith(baseLang)) score += 35;
    else return -1;

    if (String(v.quality ?? '').toLowerCase() === 'enhanced') score += 20;
    if (idLower.includes('local') || !idLower.includes('network')) score += 10;
    return score;
  };

  let best: Speech.Voice | null = null;
  let bestScore = 0;
  for (const voice of cachedVoiceRecords) {
    const s = rankVoice(voice);
    if (s > bestScore) {
      bestScore = s;
      best = voice;
    }
  }

  return best?.identifier || best?.name || undefined;
}

function hasInstalledHindiVoice(): boolean {
  if (!voicesLoaded || cachedVoiceRecords.length === 0) return true;
  return cachedVoiceRecords.some((v) => (v.language ?? '').toLowerCase().startsWith('hi'));
}

export async function refreshAvailableSpeechVoices(force = false): Promise<Speech.Voice[]> {
  if (typeof Speech.getAvailableVoicesAsync !== 'function') {
    return [];
  }
  if (!force && voicesLoaded) {
    return cachedVoiceRecords;
  }
  if (voicesLoadPromise) {
    return voicesLoadPromise;
  }
  voicesLoadPromise = Speech.getAvailableVoicesAsync()
    .then((voices) => {
      if (Array.isArray(voices)) {
        cachedVoiceRecords = voices;
        voicesLoaded = true;
      }
      return cachedVoiceRecords;
    })
    .catch(() => cachedVoiceRecords)
    .finally(() => {
      voicesLoadPromise = null;
    });
  return voicesLoadPromise;
}

export interface VoiceRecognitionAvailability {
  supported: boolean;
  onDeviceSupported: boolean;
  voiceInputEnabled: boolean;
  platformLimitationNote: string;
}

export function getVoiceRecognitionAvailability(): VoiceRecognitionAvailability {
  const { voiceInputEnabled } = usePreferencesStore.getState();

  if (!NativeSpeechRecognizer) {
    return {
      supported: false,
      onDeviceSupported: false,
      voiceInputEnabled,
      platformLimitationNote: ANDROID_AUDIO_INTERCEPTION_LIMITATION,
    };
  }

  let supported = false;
  let onDeviceSupported = false;
  try {
    supported = Boolean(NativeSpeechRecognizer.isRecognitionAvailable?.());
    onDeviceSupported = Boolean(NativeSpeechRecognizer.supportsOnDeviceRecognition?.());
  } catch {
    supported = false;
  }

  return {
    supported,
    onDeviceSupported,
    voiceInputEnabled,
    platformLimitationNote: ANDROID_AUDIO_INTERCEPTION_LIMITATION,
  };
}

export async function getSupportedSpeechLanguages(): Promise<string[]> {
  try {
    if (typeof Speech.getAvailableVoicesAsync === 'function') {
      const voices = await Speech.getAvailableVoicesAsync();
      if (Array.isArray(voices)) {
        cachedVoiceRecords = voices;
        voicesLoaded = true;
      }
      const langs = Array.from(new Set(voices.map((v) => v.language).filter(Boolean)));
      return langs;
    }
  } catch {
    // Fallback cleanly if voices query is unavailable
  }
  return ['en-US'];
}

function advanceQueueOrFinish(completedSeq: number, jobId: number, segIdx: number): void {
  if (completedSeq !== activeSpeechSeq) return;
  if (!activeSpeechJob || activeSpeechJob.jobId !== jobId || activeSpeechJob.currentSegIdx !== segIdx) {
    return;
  }

  clearUtteranceWatchdog();
  const nextSegIdx = segIdx + 1;
  if (nextSegIdx < activeSpeechJob.segments.length) {
    activeSpeechJob.currentSegIdx = nextSegIdx;
    dispatchCurrentSegment(activeSpeechJob, completedSeq, false);
    return;
  }

  const nextJob = pendingSpeechQueue.shift() ?? null;
  if (nextJob) {
    activeSpeechJob = nextJob;
    useSpeechStore.getState().setSpeechState({
      speechStatus: 'playing',
      activeSpeechId: nextJob.speechId,
      activeSpeechOwner: nextJob.ownerId,
      activeSpeechText: nextJob.originalText,
      lastSpokenText: nextJob.originalText,
      speechError: null,
    });
    dispatchCurrentSegment(nextJob, completedSeq, false);
    return;
  }

  activeSpeechJob = null;
  useSpeechStore.getState().setSpeechState({
    speechStatus: 'completed',
    activeSpeechId: null,
    activeSpeechOwner: null,
  });
}

function dispatchCurrentSegment(
  job: SpeechUtteranceJob,
  expectedSeq: number,
  allowSyncThrowPropagate: boolean,
  fallbackAttempted = false
): boolean {
  const segIdx = job.currentSegIdx;
  const seg = job.segments[segIdx];
  if (!seg) {
    advanceQueueOrFinish(expectedSeq, job.jobId, segIdx);
    return false;
  }

  const useFallbackEnglish = fallbackAttempted && seg.targetLocale === 'hi-IN';
  const speakText = useFallbackEnglish ? seg.originalText : seg.speakableText;
  const targetLocale: SpeechTargetLocale = useFallbackEnglish ? 'en-IN' : seg.targetLocale;
  const voiceIdentifier = findBestVoiceIdentifier(targetLocale);

  clearUtteranceWatchdog();
  const estimatedMs = Math.max(4500, Math.round((speakText.length / Math.max(0.5, job.rate)) * 95) + 3500);
  utteranceWatchdogTimer = setTimeout(() => {
    advanceQueueOrFinish(expectedSeq, job.jobId, segIdx);
  }, Math.min(35_000, estimatedMs));
  unrefTimer(utteranceWatchdogTimer);

  const speakOptions: Speech.SpeechOptions = {
    language: targetLocale,
    rate: job.rate,
    pitch: job.pitch,
    ...(voiceIdentifier ? { voice: voiceIdentifier } : {}),
    onStart: () => {
      if (expectedSeq !== activeSpeechSeq) return;
      useSpeechStore.getState().setSpeechState({ speechStatus: 'playing' });
    },
    onDone: () => {
      advanceQueueOrFinish(expectedSeq, job.jobId, segIdx);
    },
    onStopped: () => {
      if (expectedSeq !== activeSpeechSeq) return;
      clearUtteranceWatchdog();
      const currentStatus = useSpeechStore.getState().speechStatus;
      if (currentStatus !== 'paused') {
        activeSpeechJob = null;
        useSpeechStore.getState().setSpeechState({
          speechStatus: 'stopped',
          activeSpeechId: null,
          activeSpeechOwner: null,
        });
      }
    },
    onError: () => {
      if (expectedSeq !== activeSpeechSeq) return;
      clearUtteranceWatchdog();
      if (!fallbackAttempted && seg.targetLocale === 'hi-IN') {
        dispatchCurrentSegment(job, expectedSeq, false, true);
        return;
      }
      if (pendingSpeechQueue.length > 0 || segIdx + 1 < job.segments.length) {
        advanceQueueOrFinish(expectedSeq, job.jobId, segIdx);
        return;
      }
      activeSpeechJob = null;
      useSpeechStore.getState().setSpeechState({
        speechStatus: 'error',
        activeSpeechId: null,
        activeSpeechOwner: null,
        speechError: 'Device spoken audio output could not play.',
      });
    },
  };

  try {
    Speech.speak(speakText, speakOptions);
    return true;
  } catch (err) {
    clearUtteranceWatchdog();
    if (allowSyncThrowPropagate) {
      throw err;
    }
    advanceQueueOrFinish(expectedSeq, job.jobId, segIdx);
    return false;
  }
}

export async function speakAccessible(
  rawText: string,
  options: {
    id?: string;
    ownerId?: string;
    force?: boolean;
    interrupt?: boolean;
    queue?: boolean;
    priority?: 'emergency' | 'normal';
    dedupKey?: string;
    bypassDedup?: boolean;
    rate?: number;
    pitch?: number;
    language?: string;
  } = {}
): Promise<boolean> {
  const prefs = usePreferencesStore.getState();
  if (!options.force && !prefs.speechFeedbackEnabled) {
    return false;
  }

  const text = normalizeParserText(rawText);
  if (!text) return false;

  if (options.dedupKey && !options.bypassDedup) {
    const now = Date.now();
    pruneSpeechDedupMap(now);
    const prevTs = recentSpokenDedupMap.get(options.dedupKey);
    const isAlreadyInQueue =
      activeSpeechJob?.dedupKey === options.dedupKey ||
      pendingSpeechQueue.some((j) => j.dedupKey === options.dedupKey);
    if (isAlreadyInQueue || (prevTs !== undefined && now - prevTs < SPEECH_DEDUP_WINDOW_MS)) {
      return false;
    }
    recentSpokenDedupMap.set(options.dedupKey, now);
  }

  if (!voicesLoaded && typeof Speech.getAvailableVoicesAsync === 'function') {
    await refreshAvailableSpeechVoices(false);
  }

  const explicitLang = options.language ?? prefs.speechLanguage ?? 'auto';
  const preferredEnglish = resolveEffectiveEnglishLocale(
    explicitLang !== 'hi-IN' ? explicitLang : 'en-IN'
  );
  const segments = segmentMultilingualSpeech(text, {
    preferredEnglishLocale: preferredEnglish,
    explicitLanguageOverride:
      explicitLang === 'auto' ||
      explicitLang === 'en-IN' ||
      explicitLang === 'hi-IN' ||
      explicitLang === 'en-GB' ||
      explicitLang === 'en-US'
        ? explicitLang
        : 'auto',
    hasHindiVoice: hasInstalledHindiVoice(),
  });

  if (segments.length === 0) return false;

  const jobPriority: 'emergency' | 'normal' = options.priority ?? 'normal';
  const shouldEnqueueOnly = options.queue === true || options.interrupt === false;
  const resolvedRate = options.rate ?? prefs.speechRate ?? 1.0;
  const resolvedPitch = options.pitch ?? 1.0;
  const jobId = ++nextSpeechJobId;
  const speechId = options.id ?? `speech_${jobId}`;
  const speechOwner = options.ownerId ?? null;

  const job: SpeechUtteranceJob = {
    jobId,
    speechId,
    ownerId: speechOwner,
    priority: jobPriority,
    originalText: text,
    dedupKey: options.dedupKey,
    rate: resolvedRate,
    pitch: resolvedPitch,
    segments,
    currentSegIdx: 0,
  };

  if (typeof Speech.speak !== 'function') {
    useSpeechStore.getState().setSpeechState({
      speechStatus: 'error',
      speechError: 'Text-to-speech playback is unavailable on this device.',
    });
    return false;
  }

  if (
    shouldEnqueueOnly &&
    activeSpeechJob !== null &&
    !(jobPriority === 'emergency' && activeSpeechJob.priority !== 'emergency')
  ) {
    if (pendingSpeechQueue.length >= MAX_SPEECH_QUEUE) {
      pendingSpeechQueue.shift();
    }
    if (jobPriority === 'emergency') {
      const insertAt = pendingSpeechQueue.findIndex((j) => j.priority !== 'emergency');
      if (insertAt === -1) pendingSpeechQueue.push(job);
      else pendingSpeechQueue.splice(insertAt, 0, job);
    } else {
      pendingSpeechQueue.push(job);
    }
    return true;
  }

  const speechSeq = ++activeSpeechSeq;
  if (!shouldEnqueueOnly) {
    pendingSpeechQueue = [];
  } else if (activeSpeechJob && jobPriority === 'emergency') {
    pendingSpeechQueue.unshift(activeSpeechJob);
  }

  try {
    clearUtteranceWatchdog();
    if (typeof Speech.stop === 'function') {
      await Speech.stop();
    }

    activeSpeechJob = job;
    useSpeechStore.getState().setSpeechState({
      speechStatus: 'playing',
      activeSpeechId: speechId,
      activeSpeechOwner: speechOwner,
      activeSpeechText: text,
      lastSpokenText: text,
      speechError: null,
    });

    dispatchCurrentSegment(job, speechSeq, true);
    return true;
  } catch {
    activeSpeechJob = null;
    clearUtteranceWatchdog();
    useSpeechStore.getState().setSpeechState({
      speechStatus: 'error',
      activeSpeechId: null,
      activeSpeechOwner: null,
      speechError: 'Text-to-speech playback encountered an unexpected error.',
    });
    return false;
  }
}

export async function pauseSpeechPlayback(): Promise<boolean> {
  const store = useSpeechStore.getState();
  if (store.speechStatus !== 'playing') return false;

  try {
    if (Platform.OS === 'ios' && typeof Speech.pause === 'function') {
      await Speech.pause();
      store.setSpeechState({ speechStatus: 'paused' });
      return true;
    }
    // Android TextToSpeech does not support true mid-utterance pause in expo-speech:
    // stop cleanly while keeping activeSpeechText/Id ready so Resume replays cleanly from sentence start.
    if (typeof Speech.stop === 'function') {
      await Speech.stop();
    }
    store.setSpeechState({ speechStatus: 'paused' });
    return true;
  } catch {
    return false;
  }
}

export async function resumeSpeechPlayback(): Promise<boolean> {
  const store = useSpeechStore.getState();
  if (store.speechStatus !== 'paused' || !store.activeSpeechText) return false;

  try {
    if (Platform.OS === 'ios' && typeof Speech.resume === 'function') {
      await Speech.resume();
      store.setSpeechState({ speechStatus: 'playing' });
      return true;
    }
    return speakAccessible(store.activeSpeechText, {
      id: store.activeSpeechId ?? undefined,
      ownerId: store.activeSpeechOwner ?? undefined,
      force: true,
    });
  } catch {
    return false;
  }
}

export async function replayLastSpeech(options?: {
  ownerId?: string;
}): Promise<boolean> {
  const store = useSpeechStore.getState();
  const target = store.activeSpeechText ?? store.lastSpokenText;
  if (!target) return false;
  return speakAccessible(target, {
    id: store.activeSpeechId ?? undefined,
    ownerId: options?.ownerId ?? store.activeSpeechOwner ?? undefined,
    force: true,
    bypassDedup: true,
  });
}

export async function stopSpeech(options?: { ownerId?: string }): Promise<void> {
  const store = useSpeechStore.getState();
  if (options?.ownerId) {
    pendingSpeechQueue = pendingSpeechQueue.filter((j) => j.ownerId !== options.ownerId);
    if (store.activeSpeechOwner && store.activeSpeechOwner !== options.ownerId) {
      return;
    }
  } else {
    pendingSpeechQueue = [];
  }

  clearUtteranceWatchdog();
  activeSpeechJob = null;
  activeSpeechSeq += 1;
  try {
    if (typeof Speech.stop === 'function') {
      await Speech.stop();
    }
  } catch {
    // Non-fatal
  }

  useSpeechStore.getState().setSpeechState({
    speechStatus: 'stopped',
    activeSpeechId: null,
    activeSpeechOwner: null,
  });
}

export interface MicPermissionOutcome {
  granted: boolean;
  canAskAgain: boolean;
  status: 'granted' | 'denied' | 'permanently_denied' | 'unavailable';
  message?: string;
}

export async function requestVoiceCommandPermission(): Promise<MicPermissionOutcome> {
  if (!NativeSpeechRecognizer) {
    return {
      granted: false,
      canAskAgain: false,
      status: 'unavailable',
      message:
        'Microphone speech recognition requires an Android/iOS native build with speech services enabled.',
    };
  }

  try {
    const res = await NativeSpeechRecognizer.requestPermissionsAsync();
    const granted = Boolean(res?.granted);
    const canAskAgain = res?.canAskAgain !== false;

    if (granted) {
      return { granted: true, canAskAgain: true, status: 'granted' };
    }

    if (!canAskAgain) {
      return {
        granted: false,
        canAskAgain: false,
        status: 'permanently_denied',
        message:
          'Microphone access is blocked in system settings. Open App Settings to enable microphone permissions.',
      };
    }

    return {
      granted: false,
      canAskAgain: true,
      status: 'denied',
      message: 'Microphone permission is required for voice input. Tap retry to allow access.',
    };
  } catch {
    return {
      granted: false,
      canAskAgain: true,
      status: 'denied',
      message: "We couldn't check microphone permissions right now.",
    };
  }
}

export function startPushToTalkSession(handlers: {
  locale?: string;
  continuous?: boolean;
  onResult: (event: ExpoSpeechRecognitionResultEvent) => void;
  onError: (event: ExpoSpeechRecognitionErrorEvent) => void;
  onEnd: () => void;
}): () => void {
  if (!NativeSpeechRecognizer) {
    handlers.onError({
      error: 'service-not-allowed',
      message: 'Speech recognition native module is not available in this runtime.',
      code: -1,
    });
    return () => undefined;
  }

  let activeLocale = resolveEffectiveEnglishLocale(
    handlers.locale ?? usePreferencesStore.getState().speechLanguage
  );
  let fallbackRetriedAt = 0;
  let receivedPostFallbackEvent = false;
  let disposed = false;

  const beginAttempt = (locale: string) => {
    NativeSpeechRecognizer.start({
      lang: locale,
      interimResults: true,
      maxAlternatives: 1,
      continuous: handlers.continuous ?? false,
      addsPunctuation: true,
      // Do not hard-require offline models when unverified; allow Android/iOS system fallback
      requiresOnDeviceRecognition: false,
    });
  };

  const subs: EventSubscription[] = [
    NativeSpeechRecognizer.addListener('start', (() => {
      if (fallbackRetriedAt > 0) {
        receivedPostFallbackEvent = true;
      }
    }) as (p: never) => void),
    NativeSpeechRecognizer.addListener('result', ((event: ExpoSpeechRecognitionResultEvent) => {
      if (fallbackRetriedAt > 0) {
        receivedPostFallbackEvent = true;
      }
      handlers.onResult(event);
    }) as (p: never) => void),
    NativeSpeechRecognizer.addListener('error', ((event: ExpoSpeechRecognitionErrorEvent) => {
      if (disposed) return;
      const canFallback =
        fallbackRetriedAt === 0 &&
        activeLocale !== 'en-US' &&
        (event?.error === 'language-not-supported' || event?.error === 'service-not-allowed');
      if (canFallback) {
        fallbackRetriedAt = Date.now();
        receivedPostFallbackEvent = false;
        activeLocale = 'en-US';
        try {
          beginAttempt('en-US');
          return;
        } catch {
          // Fall through to report the original recognition error
        }
      }
      handlers.onError(event);
    }) as (p: never) => void),
    NativeSpeechRecognizer.addListener('end', (() => {
      if (disposed) return;
      const staleEndFromFailedLocale =
        fallbackRetriedAt > 0 &&
        !receivedPostFallbackEvent &&
        Date.now() - fallbackRetriedAt < 350;
      if (staleEndFromFailedLocale) {
        fallbackRetriedAt = 0;
        return;
      }
      handlers.onEnd();
    }) as (p: never) => void),
  ];

  try {
    beginAttempt(activeLocale);
  } catch {
    disposed = true;
    for (const s of subs) s.remove();
    handlers.onError({
      error: 'unknown',
      message: 'Could not start speech recognizer.',
      code: -1,
    });
    return () => undefined;
  }

  return () => {
    disposed = true;
    for (const s of subs) {
      s.remove();
    }
  };
}

export function stopPushToTalkSession(): void {
  try {
    NativeSpeechRecognizer?.stop?.();
  } catch {
    // Non-fatal
  }
}

export function abortPushToTalkSession(): void {
  try {
    NativeSpeechRecognizer?.abort?.();
  } catch {
    // Non-fatal
  }
}

function mapRecognitionErrorMessage(code: string | undefined, rawMessage: string | undefined): string {
  switch (code) {
    case 'no-speech':
    case 'speech-timeout':
      return 'No speech was detected. Please speak closer to the microphone and try again.';
    case 'network':
      return 'Network recognition unavailable. Check connectivity or use keyboard input.';
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone or speech service is unavailable or blocked.';
    case 'interrupted':
      return 'Voice recording was interrupted. Tap Retry to speak again or type your message.';
    case 'audio-capture':
      return 'Microphone audio could not be captured. Another app may be using it.';
    case 'language-not-supported':
      return 'The selected speech language is not installed on this device.';
    default:
      return rawMessage
        ? `Voice recognition could not finish: ${rawMessage}`
        : 'Voice recognition could not recognize speech. Please try again.';
  }
}

function normalizeEchoComparable(value: string): string {
  return normalizeParserText(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isLikelyAnnouncementEcho(
  transcript: string,
  announcement: string | undefined,
  micStartedAt: number,
  committedChunkCount: number,
  nowMs = Date.now()
): boolean {
  if (!announcement || committedChunkCount > 0) return false;
  if (micStartedAt <= 0 || nowMs - micStartedAt > 900) return false;
  const cleanTranscript = normalizeEchoComparable(transcript);
  const cleanAnnouncement = normalizeEchoComparable(announcement);
  return Boolean(cleanTranscript && cleanAnnouncement && cleanTranscript === cleanAnnouncement);
}

/**
 * Combines segmented or cumulative STT results without duplicating phrases.
 */
export function mergeVoiceTranscriptSegment(
  committedChunks: string[],
  rawSegment: string,
  isFinal: boolean
): { committedChunks: string[]; combined: string } {
  const segment = normalizeParserText(rawSegment);
  const base = committedChunks.join(' ').trim();
  if (!segment) {
    return { committedChunks, combined: base };
  }

  const baseLower = base.toLowerCase();
  const segLower = segment.toLowerCase();

  if (baseLower && (segLower === baseLower || baseLower.endsWith(` ${segLower}`))) {
    return { committedChunks, combined: base };
  }

  if (baseLower && segLower.startsWith(`${baseLower} `)) {
    return {
      committedChunks: isFinal ? [segment] : committedChunks,
      combined: segment,
    };
  }

  const combined = base ? `${base} ${segment}` : segment;
  return {
    committedChunks: isFinal ? [...committedChunks, segment] : committedChunks,
    combined,
  };
}

/**
 * Plays a pre-recognition voice prompt ("Speak now.") and resolves only once
 * TTS playback finishes and audio output has settled so the microphone never
 * captures the announcement.
 */
function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
    (timer as { unref?: () => void }).unref?.();
  }
}

export async function speakPromptAndWait(
  rawText: string,
  options: {
    id?: string;
    ownerId?: string;
    postSpeechGuardMs?: number;
    maxWaitMs?: number;
    isCancelled?: () => boolean;
    registerAbort?: (abortFn: () => void) => void;
  } = {}
): Promise<boolean> {
  const text = normalizeParserText(rawText);
  if (!text) return true;
  if (options.isCancelled?.()) return false;

  const prefs = usePreferencesStore.getState();
  const speechSeq = ++activeSpeechSeq;
  const speechId = options.id ?? `prompt_${speechSeq}`;
  const speechOwner = options.ownerId ?? null;
  const resolvedLanguage = resolveEffectiveEnglishLocale(prefs.speechLanguage);
  const promptVoice = findBestVoiceIdentifier(resolvedLanguage);
  const resolvedRate = prefs.speechRate ?? 1.0;
  const echoGuardMs = options.postSpeechGuardMs ?? (Platform.OS === 'web' ? 0 : 180);
  const maxWaitMs = options.maxWaitMs ?? 2400;

  try {
    if (typeof Speech.stop === 'function') {
      await Speech.stop();
    }
  } catch {
    // Non-fatal
  }

  if (options.isCancelled?.()) return false;
  if (typeof Speech.speak !== 'function') {
    return true;
  }

  return await new Promise<boolean>((resolve) => {
    let settled = false;
    let maxTimer: ReturnType<typeof setTimeout> | null = null;
    let guardTimer: ReturnType<typeof setTimeout> | null = null;

    const clearTimers = () => {
      if (maxTimer) {
        clearTimeout(maxTimer);
        maxTimer = null;
      }
      if (guardTimer) {
        clearTimeout(guardTimer);
        guardTimer = null;
      }
    };

    const finish = (completed: boolean, applyGuard: boolean) => {
      if (settled) return;
      settled = true;
      clearTimers();

      const completeNow = async () => {
        try {
          if (typeof Speech.stop === 'function') {
            await Speech.stop();
          }
        } catch {
          // Non-fatal
        }

        if (options.isCancelled?.()) {
          resolve(false);
          return;
        }

        if (applyGuard && echoGuardMs > 0) {
          guardTimer = setTimeout(() => {
            guardTimer = null;
            resolve(!options.isCancelled?.());
          }, echoGuardMs);
          unrefTimer(guardTimer);
        } else {
          resolve(completed && !options.isCancelled?.());
        }
      };

      void completeNow();
    };

    options.registerAbort?.(() => {
      if (settled) return;
      settled = true;
      clearTimers();
      if (typeof Speech.stop === 'function') {
        void Promise.resolve(Speech.stop()).catch(() => undefined);
      }
      resolve(false);
    });

    maxTimer = setTimeout(() => {
      finish(true, false);
    }, maxWaitMs);
    unrefTimer(maxTimer);

    useSpeechStore.getState().setSpeechState({
      speechStatus: 'playing',
      activeSpeechId: speechId,
      activeSpeechOwner: speechOwner,
      activeSpeechText: text,
      lastSpokenText: text,
      speechError: null,
    });

    try {
      Speech.speak(text, {
        language: resolvedLanguage,
        ...(promptVoice ? { voice: promptVoice } : {}),
        rate: resolvedRate,
        pitch: 1.0,
        onStart: () => {
          if (speechSeq !== activeSpeechSeq) return;
          useSpeechStore.getState().setSpeechState({ speechStatus: 'playing' });
        },
        onDone: () => {
          if (speechSeq === activeSpeechSeq) {
            useSpeechStore.getState().setSpeechState({
              speechStatus: 'completed',
              activeSpeechId: null,
              activeSpeechOwner: null,
            });
          }
          finish(true, true);
        },
        onStopped: () => {
          if (speechSeq === activeSpeechSeq) {
            useSpeechStore.getState().setSpeechState({
              speechStatus: 'stopped',
              activeSpeechId: null,
              activeSpeechOwner: null,
            });
          }
          finish(!options.isCancelled?.(), false);
        },
        onError: () => {
          if (speechSeq === activeSpeechSeq) {
            useSpeechStore.getState().setSpeechState({
              speechStatus: 'error',
              activeSpeechId: null,
              activeSpeechOwner: null,
              speechError: 'Device spoken audio output could not play.',
            });
          }
          finish(true, false);
        },
      });
    } catch {
      useSpeechStore.getState().setSpeechState({
        speechStatus: 'error',
        activeSpeechId: null,
        activeSpeechOwner: null,
      });
      finish(true, false);
    }
  });
}

/**
 * Managed high-level Speech-to-Text controller backing MicrophoneButton & ListeningIndicator.
 * Guarantees no audio recording storage, completes any pre-start announcement before opening
 * the microphone, enforces permission/availability states cleanly, and avoids duplicate transcripts.
 */
export async function startManagedVoiceRecognition(params: {
  ownerId: string;
  locale?: string;
  preStartAnnouncement?: string;
  continuous?: boolean;
  manualFinalizeOnStop?: boolean;
  postSpeechGuardMs?: number;
  announcementTimeoutMs?: number;
  onInterimTranscript?: (text: string) => void;
  onFinalTranscript: (text: string, confidence: number) => void;
}): Promise<() => void> {
  const store = useSpeechStore.getState();
  const availability = getVoiceRecognitionAvailability();

  if (!availability.voiceInputEnabled) {
    store.setMicState({
      micStatus: 'unavailable',
      activeMicOwner: params.ownerId,
      micError: 'Voice input is turned off in Settings & Accessibility.',
    });
    return () => undefined;
  }

  if (!availability.supported) {
    store.setMicState({
      micStatus: 'unavailable',
      activeMicOwner: params.ownerId,
      micError:
        'Live voice recognition is unavailable in this runtime. Use a native Android/iOS build with speech services or type manually.',
    });
    return () => undefined;
  }

  const perm = await requestVoiceCommandPermission();
  if (!perm.granted) {
    store.setMicState({
      micStatus:
        perm.status === 'permanently_denied' ? 'permanently_denied' : 'permission_denied',
      activeMicOwner: params.ownerId,
      micError: perm.message ?? 'Microphone permission denied.',
    });
    return () => undefined;
  }

  activeVoiceSession?.cancel();
  activeVoiceSession = null;
  activeMicCleanup?.();
  activeMicCleanup = null;

  await stopSpeech();

  let cancelled = false;
  let finalized = false;
  let userStopRequested = false;
  let recognizerStarted = false;
  let recognizerEnded = false;
  let micStartedAt = 0;
  let committedChunks: string[] = [];
  let latestText = '';
  let latestConfidence = 1.0;
  let unsub: () => void = () => undefined;
  let abortPrompt: (() => void) | null = null;
  let stopFlushTimer: ReturnType<typeof setTimeout> | null = null;

  const clearFlushTimer = () => {
    if (stopFlushTimer) {
      clearTimeout(stopFlushTimer);
      stopFlushTimer = null;
    }
  };

  const finalize = (text: string, conf: number) => {
    if (finalized || cancelled) return;
    finalized = true;
    clearFlushTimer();
    unsub();
    if (activeVoiceSession === controller) {
      activeVoiceSession = null;
    }
    if (activeMicCleanup === cleanup) {
      activeMicCleanup = null;
    }

    const clean = normalizeParserText(text);
    if (!clean) {
      useSpeechStore.getState().setMicState({
        micStatus: 'error',
        activeMicOwner: params.ownerId,
        micError: 'No speech was detected. Tap Retry to speak again.',
      });
      return;
    }

    useSpeechStore.getState().setMicState({
      micStatus: 'completed',
      activeMicOwner: params.ownerId,
      micTranscript: clean,
      micError: null,
    });
    params.onFinalTranscript(clean, conf);
  };

  const cleanup = () => {
    cancelled = true;
    finalized = true;
    clearFlushTimer();
    abortPrompt?.();
    abortPrompt = null;
    unsub();
    if (activeVoiceSession === controller) {
      activeVoiceSession = null;
    }
    if (activeMicCleanup === cleanup) {
      activeMicCleanup = null;
      if (recognizerStarted && !recognizerEnded) {
        abortPushToTalkSession();
      }
    }
  };

  const controller: ActiveVoiceSessionController = {
    ownerId: params.ownerId,
    stopAndFinalize: () => {
      if (cancelled || finalized) return;
      userStopRequested = true;

      if (!recognizerStarted) {
        abortPrompt?.();
        abortPrompt = null;
        finalize('', 1.0);
        return;
      }

      if (recognizerEnded) {
        finalize(latestText, latestConfidence);
        return;
      }

      useSpeechStore.getState().setMicState({ micStatus: 'processing' });
      stopPushToTalkSession();

      clearFlushTimer();
      stopFlushTimer = setTimeout(() => {
        stopFlushTimer = null;
        if (!finalized && !cancelled) {
          finalize(latestText, latestConfidence);
        }
      }, 900);
      unrefTimer(stopFlushTimer);
    },
    cancel: () => {
      cleanup();
      useSpeechStore.getState().resetMicState();
    },
  };

  activeVoiceSession = controller;
  activeMicCleanup = cleanup;

  if (params.preStartAnnouncement) {
    useSpeechStore.getState().setMicState({
      micStatus: 'preparing',
      activeMicOwner: params.ownerId,
      micTranscript: '',
      micError: null,
    });

    const ready = await speakPromptAndWait(params.preStartAnnouncement, {
      id: `${params.ownerId}_prompt`,
      ownerId: params.ownerId,
      postSpeechGuardMs: params.postSpeechGuardMs,
      maxWaitMs: params.announcementTimeoutMs,
      isCancelled: () => cancelled || finalized || userStopRequested,
      registerAbort: (fn) => {
        abortPrompt = fn;
      },
    });
    abortPrompt = null;

    if (!ready || cancelled || finalized || userStopRequested) {
      return cleanup;
    }
  }

  useSpeechStore.getState().setMicState({
    micStatus: 'listening',
    activeMicOwner: params.ownerId,
    micTranscript: '',
    micError: null,
  });

  micStartedAt = Date.now();
  recognizerStarted = true;

  unsub = startPushToTalkSession({
    locale: params.locale,
    continuous: params.continuous ?? false,
    onResult: (event) => {
      if (cancelled || finalized) return;
      const top = event.results?.[0];
      if (!top) return;
      const transcript = top.transcript ?? '';
      if (
        isLikelyAnnouncementEcho(
          transcript,
          params.preStartAnnouncement,
          micStartedAt,
          committedChunks.length
        )
      ) {
        return;
      }

      const conf = typeof top.confidence === 'number' ? top.confidence : -1;
      const merged = mergeVoiceTranscriptSegment(
        committedChunks,
        transcript,
        Boolean(event.isFinal)
      );
      committedChunks = merged.committedChunks;
      latestText = merged.combined;
      latestConfidence = conf;

      const shouldAutoFinalize = !params.manualFinalizeOnStop || userStopRequested;
      useSpeechStore.getState().setMicState({
        micStatus: event.isFinal && shouldAutoFinalize ? 'processing' : 'listening',
        micTranscript: merged.combined,
      });
      if (merged.combined) {
        params.onInterimTranscript?.(merged.combined);
      }

      if (event.isFinal && shouldAutoFinalize) {
        finalize(merged.combined, conf);
      }
    },
    onError: (err) => {
      recognizerEnded = true;
      clearFlushTimer();
      if (cancelled || finalized || err?.error === 'aborted') {
        return;
      }
      if (
        userStopRequested &&
        latestText.trim().length > 0 &&
        (err?.error === 'no-speech' || err?.error === 'speech-timeout')
      ) {
        finalize(latestText, latestConfidence);
        return;
      }
      finalized = true;
      unsub();
      if (activeVoiceSession === controller) {
        activeVoiceSession = null;
      }
      if (activeMicCleanup === cleanup) {
        activeMicCleanup = null;
      }
      useSpeechStore.getState().setMicState({
        micStatus: err?.error === 'not-allowed' ? 'permission_denied' : 'error',
        activeMicOwner: params.ownerId,
        micError: mapRecognitionErrorMessage(err?.error, err?.message),
      });
    },
    onEnd: () => {
      recognizerEnded = true;
      clearFlushTimer();
      if (cancelled || finalized) return;
      if (!params.manualFinalizeOnStop || userStopRequested) {
        finalize(latestText, latestConfidence);
        return;
      }
      if (!latestText.trim()) {
        finalized = true;
        unsub();
        if (activeVoiceSession === controller) {
          activeVoiceSession = null;
        }
        if (activeMicCleanup === cleanup) {
          activeMicCleanup = null;
        }
        useSpeechStore.getState().setMicState({
          micStatus: 'error',
          activeMicOwner: params.ownerId,
          micError: 'No speech was detected. Tap Retry to speak again.',
        });
      }
    },
  });

  return cleanup;
}

export function stopManagedVoiceRecognition(ownerId?: string): void {
  const store = useSpeechStore.getState();
  if (ownerId && store.activeMicOwner && store.activeMicOwner !== ownerId) return;

  if (activeVoiceSession && (!ownerId || activeVoiceSession.ownerId === ownerId)) {
    activeVoiceSession.stopAndFinalize();
    return;
  }

  if (store.micStatus === 'listening') {
    store.setMicState({ micStatus: 'processing' });
    stopPushToTalkSession();
  }
}

export function cancelManagedVoiceRecognition(ownerId?: string): void {
  const store = useSpeechStore.getState();
  if (ownerId && store.activeMicOwner && store.activeMicOwner !== ownerId) return;

  if (activeVoiceSession && (!ownerId || activeVoiceSession.ownerId === ownerId)) {
    activeVoiceSession.cancel();
    return;
  }

  activeMicCleanup?.();
  activeMicCleanup = null;
  abortPushToTalkSession();
  store.resetMicState();
}

export async function stopAllVoiceAndAudio(ownerId?: string): Promise<void> {
  cancelManagedVoiceRecognition(ownerId);
  await stopSpeech(ownerId ? { ownerId } : undefined);
}

export interface VoiceNavigationResult {
  status: 'played' | 'low_confidence' | 'safety_fallback' | 'unrecognized' | 'muted';
  parsed: ParsedNavigationInstruction;
  pattern: HapticEnginePattern | null;
  message: string;
}

export interface VoiceCommandDeps {
  playPattern?: (pattern: HapticEnginePattern, options?: PlaybackRequestOptions) => Promise<boolean>;
  stopHaptics?: (reason?: 'stopped' | 'idle') => void;
  announce?: (text: string) => void;
  speak?: (text: string) => Promise<boolean>;
}

function defaultAnnounce(message: string): void {
  try {
    if (typeof AccessibilityInfo?.announceForAccessibility === 'function') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  } catch {
    // Ignore when AccessibilityInfo is absent
  }
}

/**
 * Deterministically evaluates a recognized push-to-talk command (never using AI) and refuses
 * directional vibration on low speech confidence, negations, or ambiguous phrases.
 */
export async function executeVoiceNavigationCommand(
  transcript: string,
  recognitionConfidence = 1.0,
  deps: VoiceCommandDeps = {}
): Promise<VoiceNavigationResult> {
  const announce = deps.announce ?? defaultAnnounce;
  const speak = deps.speak ?? ((text) => speakAccessible(text, { force: false }));
  const playPatternFn = deps.playPattern ?? playEnginePattern;
  const stopHapticsFn = deps.stopHaptics ?? stopPlayback;

  const parsed = parseNavigationInstruction(transcript);

  const hasExplicitLowConfidence =
    Number.isFinite(recognitionConfidence) &&
    recognitionConfidence >= 0 &&
    recognitionConfidence < VOICE_CONFIDENCE_THRESHOLD;

  if (hasExplicitLowConfidence) {
    const message =
      'Low speech recognition confidence. Directional vibration withheld — please repeat clearly.';
    announce(message);
    await speak(message);
    return {
      status: 'low_confidence',
      parsed,
      pattern: null,
      message,
    };
  }

  if (!parsed.isNavigationCue && !parsed.action) {
    const message =
      'Command not recognized as a navigation instruction. Say phrases like "Turn left in 200 meters", "Turn right now", or "Stop".';
    announce(message);
    await speak(message);
    return {
      status: 'unrecognized',
      parsed,
      pattern: null,
      message,
    };
  }

  if (parsed.requiresFallback || !parsed.action) {
    const message = parsed.reason;
    if (parsed.negated) {
      stopHapticsFn('stopped');
    }
    announce(message);
    await speak(message);
    return {
      status: 'safety_fallback',
      parsed,
      pattern: null,
      message,
    };
  }

  const pattern = composeNavigationSignal({
    action: parsed.action,
    timingBand: parsed.timingBand,
    distanceLabel: parsed.distanceLabel ?? undefined,
  });

  if (parsed.action === 'NAV_CANCELLED') {
    stopHapticsFn('stopped');
  }

  const played = await playPatternFn(pattern, {
    source: 'notification',
    priority: pattern.priority,
    isEmergency: false,
  });

  if (!played) {
    const message = 'Navigation command recognized, but vibration is currently paused or muted.';
    announce(message);
    return {
      status: 'muted',
      parsed,
      pattern,
      message,
    };
  }

  const spokenSummary = pattern.description;
  announce(spokenSummary);
  await speak(spokenSummary);

  return {
    status: 'played',
    parsed,
    pattern,
    message: spokenSummary,
  };
}
