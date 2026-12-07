import React from 'react';
import { Pressable, Text, TextInput, TextInputProps, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Colors } from '@/theme/tokens';

interface InputFieldProps extends TextInputProps {
  label: string;
  error?: string | null;
  helperText?: string;
}

export function InputField({
  label,
  error,
  helperText,
  ...rest
}: InputFieldProps) {
  return (
    <View className="gap-minimal">
      <Text className="font-label text-label-md text-on-surface">{label}</Text>
      <TextInput
        placeholderTextColor={Colors.mutedText}
        accessibilityLabel={label}
        textAlignVertical={rest.multiline ? 'top' : 'center'}
        className={`w-full min-h-12 px-standard py-sm rounded-input bg-surface border font-body text-body-md text-on-surface ${
          error ? 'border-error' : 'border-border'
        }`}
        {...rest}
      />
      {error ? (
        <Text className="font-body text-body-sm text-error" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : helperText ? (
        <Text className="font-body text-body-sm text-on-surface-variant">{helperText}</Text>
      ) : null}
    </View>
  );
}

interface MessageInputProps {
  value: string;
  onChangeText: (text: string) => void;
  onClear?: () => void;
  placeholder?: string;
  maxLength?: number;
  label?: string;
  error?: string | null;
  helperText?: string;
  testID?: string;
  headerAccessory?: React.ReactNode;
  footerAccessory?: React.ReactNode;
}

export function MessageInput({
  value,
  onChangeText,
  onClear,
  placeholder = 'Enter a message you want to feel...',
  maxLength = 500,
  label = 'Your Message',
  error,
  helperText = 'Describe a situation or alert in everyday words',
  testID,
  headerAccessory,
  footerAccessory,
}: MessageInputProps) {
  return (
    <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
      <View className="flex-row items-center justify-between gap-sm">
        <Text className="font-label text-label-md text-on-surface">{label}</Text>
        <View className="flex-row items-center gap-minimal">
          {headerAccessory}
          {value.length > 0 && onClear ? (
            <Pressable
              onPress={onClear}
              accessibilityRole="button"
              accessibilityLabel="Clear message"
              className="flex-row items-center gap-minimal min-h-8 px-sm rounded-sm active:bg-pale-mint"
            >
              <MaterialIcons name="close" size={16} color={Colors.onSurfaceVariant} />
              <Text className="font-label text-label-sm text-on-surface-variant">Clear</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={Colors.mutedText}
        multiline
        numberOfLines={3}
        maxLength={maxLength}
        textAlignVertical="top"
        accessibilityLabel={label}
        className={`w-full min-h-[82px] px-standard py-compact rounded-input bg-surface border font-body text-body-md text-on-surface ${
          error ? 'border-error' : 'border-border'
        }`}
      />

      <View className="flex-row items-center justify-between gap-sm">
        <Text
          className={`font-body text-body-sm flex-1 ${
            error ? 'text-error' : 'text-on-surface-variant'
          }`}
        >
          {error || helperText}
        </Text>
        <Text
          className="font-label text-label-sm text-on-surface-variant"
          style={{ fontVariant: ['tabular-nums'] }}
        >
          {value.length} / {maxLength}
        </Text>
      </View>

      {footerAccessory}
    </View>
  );
}
