import {
  calculateTotalDurationMs,
  formatPulseSequenceText,
} from '@/features/haptics/engine/validator';
import {
  LearningDifficulty,
  LessonProgressRecord,
  LessonProgressStatus,
  ValidatedLearningSession,
} from '@/schemas/learning';
import { PatternSegmentsSchema } from '@/schemas/pattern';
import {
  NotificationCategory,
  NotificationDeliveryStatus,
  NotificationEventRecord,
} from '@/schemas/notification';
import {
  Direction,
  Distance,
  EventType,
  HapticSegment,
  LibraryPattern,
  PatternCategory,
  StandardSignalId,
  Urgency,
} from '@/types/haptics';
import { generateUuid } from '@/utils/uuid';
import { getDatabase } from './client';

export interface TranslationHistoryRecord {
  id: string;
  originalMessage: string;
  eventType: EventType;
  direction: Direction;
  urgency: Urgency;
  distance: Distance;
  confidence: number | null;
  patternId: string;
  codebookVersion: string;
  createdAt: string;
  syncStatus: 'pending' | 'synced';
}

export interface LearningSessionSummary {
  id: string;
  difficulty: LearningDifficulty;
  totalQuestions: number;
  correctAnswers: number;
  incorrectAnswers: number;
  accuracy: number;
  durationSeconds: number;
  createdAt: string;
  syncStatus: 'pending' | 'synced';
}

export interface LearningAnswerRecord {
  id: string;
  sessionId: string;
  patternId: string;
  category: PatternCategory;
  selectedAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  responseTimeMs: number;
  createdAt: string;
}

export interface SyncTombstone {
  id: string;
  entityType: 'history' | 'custom_pattern' | 'favorite';
  entityId: string;
  createdAt: string;
}

export const historyRepository = {
  async list(limit = 100): Promise<TranslationHistoryRecord[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
      id: string;
      original_message: string;
      event_type: EventType;
      direction: Direction;
      urgency: Urgency;
      distance: Distance;
      confidence: number | null;
      pattern_id: string;
      codebook_version: string;
      created_at: string;
      sync_status: 'pending' | 'synced';
    }>(
      `SELECT * FROM local_translation_history ORDER BY created_at DESC LIMIT ?`,
      [limit]
    );
    return rows.map((r) => ({
      id: r.id,
      originalMessage: r.original_message,
      eventType: r.event_type,
      direction: r.direction,
      urgency: r.urgency,
      distance: r.distance,
      confidence: r.confidence,
      patternId: r.pattern_id,
      codebookVersion: r.codebook_version,
      createdAt: r.created_at,
      syncStatus: r.sync_status,
    }));
  },

  async add(entry: Omit<TranslationHistoryRecord, 'id' | 'createdAt' | 'syncStatus'>): Promise<TranslationHistoryRecord> {
    const db = await getDatabase();
    const id = generateUuid();
    const createdAt = new Date().toISOString();
    await db.runAsync(
      `INSERT INTO local_translation_history
       (id, original_message, event_type, direction, urgency, distance, confidence, pattern_id, codebook_version, created_at, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        id,
        entry.originalMessage,
        entry.eventType,
        entry.direction,
        entry.urgency,
        entry.distance,
        entry.confidence,
        entry.patternId,
        entry.codebookVersion,
        createdAt,
      ]
    );
    return { ...entry, id, createdAt, syncStatus: 'pending' };
  },

  async upsertSynced(entries: Omit<TranslationHistoryRecord, 'syncStatus'>[]): Promise<void> {
    if (entries.length === 0) return;
    const db = await getDatabase();
    for (const e of entries) {
      await db.runAsync(
        `INSERT OR REPLACE INTO local_translation_history
         (id, original_message, event_type, direction, urgency, distance, confidence, pattern_id, codebook_version, created_at, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')`,
        [
          e.id,
          e.originalMessage,
          e.eventType,
          e.direction,
          e.urgency,
          e.distance,
          e.confidence,
          e.patternId,
          e.codebookVersion,
          e.createdAt,
        ]
      );
    }
  },

  async remove(id: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(`DELETE FROM local_translation_history WHERE id = ?`, [id]);
    await db.runAsync(
      `INSERT INTO sync_tombstones (id, entity_type, entity_id, created_at) VALUES (?, 'history', ?, ?)`,
      [generateUuid(), id, new Date().toISOString()]
    );
  },

  async clearAll(): Promise<void> {
    const db = await getDatabase();
    const existing = await db.getAllAsync<{ id: string }>(`SELECT id FROM local_translation_history`);
    await db.runAsync(`DELETE FROM local_translation_history`);
    const now = new Date().toISOString();
    for (const row of existing) {
      await db.runAsync(
        `INSERT INTO sync_tombstones (id, entity_type, entity_id, created_at) VALUES (?, 'history', ?, ?)`,
        [generateUuid(), row.id, now]
      );
    }
  },

  async markSynced(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await getDatabase();
    const placeholders = ids.map(() => '?').join(',');
    await db.runAsync(
      `UPDATE local_translation_history SET sync_status = 'synced' WHERE id IN (${placeholders})`,
      ids
    );
  },
};

