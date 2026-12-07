import { OFFICIAL_PATTERNS } from '@/constants/patterns';
import {
  DIRECTION_LABELS,
  EVENT_METADATA,
  URGENCY_LABELS,
} from '@/features/haptics/codebook/v1';
import { LearningAnswerRecord, LearningSessionSummary } from '@/database/repositories';
import { LearningDifficulty } from '@/schemas/learning';
import {
  Direction,
  EventType,
  LibraryPattern,
  PatternCategory,
  Urgency,
} from '@/types/haptics';

export interface QuizQuestion {
  questionId: string;
  mode: LearningDifficulty;
  pattern: LibraryPattern;
  /** Multiple choice labels (used in intermediate, also helpful in beginner check). */
  options: string[];
  correctAnswer: string;
  /** Used in advanced multi-field evaluation. */
  expectedFields: {
    eventType: EventType;
    direction: Direction;
    urgency: Urgency;
  };
}

export interface QuizEvaluationResult {
  isCorrect: boolean;
  selectedLabel: string;
  correctLabel: string;
  explanation: string;
}

export interface SessionMetrics {
  totalQuestions: number;
  correctAnswers: number;
  incorrectAnswers: number;
  accuracy: number;
  averageResponseTimeMs: number;
  strongestCategory: PatternCategory | null;
  weakestCategory: PatternCategory | null;
  improvementDelta: number | null;
}

export interface OverallLearningAnalytics {
  totalSessions: number;
  masteredPatternIds: string[];
  overallAccuracy: number;
  averageResponseTimeMs: number;
  confusedPatterns: { patternId: string; patternName: string; missCount: number }[];
}

export interface PerPatternStats {
  patternId: string;
  patternName: string;
  category: PatternCategory;
  attempts: number;
  correctCount: number;
  missCount: number;
  accuracyPct: number;
  averageResponseTimeMs: number;
  weaknessScore: number;
}

