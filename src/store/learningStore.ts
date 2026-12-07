import { create } from 'zustand';
import { LearningAnswerRecord } from '@/database/repositories';
import {
  generateAdaptiveDrillQuestions,
  generateCategoryDrillQuestions,
  generateQuizQuestions,
  QuizEvaluationResult,
  QuizQuestion,
  SessionMetrics,
} from '@/features/learning/engine';
import { LearningDifficulty, ValidatedLearningAnswer } from '@/schemas/learning';
import { PatternCategory } from '@/types/haptics';

interface LearningState {
  difficulty: LearningDifficulty;
  sessionKind: 'standard' | 'adaptive' | 'category';
  sessionLabel: string;
  sessionCategories: PatternCategory[];
  sessionPriorityPatternIds: string[];
  sessionQuestionCount: number;
  isAdaptiveDrill: boolean;
  questions: QuizQuestion[];
  currentIndex: number;
  questionStartTimeMs: number;
  questionPlayStartedAtMs: number | null;
  sessionStartTimeMs: number;
  answers: ValidatedLearningAnswer[];
  currentFeedback: QuizEvaluationResult | null;
  lastSessionMetrics: SessionMetrics | null;
  lastSessionId: string | null;
  setDifficulty: (difficulty: LearningDifficulty) => void;
  startNewSession: (difficulty: LearningDifficulty, count?: number) => void;
  startAdaptiveDrillSession: (
    pastAnswers: LearningAnswerRecord[],
    count?: number,
    difficulty?: LearningDifficulty
  ) => void;
  startCategoryDrillSession: (
    categories: PatternCategory[],
    label: string,
    count?: number,
    difficulty?: LearningDifficulty,
    priorityPatternIds?: string[]
  ) => void;
  retryLastSession: (pastAnswers?: LearningAnswerRecord[]) => void;
  markQuestionPlayed: () => void;
  submitAnswer: (answer: ValidatedLearningAnswer, feedback: QuizEvaluationResult) => boolean;
  advanceQuestion: () => boolean;
  completeSession: (sessionId: string, metrics: SessionMetrics) => void;
  resetSession: () => void;
}

export const useLearningStore = create<LearningState>((set, get) => ({
  difficulty: 'beginner',
  sessionKind: 'standard',
  sessionLabel: 'Guided Study',
  sessionCategories: [],
  sessionPriorityPatternIds: [],
  sessionQuestionCount: 6,
  isAdaptiveDrill: false,
  questions: [],
  currentIndex: 0,
  questionStartTimeMs: Date.now(),
  questionPlayStartedAtMs: null,
  sessionStartTimeMs: Date.now(),
  answers: [],
  currentFeedback: null,
  lastSessionMetrics: null,
  lastSessionId: null,

  setDifficulty: (difficulty) => set({ difficulty }),

  startNewSession: (difficulty, count = 6) => {
    const questions = generateQuizQuestions(difficulty, count);
    const now = Date.now();
    const sessionLabel =
      difficulty === 'beginner'
        ? 'Guided Study'
        : difficulty === 'intermediate'
          ? 'Recognition Quiz'
          : 'Advanced Decoding';
    set({
      difficulty,
      sessionKind: 'standard',
      sessionLabel,
      sessionCategories: [],
      sessionPriorityPatternIds: [],
      sessionQuestionCount: questions.length,
      isAdaptiveDrill: false,
      questions,
      currentIndex: 0,
      questionStartTimeMs: now,
      questionPlayStartedAtMs: null,
      sessionStartTimeMs: now,
      answers: [],
      currentFeedback: null,
      lastSessionMetrics: null,
      lastSessionId: null,
    });
  },

  startAdaptiveDrillSession: (pastAnswers, count = 6, difficulty = 'intermediate') => {
    const questions = generateAdaptiveDrillQuestions(pastAnswers, count, difficulty);
    const now = Date.now();
    set({
      difficulty,
      sessionKind: 'adaptive',
      sessionLabel: 'Adaptive Weak Drill',
      sessionCategories: [],
      sessionPriorityPatternIds: [],
      sessionQuestionCount: questions.length,
      isAdaptiveDrill: true,
      questions,
      currentIndex: 0,
      questionStartTimeMs: now,
      questionPlayStartedAtMs: null,
      sessionStartTimeMs: now,
      answers: [],
      currentFeedback: null,
      lastSessionMetrics: null,
      lastSessionId: null,
    });
  },

  startCategoryDrillSession: (
    categories,
    label,
    count = 6,
    difficulty = 'intermediate',
    priorityPatternIds
  ) => {
    const questions = generateCategoryDrillQuestions(
      categories,
      count,
      difficulty,
      Math.random,
      priorityPatternIds
    );
    const now = Date.now();
    set({
      difficulty,
      sessionKind: 'category',
      sessionLabel: label,
      sessionCategories: categories,
      sessionPriorityPatternIds: priorityPatternIds ?? [],
      sessionQuestionCount: questions.length,
      isAdaptiveDrill: false,
      questions,
      currentIndex: 0,
      questionStartTimeMs: now,
      questionPlayStartedAtMs: null,
      sessionStartTimeMs: now,
      answers: [],
      currentFeedback: null,
      lastSessionMetrics: null,
      lastSessionId: null,
    });
  },

  retryLastSession: (pastAnswers = []) => {
    const state = get();
    if (state.sessionKind === 'category' && state.sessionCategories.length > 0) {
      state.startCategoryDrillSession(
        state.sessionCategories,
        state.sessionLabel,
        state.sessionQuestionCount || 6,
        state.difficulty,
        state.sessionPriorityPatternIds.length > 0 ? state.sessionPriorityPatternIds : undefined
      );
      return;
    }
    if (state.sessionKind === 'adaptive' || state.isAdaptiveDrill) {
      state.startAdaptiveDrillSession(
        pastAnswers,
        state.sessionQuestionCount || 6,
        state.difficulty
      );
      return;
    }
    state.startNewSession(state.difficulty, state.sessionQuestionCount || 6);
  },

  markQuestionPlayed: () =>
    set((state) =>
      state.questionPlayStartedAtMs === null ? { questionPlayStartedAtMs: Date.now() } : state
    ),

  submitAnswer: (answer, feedback) => {
    const state = get();
    // Prevent duplicate answer submission for the same question
    if (state.answers.some((a) => a.questionId === answer.questionId)) {
      return false;
    }
    set({
      answers: [...state.answers, answer],
      currentFeedback: feedback,
    });
    return true;
  },

  advanceQuestion: () => {
    const state = get();
    const nextIdx = state.currentIndex + 1;
    if (nextIdx >= state.questions.length) {
      return false;
    }
    set({
      currentIndex: nextIdx,
      currentFeedback: null,
      questionStartTimeMs: Date.now(),
      questionPlayStartedAtMs: null,
    });
    return true;
  },

  completeSession: (lastSessionId, lastSessionMetrics) =>
    set({
      lastSessionId,
      lastSessionMetrics,
    }),

  resetSession: () =>
    set({
      questions: [],
      currentIndex: 0,
      answers: [],
      currentFeedback: null,
    }),
}));