export const customPatternsRepository = {
  async list(): Promise<LibraryPattern[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
      id: string;
      name: string;
      description: string;
      category: PatternCategory;
      segments_json: string;
      total_duration_ms: number;
      created_at: string;
      updated_at: string;
    }>(`SELECT * FROM local_custom_patterns ORDER BY updated_at DESC`);

    const patterns: LibraryPattern[] = [];
    for (const r of rows) {
      try {
        const parsedJson = JSON.parse(r.segments_json);
        const validated = PatternSegmentsSchema.safeParse(parsedJson);
        if (!validated.success) continue;
        const segments = validated.data;
        patterns.push({
          id: r.id,
          name: r.name,
          category: r.category,
          meaning: r.description,
          description: r.description,
          semantic: {
            eventType: 'notification',
            direction: 'none',
            urgency: 'normal',
            distance: 'unknown',
          },
          codebookVersion: 'custom',
          segments,
          totalDurationMs: calculateTotalDurationMs(segments),
          pulseSequenceText: formatPulseSequenceText(segments),
          isCustom: true,
          iconName: 'tune',
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        });
      } catch {
        // Skip malformed row safely
      }
    }
    return patterns;
  },

  async getById(id: string): Promise<LibraryPattern | null> {
    const all = await this.list();
    return all.find((p) => p.id === id) ?? null;
  },

  async save(input: {
    id?: string;
    name: string;
    description: string;
    category: PatternCategory;
    segments: HapticSegment[];
  }): Promise<LibraryPattern> {
    const db = await getDatabase();
    const id = input.id ?? generateUuid();
    const now = new Date().toISOString();
    const existing = await db.getFirstAsync<{ created_at: string }>(
      `SELECT created_at FROM local_custom_patterns WHERE id = ?`,
      [id]
    );
    const createdAt = existing?.created_at ?? now;
    const totalDurationMs = calculateTotalDurationMs(input.segments);

    await db.runAsync(
      `INSERT OR REPLACE INTO local_custom_patterns
       (id, name, description, category, segments_json, total_duration_ms, created_at, updated_at, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        id,
        input.name,
        input.description,
        input.category,
        JSON.stringify(input.segments),
        totalDurationMs,
        createdAt,
        now,
      ]
    );
    await db.runAsync(
      `DELETE FROM sync_tombstones WHERE entity_type = 'custom_pattern' AND entity_id = ?`,
      [id]
    );

    return {
      id,
      name: input.name,
      category: input.category,
      meaning: input.description,
      description: input.description,
      semantic: {
        eventType: 'notification',
        direction: 'none',
        urgency: 'normal',
        distance: 'unknown',
      },
      codebookVersion: 'custom',
      segments: input.segments,
      totalDurationMs,
      pulseSequenceText: formatPulseSequenceText(input.segments),
      isCustom: true,
      iconName: 'tune',
      createdAt,
      updatedAt: now,
    };
  },

  async upsertSynced(patterns: {
    id: string;
    name: string;
    description: string;
    category: PatternCategory;
    segments: HapticSegment[];
    totalDurationMs: number;
    createdAt: string;
    updatedAt: string;
  }[]): Promise<void> {
    if (patterns.length === 0) return;
    const db = await getDatabase();
    for (const p of patterns) {
      await db.runAsync(
        `INSERT OR REPLACE INTO local_custom_patterns
         (id, name, description, category, segments_json, total_duration_ms, created_at, updated_at, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'synced')`,
        [
          p.id,
          p.name,
          p.description,
          p.category,
          JSON.stringify(p.segments),
          p.totalDurationMs,
          p.createdAt,
          p.updatedAt,
        ]
      );
    }
  },

  async remove(id: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(`DELETE FROM local_custom_patterns WHERE id = ?`, [id]);
    await db.runAsync(
      `INSERT INTO sync_tombstones (id, entity_type, entity_id, created_at) VALUES (?, 'custom_pattern', ?, ?)`,
      [generateUuid(), id, new Date().toISOString()]
    );
  },

  async listPending(): Promise<{
    id: string;
    name: string;
    description: string;
    category: PatternCategory;
    segments: HapticSegment[];
    totalDurationMs: number;
    createdAt: string;
    updatedAt: string;
  }[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
      id: string;
      name: string;
      description: string;
      category: PatternCategory;
      segments_json: string;
      total_duration_ms: number;
      created_at: string;
      updated_at: string;
    }>(`SELECT * FROM local_custom_patterns WHERE sync_status = 'pending'`);

    return rows
      .map((r) => {
        try {
          const parsed = PatternSegmentsSchema.safeParse(JSON.parse(r.segments_json));
          if (!parsed.success) return null;
          return {
            id: r.id,
            name: r.name,
            description: r.description,
            category: r.category,
            segments: parsed.data,
            totalDurationMs: r.total_duration_ms,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
          };
        } catch {
          return null;
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  },

  async markSynced(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await getDatabase();
    const placeholders = ids.map(() => '?').join(',');
    await db.runAsync(
      `UPDATE local_custom_patterns SET sync_status = 'synced' WHERE id IN (${placeholders})`,
      ids
    );
  },
};

export const favoritesRepository = {
  async list(): Promise<{ patternId: string; createdAt: string; syncStatus: 'pending' | 'synced' }[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
      pattern_id: string;
      created_at: string;
      sync_status: 'pending' | 'synced';
    }>(`SELECT * FROM local_favorites ORDER BY created_at DESC`);
    return rows.map((r) => ({
      patternId: r.pattern_id,
      createdAt: r.created_at,
      syncStatus: r.sync_status,
    }));
  },

  async toggle(patternId: string): Promise<boolean> {
    const db = await getDatabase();
    const existing = await db.getFirstAsync<{ pattern_id: string }>(
      `SELECT pattern_id FROM local_favorites WHERE pattern_id = ?`,
      [patternId]
    );
    if (existing) {
      await db.runAsync(`DELETE FROM local_favorites WHERE pattern_id = ?`, [patternId]);
      await db.runAsync(
        `INSERT INTO sync_tombstones (id, entity_type, entity_id, created_at) VALUES (?, 'favorite', ?, ?)`,
        [generateUuid(), patternId, new Date().toISOString()]
      );
      return false;
    }
    await db.runAsync(
      `INSERT INTO local_favorites (pattern_id, created_at, sync_status) VALUES (?, ?, 'pending')`,
      [patternId, new Date().toISOString()]
    );
    await db.runAsync(
      `DELETE FROM sync_tombstones WHERE entity_type = 'favorite' AND entity_id = ?`,
      [patternId]
    );
    return true;
  },

  async upsertSynced(items: { patternId: string; createdAt: string }[]): Promise<void> {
    const db = await getDatabase();
    for (const item of items) {
      await db.runAsync(
        `INSERT OR IGNORE INTO local_favorites (pattern_id, created_at, sync_status) VALUES (?, ?, 'synced')`,
        [item.patternId, item.createdAt]
      );
    }
  },

  async markSynced(patternIds: string[]): Promise<void> {
    if (patternIds.length === 0) return;
    const db = await getDatabase();
    const placeholders = patternIds.map(() => '?').join(',');
    await db.runAsync(
      `UPDATE local_favorites SET sync_status = 'synced' WHERE pattern_id IN (${placeholders})`,
      patternIds
    );
  },
};

export const learningRepository = {
  async saveSession(session: ValidatedLearningSession): Promise<LearningSessionSummary> {
    const db = await getDatabase();
    const createdAt = new Date().toISOString();

    await db.runAsync(
      `INSERT OR REPLACE INTO local_learning_sessions
       (id, difficulty, total_questions, correct_answers, incorrect_answers, accuracy, duration_seconds, created_at, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        session.id,
        session.difficulty,
        session.totalQuestions,
        session.correctAnswers,
        session.incorrectAnswers,
        session.accuracy,
        session.durationSeconds,
        createdAt,
      ]
    );

    for (const ans of session.answers) {
      await db.runAsync(
        `INSERT INTO local_learning_answers
         (id, session_id, pattern_id, category, selected_answer, correct_answer, is_correct, response_time_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          generateUuid(),
          session.id,
          ans.patternId,
          ans.category,
          ans.selectedAnswer,
          ans.correctAnswer,
          ans.isCorrect ? 1 : 0,
          ans.responseTimeMs,
          createdAt,
        ]
      );
    }

    return {
      id: session.id,
      difficulty: session.difficulty,
      totalQuestions: session.totalQuestions,
      correctAnswers: session.correctAnswers,
      incorrectAnswers: session.incorrectAnswers,
      accuracy: session.accuracy,
      durationSeconds: session.durationSeconds,
      createdAt,
      syncStatus: 'pending',
    };
  },

  async listSessions(limit = 50): Promise<LearningSessionSummary[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
      id: string;
      difficulty: LearningDifficulty;
      total_questions: number;
      correct_answers: number;
      incorrect_answers: number;
      accuracy: number;
      duration_seconds: number;
      created_at: string;
      sync_status: 'pending' | 'synced';
    }>(`SELECT * FROM local_learning_sessions ORDER BY created_at DESC LIMIT ?`, [limit]);

    return rows.map((r) => ({
      id: r.id,
      difficulty: r.difficulty,
      totalQuestions: r.total_questions,
      correctAnswers: r.correct_answers,
      incorrectAnswers: r.incorrect_answers,
      accuracy: r.accuracy,
      durationSeconds: r.duration_seconds,
      createdAt: r.created_at,
      syncStatus: r.sync_status,
    }));
  },

  async listAnswers(sessionId?: string): Promise<LearningAnswerRecord[]> {
    const db = await getDatabase();
    const rows = sessionId
      ? await db.getAllAsync<{
          id: string;
          session_id: string;
          pattern_id: string;
          category: PatternCategory;
          selected_answer: string;
          correct_answer: string;
          is_correct: number;
          response_time_ms: number;
          created_at: string;
        }>(`SELECT * FROM local_learning_answers WHERE session_id = ? ORDER BY created_at ASC`, [
          sessionId,
        ])
      : await db.getAllAsync<{
          id: string;
          session_id: string;
          pattern_id: string;
          category: PatternCategory;
          selected_answer: string;
          correct_answer: string;
          is_correct: number;
          response_time_ms: number;
          created_at: string;
        }>(`SELECT * FROM local_learning_answers ORDER BY created_at DESC LIMIT 300`);

    return rows.map((r) => ({
      id: r.id,
      sessionId: r.session_id,
      patternId: r.pattern_id,
      category: r.category,
      selectedAnswer: r.selected_answer,
      correctAnswer: r.correct_answer,
      isCorrect: r.is_correct === 1,
      responseTimeMs: r.response_time_ms,
      createdAt: r.created_at,
    }));
  },

  async markSessionSynced(id: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(`UPDATE local_learning_sessions SET sync_status = 'synced' WHERE id = ?`, [id]);
  },
};

export const tombstoneRepository = {
  async list(): Promise<SyncTombstone[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
      id: string;
      entity_type: 'history' | 'custom_pattern' | 'favorite';
      entity_id: string;
      created_at: string;
    }>(`SELECT * FROM sync_tombstones`);
    return rows.map((r) => ({
      id: r.id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      createdAt: r.created_at,
    }));
  },

  async removeByIds(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await getDatabase();
    const placeholders = ids.map(() => '?').join(',');
    await db.runAsync(`DELETE FROM sync_tombstones WHERE id IN (${placeholders})`, ids);
  },

  async clearAll(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(`DELETE FROM sync_tombstones`);
  },
};

export async function clearAllLocalUserData(): Promise<void> {
  const db = await getDatabase();
  await db.execAsync(`
    DELETE FROM local_translation_history;
    DELETE FROM local_custom_patterns;
    DELETE FROM local_favorites;
    DELETE FROM local_learning_answers;
    DELETE FROM local_learning_sessions;
    DELETE FROM sync_tombstones;
    DELETE FROM local_notification_events;
    DELETE FROM local_lesson_progress;
  `);
}

export const notificationRepository = {
  async list(limit = 100): Promise<NotificationEventRecord[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
      id: string;
      notification_key: string;
      package_name: string;
      app_name: string;
      title: string;
      body_preview: string;
      category: NotificationCategory;
      signal_id: StandardSignalId | null;
      confidence: number;
      delivery_status: NotificationDeliveryStatus;
      accessible_summary: string;
      received_at: string;
    }>(`SELECT * FROM local_notification_events ORDER BY received_at DESC LIMIT ?`, [limit]);

    return rows.map((r) => ({
      id: r.id,
      notificationKey: r.notification_key,
      packageName: r.package_name,
      appName: r.app_name,
      title: r.title,
      bodyPreview: r.body_preview,
      category: r.category,
      signalId: r.signal_id,
      confidence: r.confidence,
      deliveryStatus: r.delivery_status,
      accessibleSummary: r.accessible_summary,
      receivedAt: r.received_at,
    }));
  },

  async add(
    entry: Omit<NotificationEventRecord, 'id' | 'receivedAt'> & { receivedAt?: string }
  ): Promise<NotificationEventRecord> {
    const db = await getDatabase();
    const id = generateUuid();
    const receivedAt = entry.receivedAt ?? new Date().toISOString();
    await db.runAsync(
      `INSERT INTO local_notification_events
       (id, notification_key, package_name, app_name, title, body_preview, category, signal_id, confidence, delivery_status, accessible_summary, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        entry.notificationKey,
        entry.packageName,
        entry.appName,
        entry.title,
        entry.bodyPreview,
        entry.category,
        entry.signalId,
        entry.confidence,
        entry.deliveryStatus,
        entry.accessibleSummary,
        receivedAt,
      ]
    );
    return {
      ...entry,
      id,
      receivedAt,
    };
  },

  async markDismissedByKey(notificationKey: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      `UPDATE local_notification_events SET delivery_status = 'dismissed' WHERE notification_key = ? AND delivery_status != 'dismissed'`,
      [notificationKey]
    );
  },

  async updateDeliveryStatusById(
    id: string,
    deliveryStatus: NotificationDeliveryStatus
  ): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      `UPDATE local_notification_events SET delivery_status = ? WHERE id = ?`,
      [deliveryStatus, id]
    );
  },

  async pruneExcess(maxCount = 250): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      `DELETE FROM local_notification_events WHERE id NOT IN (SELECT id FROM local_notification_events ORDER BY received_at DESC LIMIT ?)`,
      [maxCount]
    );
  },

  async clearAll(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(`DELETE FROM local_notification_events`);
  },
};