function shuffleArray<T>(items: T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function generateQuizQuestions(
  difficulty: LearningDifficulty,
  count = 6,
  rng: () => number = Math.random
): QuizQuestion[] {
  const pool = shuffleArray(OFFICIAL_PATTERNS, rng);
  const selected = pool.slice(0, Math.min(count, pool.length));

  return selected.map((pattern, index) => {
    const distractors = shuffleArray(
      OFFICIAL_PATTERNS.filter((p) => p.id !== pattern.id),
      rng
    )
      .slice(0, 3)
      .map((p) => p.name);

    const options = shuffleArray([pattern.name, ...distractors], rng);

    return {
      questionId: `q_${difficulty}_${index + 1}_${pattern.id}`,
      mode: difficulty,
      pattern,
      options,
      correctAnswer: pattern.name,
      expectedFields: {
        eventType: pattern.semantic.eventType,
        direction: pattern.semantic.direction,
        urgency: pattern.semantic.urgency,
      },
    };
  });
}

export function evaluateIntermediateAnswer(
  question: QuizQuestion,
  selectedOption: string
): QuizEvaluationResult {
  const isCorrect = selectedOption === question.correctAnswer;
  return {
    isCorrect,
    selectedLabel: selectedOption,
    correctLabel: question.correctAnswer,
    explanation: `${question.pattern.meaning} (${question.pattern.pulseSequenceText})`,
  };
}

export function evaluateAdvancedAnswer(
  question: QuizQuestion,
  selectedFields: { eventType: EventType; direction: Direction; urgency: Urgency }
): QuizEvaluationResult {
  const expected = question.expectedFields;
  const eventMatch = selectedFields.eventType === expected.eventType;
  const dirMatch = selectedFields.direction === expected.direction;
  const urgencyMatch = selectedFields.urgency === expected.urgency;
  const isCorrect = eventMatch && dirMatch && urgencyMatch;

  const selectedLabel = `${EVENT_METADATA[selectedFields.eventType].label} · ${DIRECTION_LABELS[selectedFields.direction]} · ${URGENCY_LABELS[selectedFields.urgency]}`;
  const correctLabel = `${EVENT_METADATA[expected.eventType].label} · ${DIRECTION_LABELS[expected.direction]} · ${URGENCY_LABELS[expected.urgency]}`;

  const mismatches: string[] = [];
  if (!eventMatch) mismatches.push(`Event was ${EVENT_METADATA[expected.eventType].label}`);
  if (!dirMatch) mismatches.push(`Direction was ${DIRECTION_LABELS[expected.direction]}`);
  if (!urgencyMatch) mismatches.push(`Urgency was ${URGENCY_LABELS[expected.urgency]}`);

  const explanation = isCorrect
    ? `Exact multi-field match! ${question.pattern.pulseSequenceText}.`
    : `${mismatches.join(', ')}. ${question.pattern.meaning}`;

  return {
    isCorrect,
    selectedLabel,
    correctLabel,
    explanation,
  };
}

export function computeSessionMetrics(
  answers: {
    category: PatternCategory;
    isCorrect: boolean;
    responseTimeMs: number;
  }[],
  previousSessions: Pick<LearningSessionSummary, 'accuracy'>[] = []
): SessionMetrics {
  const totalQuestions = answers.length;
  if (totalQuestions === 0) {
    return {
      totalQuestions: 0,
      correctAnswers: 0,
      incorrectAnswers: 0,
      accuracy: 0,
      averageResponseTimeMs: 0,
      strongestCategory: null,
      weakestCategory: null,
      improvementDelta: null,
    };
  }

  const correctAnswers = answers.filter((a) => a.isCorrect).length;
  const incorrectAnswers = totalQuestions - correctAnswers;
  const accuracy = Number(((correctAnswers / totalQuestions) * 100).toFixed(1));
  const totalTime = answers.reduce((sum, a) => sum + Math.max(0, a.responseTimeMs), 0);
  const averageResponseTimeMs = Math.round(totalTime / totalQuestions);

  const byCategory = new Map<PatternCategory, { correct: number; total: number }>();
  for (const ans of answers) {
    const stats = byCategory.get(ans.category) ?? { correct: 0, total: 0 };
    stats.total += 1;
    if (ans.isCorrect) stats.correct += 1;
    byCategory.set(ans.category, stats);
  }

  let strongestCategory: PatternCategory | null = null;
  let strongestRate = -1;
  let weakestCategory: PatternCategory | null = null;
  let weakestRate = 2;

  for (const [cat, stats] of byCategory.entries()) {
    const rate = stats.correct / stats.total;
    if (rate > strongestRate) {
      strongestRate = rate;
      strongestCategory = cat;
    }
    if (rate < weakestRate) {
      weakestRate = rate;
      weakestCategory = cat;
    }
  }

  // Only set weakestCategory when there's an actual miss or >1 category
  if (incorrectAnswers === 0 && byCategory.size <= 1) {
    weakestCategory = null;
  }

  const improvementDelta =
    previousSessions.length > 0
      ? Number((accuracy - previousSessions[0].accuracy).toFixed(1))
      : null;

  return {
    totalQuestions,
    correctAnswers,
    incorrectAnswers,
    accuracy,
    averageResponseTimeMs,
    strongestCategory,
    weakestCategory,
    improvementDelta,
  };
}

export function computeOverallAnalytics(
  sessions: LearningSessionSummary[],
  answers: LearningAnswerRecord[]
): OverallLearningAnalytics {
  const masteredSet = new Set<string>();
  const missCounts = new Map<string, number>();

  for (const ans of answers) {
    if (ans.isCorrect) {
      masteredSet.add(ans.patternId);
    } else {
      missCounts.set(ans.patternId, (missCounts.get(ans.patternId) ?? 0) + 1);
    }
  }

  const totalQuestions = sessions.reduce((s, x) => s + x.totalQuestions, 0);
  const totalCorrect = sessions.reduce((s, x) => s + x.correctAnswers, 0);
  const overallAccuracy =
    totalQuestions > 0 ? Number(((totalCorrect / totalQuestions) * 100).toFixed(1)) : 0;
  const averageResponseTimeMs =
    answers.length > 0
      ? Math.round(
          answers.reduce((sum, a) => sum + Math.max(0, a.responseTimeMs), 0) / answers.length
        )
      : 0;

  const confusedPatterns = Array.from(missCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([patternId, missCount]) => ({
      patternId,
      patternName: OFFICIAL_PATTERNS.find((p) => p.id === patternId)?.name ?? patternId,
      missCount,
    }));

  return {
    totalSessions: sessions.length,
    masteredPatternIds: Array.from(masteredSet),
    overallAccuracy,
    averageResponseTimeMs,
    confusedPatterns,
  };
}

/**
 * Computes per-pattern mastery, accuracy, response time, and weakness priority
 * strictly from recorded historical SQLite quiz/drill answers.
 */
export function computePerPatternStats(answers: LearningAnswerRecord[]): PerPatternStats[] {
  const byPattern = new Map<
    string,
    {
      patternName: string;
      category: PatternCategory;
      attempts: number;
      correctCount: number;
      missCount: number;
      totalTimeMs: number;
    }
  >();

  for (const ans of answers) {
    const def = OFFICIAL_PATTERNS.find((p) => p.id === ans.patternId);
    if (!def) continue;
    const entry = byPattern.get(ans.patternId) ?? {
      patternName: def.name,
      category: def.category,
      attempts: 0,
      correctCount: 0,
      missCount: 0,
      totalTimeMs: 0,
    };
    entry.attempts += 1;
    if (ans.isCorrect) entry.correctCount += 1;
    else entry.missCount += 1;
    entry.totalTimeMs += Math.max(0, ans.responseTimeMs);
    byPattern.set(ans.patternId, entry);
  }

  return Array.from(byPattern.entries())
    .map(([patternId, s]) => {
      const accuracyPct = s.attempts > 0 ? Math.round((s.correctCount / s.attempts) * 100) : 0;
      const averageResponseTimeMs =
        s.attempts > 0 ? Math.round(s.totalTimeMs / s.attempts) : 0;
      const latencyPenalty = Math.min(25, Math.max(0, (averageResponseTimeMs - 3000) / 300));
      const missRate = s.attempts > 0 ? (s.missCount / s.attempts) * 100 : 0;
      const weaknessScore = Number(
        (missRate * 1.4 + s.missCount * 15 + latencyPenalty).toFixed(1)
      );

      return {
        patternId,
        patternName: s.patternName,
        category: s.category,
        attempts: s.attempts,
        correctCount: s.correctCount,
        missCount: s.missCount,
        accuracyPct,
        averageResponseTimeMs,
        weaknessScore,
      };
    })
    .sort((a, b) => b.weaknessScore - a.weaknessScore || a.accuracyPct - b.accuracyPct);
}

export function selectWeakPatterns(
  answers: LearningAnswerRecord[],
  limit = 6
): PerPatternStats[] {
  return computePerPatternStats(answers)
    .filter((stat) => stat.missCount > 0 || stat.accuracyPct < 80 || stat.averageResponseTimeMs > 4500)
    .slice(0, limit);
}

function buildQuestionFromPattern(
  pattern: LibraryPattern,
  difficulty: LearningDifficulty,
  index: number,
  prefix: string,
  rng: () => number
): QuizQuestion {
  // Prefer same-category distractors first so learners practice real tactile discrimination
  const sameCategory = shuffleArray(
    OFFICIAL_PATTERNS.filter((p) => p.id !== pattern.id && p.category === pattern.category),
    rng
  );
  const otherCategory = shuffleArray(
    OFFICIAL_PATTERNS.filter((p) => p.id !== pattern.id && p.category !== pattern.category),
    rng
  );
  const distractors = [...sameCategory, ...otherCategory]
    .slice(0, 3)
    .map((p) => p.name);

  return {
    questionId: `q_${prefix}_${difficulty}_${index + 1}_${pattern.id}`,
    mode: difficulty,
    pattern,
    options: shuffleArray([pattern.name, ...distractors], rng),
    correctAnswer: pattern.name,
    expectedFields: {
      eventType: pattern.semantic.eventType,
      direction: pattern.semantic.direction,
      urgency: pattern.semantic.urgency,
    },
  };
}

/**
 * Generates targeted tactile recognition exercises prioritizing weak/slow patterns
 * from past answers, then filling remaining slots with unpracticed patterns cleanly.
 */
export function generateAdaptiveDrillQuestions(
  answers: LearningAnswerRecord[],
  count = 6,
  difficulty: LearningDifficulty = 'intermediate',
  rng: () => number = Math.random
): QuizQuestion[] {
  const weakStats = selectWeakPatterns(answers, count);
  const attemptedIds = new Set(answers.map((a) => a.patternId));

  const selectedPatterns: LibraryPattern[] = [];
  const usedIds = new Set<string>();

  for (const stat of weakStats) {
    if (selectedPatterns.length >= count) break;
    const pat = OFFICIAL_PATTERNS.find((p) => p.id === stat.patternId);
    if (pat && !usedIds.has(pat.id)) {
      selectedPatterns.push(pat);
      usedIds.add(pat.id);
    }
  }

  const unpracticed = shuffleArray(
    OFFICIAL_PATTERNS.filter((p) => !attemptedIds.has(p.id) && !usedIds.has(p.id)),
    rng
  );
  for (const pat of unpracticed) {
    if (selectedPatterns.length >= count) break;
    selectedPatterns.push(pat);
    usedIds.add(pat.id);
  }

  const remaining = shuffleArray(
    OFFICIAL_PATTERNS.filter((p) => !usedIds.has(p.id)),
    rng
  );
  for (const pat of remaining) {
    if (selectedPatterns.length >= count) break;
    selectedPatterns.push(pat);
    usedIds.add(pat.id);
  }

  return selectedPatterns.map((pattern, index) =>
    buildQuestionFromPattern(pattern, difficulty, index, 'adaptive', rng)
  );
}

export function generateCategoryDrillQuestions(
  categories: PatternCategory[],
  count = 6,
  difficulty: LearningDifficulty = 'intermediate',
  rng: () => number = Math.random,
  priorityPatternIds?: string[]
): QuizQuestion[] {
  const categoryMatches = OFFICIAL_PATTERNS.filter((p) => categories.includes(p.category));
  let matching: LibraryPattern[];

  if (priorityPatternIds && priorityPatternIds.length > 0) {
    const prioritySet = new Set(priorityPatternIds);
    const prioritized = shuffleArray(
      categoryMatches.filter((p) => prioritySet.has(p.id)),
      rng
    );
    const remainingCategory = shuffleArray(
      categoryMatches.filter((p) => !prioritySet.has(p.id)),
      rng
    );
    matching = [...prioritized, ...remainingCategory];
  } else {
    matching = shuffleArray(categoryMatches, rng);
  }

  // Never dilute a focused category drill with unrelated categories once matches exist
  const selected =
    matching.length > 0
      ? matching.slice(0, Math.min(count, matching.length))
      : shuffleArray(OFFICIAL_PATTERNS, rng).slice(0, Math.min(count, OFFICIAL_PATTERNS.length));

  return selected.map((pattern, index) =>
    buildQuestionFromPattern(pattern, difficulty, index, 'cat', rng)
  );
}
