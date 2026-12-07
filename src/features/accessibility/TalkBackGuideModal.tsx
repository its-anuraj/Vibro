import React from 'react';
import { AccessibilityInfo, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { PrimaryButton, SecondaryButton } from '@/components/ui/Buttons';
import { Colors } from '@/theme/tokens';

const GUIDE_SECTIONS = [
  {
    icon: 'touch-app' as const,
    title: 'Explore by Touch & Double-Tap',
    body: 'Slide one finger across any tab, lesson, or pattern card to hear its full role, category, and pulse summary. Double-tap any button to trigger Play, Stop, or Replay Slower.',
  },
  {
    icon: 'vibration' as const,
    title: 'Distinct Shapes, Not Pulse Counts Alone',
    body: 'Every critical signal uses asymmetric timing contours (such as Short-Short-Long for Turn Left vs Long-Short-Short for Turn Right) so directional and call alerts remain identifiable on variable vibration hardware.',
  },
  {
    icon: 'notifications-active' as const,
    title: 'On-Device Notification & Safety Gating',
    body: 'Notifications are filtered through your allowlist and classified locally. Negated or ambiguous turns never vibrate false directions — they speak or announce safely through TalkBack.',
  },
  {
    icon: 'quiz' as const,
    title: 'Blind Quiz Integrity',
    body: 'During blind recognition drills, Vibro keeps the pattern name unspoken until after you submit an answer, then immediately announces the verdict and tactile breakdown.',
  },
] as const;

export function TalkBackGuideModal({
  visible,
  screenReaderActive,
  onClose,
}: {
  visible: boolean;
  screenReaderActive: boolean;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 bg-black/45 justify-end">
        <View className="bg-pure-white rounded-t-lg border-t border-border p-section max-h-[85%] gap-standard">
          <View className="flex-row items-center justify-between gap-compact">
            <View className="flex-1">
              <Text className="font-headline text-headline-md text-on-surface">
                TalkBack & Tactile Accessibility Guide
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                Screen Reader Status: {screenReaderActive ? 'Active' : 'Inactive on OS'}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close accessibility guide"
              className="w-11 h-11 rounded-full bg-pale-mint border border-border items-center justify-center"
            >
              <MaterialIcons name="close" size={20} color={Colors.onSurface} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {GUIDE_SECTIONS.map((sec) => (
              <View
                key={sec.title}
                accessible
                accessibilityLabel={`${sec.title}. ${sec.body}`}
                className="bg-surface border border-border rounded-md p-standard gap-minimal"
              >
                <View className="flex-row items-center gap-sm">
                  <MaterialIcons name={sec.icon} size={20} color={Colors.primary} />
                  <Text className="font-label-bold text-label-lg text-on-surface flex-1">
                    {sec.title}
                  </Text>
                </View>
                <Text className="font-body text-body-sm text-on-surface-variant">{sec.body}</Text>
              </View>
            ))}
          </ScrollView>

          <View className="gap-sm">
            <SecondaryButton
              label="Test Screen Reader Announcement"
              icon="campaign"
              tone="mint"
              onPress={() =>
                AccessibilityInfo.announceForAccessibility?.(
                  'Vibro accessibility announcement active. Turn Left feels like two crisp taps then one long pulse.'
                )
              }
            />
            <PrimaryButton label="Close Guide" onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
