import { EventSubscription, requireOptionalNativeModule } from 'expo-modules-core';

export interface NotificationListenerStatus {
  supported: boolean;
  permissionGranted: boolean;
  serviceConnected: boolean;
  batteryOptimizationIgnored: boolean;
  monitoringEnabled: boolean;
  backgroundHapticsEnabled: boolean;
  emergencyPassThrough: boolean;
  monitoredPackages: string[];
}

export interface InstalledAppInfo {
  packageName: string;
  appName: string;
  recommended: boolean;
}

export interface RawAndroidNotification {
  notificationKey: string;
  notificationId?: number;
  packageName: string;
  appName: string;
  title: string;
  text: string;
  bigText?: string;
  subText?: string;
  textLines?: string[];
  category?: string | null;
  isOngoing?: boolean;
  isGroupSummary?: boolean;
  callDirection?: 'incoming' | 'outgoing' | 'ongoing' | 'missed' | 'ended' | 'unknown' | 'none';
  postTime: number;
  receivedAtMs: number;
  handledInBackground?: boolean;
  backgroundDeliveryStatus?: string;
}

export interface RemovedAndroidNotification {
  notificationKey: string;
  packageName: string;
  category?: string | null;
  reason?: number;
  removedAtMs: number;
}

export interface NativeMonitorConfigUpdate {
  monitoringEnabled?: boolean;
  backgroundHapticsEnabled?: boolean;
  emergencyPassThrough?: boolean;
  vibrationEnabled?: boolean;
  vibrationStrength?: number;
  patternSpeed?: 'slow' | 'normal' | 'fast';
  quietHoursEnabled?: boolean;
  quietHoursStartHour?: number;
  quietHoursEndHour?: number;
  emergencyOverrideQuietHours?: boolean;
  monitoredPackages?: string[];
}

interface HapticNotificationsNativeInterface {
  getStatus(): Promise<NotificationListenerStatus>;
  openNotificationAccessSettings(): Promise<boolean>;
  openBatteryOptimizationSettings(): Promise<boolean>;
  requestRebindService(): Promise<boolean>;
  setMonitorConfig(config: NativeMonitorConfigUpdate): Promise<NotificationListenerStatus>;
  getInstalledApps(): Promise<InstalledAppInfo[]>;
  drainPendingNotifications(): Promise<RawAndroidNotification[]>;
  addListener(
    eventName: 'onNotificationPosted' | 'onNotificationRemoved' | 'onListenerStateChanged',
    listener: (payload: never) => void
  ): EventSubscription;
}

const NativeNotificationsModule =
  requireOptionalNativeModule<HapticNotificationsNativeInterface>('HapticNotifications');

export function isNativeNotificationModuleAvailable(): boolean {
  return NativeNotificationsModule !== null;
}

export async function getNativeNotificationStatus(): Promise<NotificationListenerStatus> {
  if (!NativeNotificationsModule) {
    return {
      supported: false,
      permissionGranted: false,
      serviceConnected: false,
      batteryOptimizationIgnored: false,
      monitoringEnabled: false,
      backgroundHapticsEnabled: false,
      emergencyPassThrough: true,
      monitoredPackages: [],
    };
  }
  return NativeNotificationsModule.getStatus();
}

export async function openNotificationAccessSettings(): Promise<boolean> {
  if (!NativeNotificationsModule) return false;
  return NativeNotificationsModule.openNotificationAccessSettings();
}

export async function openBatteryOptimizationSettings(): Promise<boolean> {
  if (!NativeNotificationsModule) return false;
  return NativeNotificationsModule.openBatteryOptimizationSettings();
}

export async function requestNotificationListenerRebind(): Promise<boolean> {
  if (!NativeNotificationsModule) return false;
  return NativeNotificationsModule.requestRebindService();
}

export async function setNativeNotificationConfig(
  config: NativeMonitorConfigUpdate
): Promise<NotificationListenerStatus> {
  if (!NativeNotificationsModule) {
    return getNativeNotificationStatus();
  }
  return NativeNotificationsModule.setMonitorConfig(config);
}

export async function getInstalledMonitorableApps(): Promise<InstalledAppInfo[]> {
  if (!NativeNotificationsModule) return [];
  return NativeNotificationsModule.getInstalledApps();
}

export async function drainPendingNativeNotifications(): Promise<RawAndroidNotification[]> {
  if (!NativeNotificationsModule) return [];
  return NativeNotificationsModule.drainPendingNotifications();
}

export function subscribeToNativeNotifications(handlers: {
  onPosted?: (payload: RawAndroidNotification) => void;
  onRemoved?: (payload: RemovedAndroidNotification) => void;
  onListenerStateChanged?: (payload: { serviceConnected: boolean }) => void;
}): () => void {
  if (!NativeNotificationsModule) {
    return () => undefined;
  }

  const subscriptions: EventSubscription[] = [];
  if (handlers.onPosted) {
    subscriptions.push(
      NativeNotificationsModule.addListener('onNotificationPosted', handlers.onPosted as (p: never) => void)
    );
  }
  if (handlers.onRemoved) {
    subscriptions.push(
      NativeNotificationsModule.addListener(
        'onNotificationRemoved',
        handlers.onRemoved as (p: never) => void
      )
    );
  }
  if (handlers.onListenerStateChanged) {
    subscriptions.push(
      NativeNotificationsModule.addListener(
        'onListenerStateChanged',
        handlers.onListenerStateChanged as (p: never) => void
      )
    );
  }

  return () => {
    for (const sub of subscriptions) {
      sub.remove();
    }
  };
}
