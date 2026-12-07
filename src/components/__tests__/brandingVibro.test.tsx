import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import OnboardingPermissionsScreen from '@/app/(onboarding)/permissions';
import SignInScreen from '@/app/auth/sign-in';
import SplashGateScreen from '@/app/index';
import CustomPatternEditorScreen from '@/app/patterns/custom/editor';
import { AppHeader } from '@/components/ui/AppHeader';
import { TalkBackGuideModal } from '@/features/accessibility/TalkBackGuideModal';
import { NotificationsView } from '@/features/notifications/NotificationsView';
import { SettingsView } from '@/features/profile/SettingsView';
import { encodeSemanticMeaning } from '@/features/haptics/engine/encoder';
import { useNotificationStore } from '@/store/notificationStore';
import { usePreferencesStore } from '@/store/preferencesStore';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => false,
  }),
  useFocusEffect: () => undefined,
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});

jest.mock('@/hooks/useNetworkStatus', () => ({
  useNetworkStatus: () => ({ isConnected: true, isOffline: false }),
}));

jest.mock('@/features/auth/AuthContext', () => ({
  useAppAuth: () => ({
    isConfigured: false,
    isSignedIn: false,
    displayName: null,
    email: null,
    getToken: jest.fn(async () => null),
    signOut: jest.fn(async () => undefined),
  }),
}));

jest.mock('@/hooks/useDataQueries', () => ({
  useCustomPatterns: () => ({ data: [] }),
  useSaveCustomPatternMutation: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useDeleteCustomPatternMutation: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useNotificationEvents: () => ({ data: [] }),
  useClearNotificationEventsMutation: () => ({ mutateAsync: jest.fn(), isPending: false }),
}));

describe('Project-Wide Vibro Branding Consistency', () => {
  const origRefreshStatus = useNotificationStore.getState().refreshStatus;

  beforeEach(() => {
    jest.clearAllMocks();
    const mockedStatus = {
      ...useNotificationStore.getState().status,
      supported: true,
      permissionGranted: false,
      serviceConnected: false,
      monitoringEnabled: false,
      backgroundHapticsEnabled: false,
      monitoredPackages: [],
      batteryOptimizationIgnored: false,
    };
    usePreferencesStore.setState({ hydrated: true, onboardingCompleted: false });
    useNotificationStore.setState({
      refreshStatus: jest.fn(async () => mockedStatus),
      status: mockedStatus,
    });
  });

  afterAll(() => {
    useNotificationStore.setState({ refreshStatus: origRefreshStatus });
  });

  it('renders Vibro across Splash, AppHeader, Onboarding Permissions, SignIn, Notifications, and Custom Editor', async () => {
    const splash = await render(<SplashGateScreen />);
    expect(splash.getByText('Vibro')).toBeTruthy();
    expect(splash.queryByText(/HapticLang/i)).toBeNull();

    const header = await render(<AppHeader showBrand title="Welcome" />);
    expect(header.getByText('Vibro')).toBeTruthy();
    expect(header.queryByText(/HapticLang/i)).toBeNull();

    const onboarding = await render(<OnboardingPermissionsScreen />);
    expect(onboarding.getByText(/Vibro is a supplemental tactile communication channel/)).toBeTruthy();
    expect(onboarding.getByText('Start Using Vibro')).toBeTruthy();
    expect(onboarding.queryByText(/HapticLang/i)).toBeNull();

    const signIn = await render(<SignInScreen />);
    expect(signIn.getByText(/all core Vibro features offline in Guest Mode/)).toBeTruthy();
    expect(signIn.queryByText(/HapticLang/i)).toBeNull();

    const editor = await render(<CustomPatternEditorScreen />);
    expect(editor.getByText(/Custom patterns stay separate from built-in Vibro signals/)).toBeTruthy();
    expect(editor.queryByText(/HapticLang/i)).toBeNull();

    const notif = await render(<NotificationsView showBack={false} />);
    expect(notif.getByText('Notifications')).toBeTruthy();
    expect(notif.getByText('Voice')).toBeTruthy();
    expect(notif.queryByText(/HapticLang/i)).toBeNull();

    const settings = await render(<SettingsView showBack={false} />);
    expect(settings.getByText(/Enable Vibro under Android Notification Access/)).toBeTruthy();
    expect(settings.getByText(/when Vibro is closed/)).toBeTruthy();
    expect(settings.queryByText(/HapticLang/i)).toBeNull();
  });

  it('uses Vibro in TalkBack guide, spoken test cue, and unsupported encoder messages', async () => {
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const modal = await render(
      <TalkBackGuideModal visible={true} screenReaderActive={false} onClose={jest.fn()} />
    );
    expect(modal.getByText(/During blind recognition drills, Vibro keeps/)).toBeTruthy();
    await fireEvent.press(modal.getByText('Test Screen Reader Announcement'));
    expect(announceSpy).toHaveBeenCalledWith(
      expect.stringContaining('Vibro accessibility announcement active')
    );

    const unsupported = encodeSemanticMeaning({
      eventType: 'unknown',
      direction: 'none',
      urgency: 'normal',
      distance: 'unknown',
    });
    expect(unsupported.description).toContain('Vibro semantic code');
    expect(unsupported.description).not.toContain('HapticLang');
  });
});
