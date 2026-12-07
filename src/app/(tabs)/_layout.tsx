import React from 'react';
import { Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getAccessibleTheme } from '@/features/accessibility/profiles';
import { usePreferencesStore } from '@/store/preferencesStore';
import { Colors, FontFamilies } from '@/theme/tokens';

function TabIcon({
  name,
  focused,
  highContrast,
  primaryBg,
}: {
  name: React.ComponentProps<typeof MaterialIcons>['name'];
  focused: boolean;
  highContrast: boolean;
  primaryBg: string;
}) {
  return (
    <View
      style={{
        width: 48,
        height: 30,
        borderRadius: 15,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: focused ? Colors.softMint : 'transparent',
        borderWidth: focused && highContrast ? 2 : 0,
        borderColor: highContrast ? primaryBg : 'transparent',
      }}
    >
      <MaterialIcons
        name={name}
        size={21}
        color={focused ? primaryBg : highContrast ? '#1D3328' : Colors.onSurfaceVariant}
      />
    </View>
  );
}

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const highContrastMode = usePreferencesStore((s) => s.highContrastMode);
  const textScale = usePreferencesStore((s) => s.textScale);
  const a11yTheme = getAccessibleTheme(highContrastMode, textScale);
  const bottomPad = Math.max(8, insets.bottom);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: Colors.pureWhite,
          borderTopColor: 'transparent',
          borderTopWidth: 0,
          elevation: 0,
          shadowColor: 'transparent',
          shadowOpacity: 0,
          shadowOffset: { width: 0, height: 0 },
          shadowRadius: 0,
          height: 66 + bottomPad,
          paddingTop: 6,
          paddingBottom: bottomPad,
        },
        tabBarIconStyle: {
          width: 48,
          height: 32,
          marginBottom: 2,
        },
        tabBarItemStyle: {
          paddingHorizontal: 0,
        },
        tabBarActiveTintColor: a11yTheme.primaryBg,
        tabBarInactiveTintColor: highContrastMode ? a11yTheme.primaryText : Colors.onSurfaceVariant,
        tabBarLabel: ({ focused, children }) => (
          <Text
            numberOfLines={1}
            style={{
              fontFamily: FontFamilies.medium,
              fontSize: textScale > 1 ? 11.5 : 10.5,
              lineHeight: 14,
              color: focused
                ? a11yTheme.primaryBg
                : highContrastMode
                  ? a11yTheme.primaryText
                  : Colors.onSurfaceVariant,
            }}
          >
            {children}
          </Text>
        ),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ focused }) => (
            <TabIcon
              name="home"
              focused={focused}
              highContrast={highContrastMode}
              primaryBg={a11yTheme.primaryBg}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: 'Notifications',
          tabBarAccessibilityLabel: 'Notifications',
          tabBarIcon: ({ focused }) => (
            <TabIcon
              name="notifications"
              focused={focused}
              highContrast={highContrastMode}
              primaryBg={a11yTheme.primaryBg}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="learn"
        options={{
          title: 'Learn',
          tabBarIcon: ({ focused }) => (
            <TabIcon
              name="school"
              focused={focused}
              highContrast={highContrastMode}
              primaryBg={a11yTheme.primaryBg}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="practice"
        options={{
          title: 'Practice',
          tabBarIcon: ({ focused }) => (
            <TabIcon
              name="fitness-center"
              focused={focused}
              highContrast={highContrastMode}
              primaryBg={a11yTheme.primaryBg}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ focused }) => (
            <TabIcon
              name="settings"
              focused={focused}
              highContrast={highContrastMode}
              primaryBg={a11yTheme.primaryBg}
            />
          ),
        }}
      />
      <Tabs.Screen name="create" options={{ href: null }} />
      <Tabs.Screen name="history" options={{ href: null }} />
    </Tabs>
  );
}
