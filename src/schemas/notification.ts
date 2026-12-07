import { z } from 'zod';
import { STANDARD_SIGNAL_IDS } from '@/types/haptics';

export const NAVIGATION_ACTION_IDS = [
  'LEFT',
  'RIGHT',
  'STRAIGHT',
  'KEEP_LEFT',
  'KEEP_RIGHT',
  'TURN_AROUND',
  'STOP',
  'ARRIVAL',
  'REROUTING',
  'NAV_CANCELLED',
] as const;

export type NavigationActionId = (typeof NAVIGATION_ACTION_IDS)[number];

export const NAVIGATION_TIMING_BANDS = ['immediate', 'upcoming', 'far', 'none'] as const;

export type NavigationTimingBand = (typeof NAVIGATION_TIMING_BANDS)[number];

export const ParsedNavigationInstructionSchema = z.object({
  isNavigationCue: z.boolean(),
  negated: z.boolean(),
  ambiguous: z.boolean(),
  requiresFallback: z.boolean(),
  action: z.enum(NAVIGATION_ACTION_IDS).nullable(),
  timingBand: z.enum(NAVIGATION_TIMING_BANDS),
  distanceMeters: z.number().nonnegative().nullable(),
  distanceLabel: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  reason: z.string().min(1),
  normalizedText: z.string(),
  recommendedTtlMs: z.number().int().positive(),
});

export type ParsedNavigationInstruction = z.infer<typeof ParsedNavigationInstructionSchema>;

export const NOTIFICATION_CATEGORIES = [
  'navigation',
  'emergency',
  'incoming_call',
  'missed_call',
  'otp',
  'payment',
  'delivery',
  'important_message',
  'message',
  'reminder',
  'social',
  'app_update',
  'app_alert',
  'general',
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_DELIVERY_STATUSES = [
  'played',
  'queued',
  'muted_quiet_hours',
  'muted_settings',
  'fallback_uncertain',
  'suppressed_noise',
  'deduplicated',
  'dismissed',
  'handled_in_background',
] as const;

export type NotificationDeliveryStatus = (typeof NOTIFICATION_DELIVERY_STATUSES)[number];

export const RawNotificationPayloadSchema = z.object({
  notificationKey: z.string().min(1).max(300),
  notificationId: z.number().int().optional(),
  packageName: z.string().min(1).max(200),
  appName: z.string().min(1).max(160),
  title: z
    .string()
    .max(300)
    .optional()
    .default('')
    .transform((s) => s.trim()),
  text: z
    .string()
    .max(1000)
    .optional()
    .default('')
    .transform((s) => s.trim()),
  bigText: z
    .string()
    .max(2000)
    .optional()
    .default('')
    .transform((s) => s.trim()),
  subText: z
    .string()
    .max(200)
    .optional()
    .default('')
    .transform((s) => s.trim()),
  textLines: z.array(z.string().max(400)).max(10).optional().default([]),
  category: z.string().max(80).nullable().optional(),
  isOngoing: z.boolean().optional().default(false),
  isGroupSummary: z.boolean().optional().default(false),
  callDirection: z
    .enum(['incoming', 'outgoing', 'ongoing', 'missed', 'ended', 'unknown', 'none'])
    .optional(),
  postTime: z.number().finite().optional().default(0),
  receivedAtMs: z.number().finite().optional().default(() => Date.now()),
  handledInBackground: z.boolean().optional().default(false),
  backgroundDeliveryStatus: z.string().max(80).optional(),
  backgroundCategory: z.string().max(80).optional(),
  backgroundSignalId: z.string().max(80).optional(),
});

export type ValidatedRawNotification = z.infer<typeof RawNotificationPayloadSchema>;

export const NotificationEventRecordSchema = z.object({
  id: z.string().min(1),
  notificationKey: z.string().min(1),
  packageName: z.string().min(1),
  appName: z.string().min(1),
  title: z.string(),
  bodyPreview: z.string(),
  category: z.enum(NOTIFICATION_CATEGORIES),
  signalId: z.enum(STANDARD_SIGNAL_IDS).nullable(),
  confidence: z.number().min(0).max(1),
  deliveryStatus: z.enum(NOTIFICATION_DELIVERY_STATUSES),
  accessibleSummary: z.string(),
  receivedAt: z.string(),
});

export type NotificationEventRecord = z.infer<typeof NotificationEventRecordSchema>;