export const lessonProgressRepository = {
  async listAll(): Promise<LessonProgressRecord[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
      lesson_id: string;
      level_id: string;
      status: LessonProgressStatus;
      best_score: number;
      attempts: number;
      completed_at: string | null;
      updated_at: string;
    }>(`SELECT * FROM local_lesson_progress ORDER BY updated_at DESC`);

    return rows.map((r) => ({
      lessonId: r.lesson_id,
      levelId: r.level_id,
      status: r.status,
      bestScore: r.best_score,
      attempts: r.attempts,
      completedAt: r.completed_at,
      updatedAt: r.updated_at,
    }));
  },

  async recordAttempt(input: {
    lessonId: string;
    levelId: string;
    passed: boolean;
    score?: number;
  }): Promise<LessonProgressRecord> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const score = Math.max(0, Math.min(100, Math.round(input.score ?? (input.passed ? 100 : 50))));

    const existing = await db.getFirstAsync<{
      lesson_id: string;
      status: LessonProgressStatus;
      best_score: number;
      attempts: number;
      completed_at: string | null;
    }>(`SELECT * FROM local_lesson_progress WHERE lesson_id = ?`, [input.lessonId]);

    const nextAttempts = (existing?.attempts ?? 0) + 1;
    const nextBestScore = Math.max(existing?.best_score ?? 0, score);
    const nextStatus: LessonProgressStatus =
      existing?.status === 'completed' || input.passed ? 'completed' : 'in_progress';
    const nextCompletedAt =
      existing?.completed_at ?? (input.passed ? now : null);

    await db.runAsync(
      `INSERT OR REPLACE INTO local_lesson_progress
       (lesson_id, level_id, status, best_score, attempts, completed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        input.lessonId,
        input.levelId,
        nextStatus,
        nextBestScore,
        nextAttempts,
        nextCompletedAt,
        now,
      ]
    );

    return {
      lessonId: input.lessonId,
      levelId: input.levelId,
      status: nextStatus,
      bestScore: nextBestScore,
      attempts: nextAttempts,
      completedAt: nextCompletedAt,
      updatedAt: now,
    };
  },

  async clearAll(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(`DELETE FROM local_lesson_progress`);
  },
};
