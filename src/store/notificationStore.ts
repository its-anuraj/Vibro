import { create } from 'zustand';
import {
  getInstalledMonitorableApps,
  getNativeNotificationStatus,
  InstalledAppInfo,
  isNativeNotificationModuleAvailable,
  NotificationListenerStatus,
  openBatteryOptimizationSettings,
  openNotificationAccessSettings,
  requestNotificationListenerRebind,
  setNativeNotificationConfig,
} from '../../modules/haptic-notifications/src';

interface NotificationMonitorState {
  status: NotificationListenerStatus;
  installedApps: InstalledAppInfo[];
  loadingStatus: boolean;
  loadingApps: boolean;
  lastError: string | null;
  refreshStatus: () => Promise<NotificationListenerStatus>;
  loadInstalledApps: () => Promise<InstalledAppInfo[]>;
  toggleAppPackage: (packageName: string) => Promise<void>;
  selectRecommendedApps: () => Promise<void>;
  clearMonitoredApps: () => Promise<void>;
  setMonitoringEnabled: (enabled: boolean) => Promise<void>;
  setBackgroundHapticsEnabled: (enabled: boolean) => Promise<void>;
  setEmergencyPassThrough: (enabled: boolean) => Promise<void>;
  openAccessSettings: () => Promise<void>;
  openBatterySettings: () => Promise<void>;
  rebindService: () => Promise<boolean>;
  setServiceConnectedFromEvent: (connected: boolean) => void;
}

const DEFAULT_STATUS: NotificationListenerStatus = {
  supported: isNativeNotificationModuleAvailable(),
  permissionGranted: false,
  serviceConnected: false,
  batteryOptimizationIgnored: false,
  monitoringEnabled: true,
  backgroundHapticsEnabled: true,
  emergencyPassThrough: true,
  monitoredPackages: [],
};

export const useNotificationStore = create<NotificationMonitorState>((set, get) => ({
  status: DEFAULT_STATUS,
  installedApps: [],
  loadingStatus: false,
  loadingApps: false,
  lastError: null,

  refreshStatus: async () => {
    set({ loadingStatus: true, lastError: null });
    try {
      const next = await getNativeNotificationStatus();
      set({ status: next, loadingStatus: false });
      return next;
    } catch {
      set({
        loadingStatus: false,
        lastError: "We couldn't check Android notification access right now.",
      });
      return get().status;
    }
  },

  loadInstalledApps: async () => {
    set({ loadingApps: true, lastError: null });
    try {
      const apps = await getInstalledMonitorableApps();
      set({ installedApps: apps, loadingApps: false });
      return apps;
    } catch {
      set({
        loadingApps: false,
        lastError: "We couldn't list installed apps on this device.",
      });
      return [];
    }
  },

  toggleAppPackage: async (packageName) => {
    const current = get().status.monitoredPackages;
    const exists = current.includes(packageName);
    const updated = exists
      ? current.filter((p) => p !== packageName)
      : [...current, packageName];
    const nextStatus = await setNativeNotificationConfig({ monitoredPackages: updated });
    set({ status: nextStatus });
  },

  selectRecommendedApps: async () => {
    const apps =
      get().installedApps.length > 0 ? get().installedApps : await get().loadInstalledApps();
    const recommendedPkgs = apps.filter((a) => a.recommended).map((a) => a.packageName);
    const merged = Array.from(
      new Set([...get().status.monitoredPackages, ...recommendedPkgs])
    );
    const nextStatus = await setNativeNotificationConfig({ monitoredPackages: merged });
    set({ status: nextStatus });
  },

  clearMonitoredApps: async () => {
    const nextStatus = await setNativeNotificationConfig({ monitoredPackages: [] });
    set({ status: nextStatus });
  },

  setMonitoringEnabled: async (monitoringEnabled) => {
    const nextStatus = await setNativeNotificationConfig({ monitoringEnabled });
    set({ status: nextStatus });
  },

  setBackgroundHapticsEnabled: async (backgroundHapticsEnabled) => {
    const nextStatus = await setNativeNotificationConfig({ backgroundHapticsEnabled });
    set({ status: nextStatus });
  },

  setEmergencyPassThrough: async (emergencyPassThrough) => {
    const nextStatus = await setNativeNotificationConfig({ emergencyPassThrough });
    set({ status: nextStatus });
  },

  openAccessSettings: async () => {
    await openNotificationAccessSettings();
  },

  openBatterySettings: async () => {
    await openBatteryOptimizationSettings();
  },

  rebindService: async () => {
    const ok = await requestNotificationListenerRebind();
    await get().refreshStatus();
    return ok;
  },

  setServiceConnectedFromEvent: (serviceConnected) =>
    set((state) => ({
      status: { ...state.status, serviceConnected },
    })),
}));
