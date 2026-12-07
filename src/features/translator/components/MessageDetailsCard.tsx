import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { PrimaryButton, SecondaryButton } from '@/components/ui/Buttons';
import { CategoryChip, Toast } from '@/components/ui/InteractiveControls';
import { SpeakerButton } from '@/features/accessibility/components/AudioAccessibilityControls';
import {
  getAllEventOptionsForPicker,
  getEventDefinition,
  getEventFieldsForSchema,
} from '@/features/translator/engine/eventRegistry';
import {
  ConfigFieldKey,
  EventConfigFieldSpec,
  MappedHapticOutcome,
  MessageUnderstandingResult,
  RichEventId,
} from '@/features/translator/types';
import { Colors } from '@/theme/tokens';

function PickerField({
  label,
  valueLabel,
  hintTag,
  options,
  selectedValue,
  onSelect,
}: {
  label: string;
  valueLabel: string;
  hintTag?: 'Detected' | 'Edited' | null;
  options: readonly { value: string; label: string; categoryLabel?: string }[];
  selectedValue: string;
  onSelect: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <View className="flex-1 min-w-[46%] gap-minimal">
      <View className="flex-row items-center justify-between gap-minimal">
        <Text className="font-label text-label-sm text-on-surface-variant" numberOfLines={1}>
          {label}
        </Text>
        {hintTag ? (
          <Text
            className={`font-label text-label-xs ${
              hintTag === 'Edited' ? 'text-primary' : 'text-on-surface-variant'
            }`}
          >
            {hintTag}
          </Text>
        ) : null}
      </View>

      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${valueLabel}`}
        className="min-h-11 px-compact py-sm rounded-input bg-surface border border-border flex-row items-center justify-between active:bg-pale-mint"
      >
        <Text
          className="font-label text-label-md text-on-surface flex-1"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.82}
        >
          {valueLabel}
        </Text>
        <MaterialIcons name="expand-more" size={18} color={Colors.onSurfaceVariant} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable onPress={() => setOpen(false)} className="flex-1 bg-black/35 justify-end">
          <Pressable
            onPress={() => undefined}
            className="bg-pure-white rounded-t-sheet border-t border-border p-section gap-compact max-h-[75%]"
          >
            <View className="flex-row items-center justify-between pb-sm border-b border-border">
              <Text className="font-headline text-headline-md text-on-surface">
                Choose {label}
              </Text>
              <Pressable
                onPress={() => setOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close picker"
                className="w-10 h-10 rounded-full bg-pale-mint items-center justify-center"
              >
                <MaterialIcons name="close" size={20} color={Colors.primary} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View className="gap-sm py-sm">
                {options.map((opt) => {
                  const active = opt.value === selectedValue;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => {
                        onSelect(opt.value);
                        setOpen(false);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      className={`min-h-12 px-standard py-compact rounded-input border flex-row items-center justify-between ${
                        active
                          ? 'bg-soft-mint border-primary'
                          : 'bg-surface border-border active:bg-pale-mint'
                      }`}
                    >
                      <View className="flex-1 pr-sm">
                        <Text className="font-label-bold text-label-lg text-on-surface">
                          {opt.label}
                        </Text>
                        {opt.categoryLabel ? (
                          <Text className="font-body text-body-sm text-on-surface-variant">
                            {opt.categoryLabel}
                          </Text>
                        ) : null}
                      </View>
                      {active ? (
                        <MaterialIcons name="check-circle" size={20} color={Colors.primary} />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

export function DynamicDropdownRenderer({
  fields,
  values,
  userEditedFields,
  onFieldChange,
}: {
  fields: EventConfigFieldSpec[];
  values: MessageUnderstandingResult['configValues'];
  userEditedFields: ConfigFieldKey[];
  onFieldChange: (key: ConfigFieldKey, value: string) => void;
}) {
  if (fields.length === 0) return null;

  return (
    <View className="flex-row flex-wrap gap-compact">
      {fields.map((field) => {
        const currentValue = values[field.key] ?? field.defaultUnknownValue;
        const selectedOpt =
          field.options.find((opt) => opt.value === currentValue) ?? field.options[0];
        const isEdited = userEditedFields.includes(field.key);

        return (
          <PickerField
            key={field.key}
            label={field.label}
            valueLabel={selectedOpt?.label ?? 'Not specified'}
            hintTag={isEdited ? 'Edited' : currentValue !== 'unknown' && currentValue !== 'not_specified' ? 'Detected' : null}
            options={field.options}
            selectedValue={currentValue}
            onSelect={(val) => onFieldChange(field.key, val)}
          />
        );
      })}
    </View>
  );
}

interface MessageDetailsCardProps {
  understanding: MessageUnderstandingResult;
  mappedOutcome: MappedHapticOutcome | null;
  isTranslating: boolean;
  onSelectEvent: (eventId: RichEventId) => void;
  onUpdateField: (key: ConfigFieldKey, value: string) => void;
  onConfirmUnderstanding: () => void;
  onGeneratePattern: () => void;
  onRecheckMeaning: () => void;
}

export function MessageDetailsCard({
  understanding,
  mappedOutcome,
  isTranslating,
  onSelectEvent,
  onUpdateField,
  onConfirmUnderstanding,
  onGeneratePattern,
  onRecheckMeaning,
}: MessageDetailsCardProps) {
  const allEventOptions = useMemo(
    () =>
      getAllEventOptionsForPicker().map((item) => ({
        value: item.id,
        label: item.label,
        categoryLabel: item.categoryLabel,
      })),
    []
  );

  const visibleFields = useMemo(
    () =>
      getEventFieldsForSchema(
        understanding.eventId,
        understanding.configValues,
        understanding.context
      ),
    [understanding.eventId, understanding.configValues, understanding.context]
  );

  const badgeToneClass =
    understanding.confidenceTier === 'high' && understanding.userEditedFields.length === 0
      ? 'bg-soft-mint text-on-soft-mint'
      : understanding.confidenceTier === 'medium' || understanding.userEditedFields.length > 0
        ? 'bg-soft-sky text-on-soft-sky'
        : 'bg-pale-mint border border-warning text-on-warning';

  const certaintyLabel =
    understanding.certainty === 'confirmed'
      ? 'Confirmed'
      : understanding.certainty === 'probable'
        ? 'Expected'
        : understanding.certainty === 'hypothetical'
          ? 'Hypothetical'
          : 'Uncertain';

  const detailsSpeechSummary = [
    `Detected ${understanding.eventLabel} in ${understanding.categoryLabel}.`,
    understanding.meaningSummary,
    `Intent: ${understanding.userIntent}. Status: ${understanding.eventStatus}. Certainty: ${certaintyLabel}.`,
    understanding.requiresConfirmation && understanding.clarificationPrompt
      ? `Clarification needed: ${understanding.clarificationPrompt}`
      : '',
    mappedOutcome?.blockedReason ? `Notice: ${mappedOutcome.blockedReason}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
      {/* Header & Calibrated Status Badge */}
      <View className="flex-row items-center justify-between gap-compact">
        <View className="flex-row items-center gap-sm flex-1">
          <View className="w-8 h-8 rounded-sm bg-soft-sky items-center justify-center shrink-0">
            <MaterialIcons name="hub" size={18} color={Colors.onSoftSky} />
          </View>
          <Text
            className="font-headline text-headline-sm text-on-surface flex-1"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.84}
          >
            Message Details
          </Text>
        </View>

        <View className="flex-row items-center gap-minimal shrink-0">
          <SpeakerButton
            speechId="message_details_summary"
            ownerId="screen_create"
            text={detailsSpeechSummary}
            iconOnly
            compact
            accessibilityLabel="Speak detected message details"
          />
          <View className={`px-compact py-minimal rounded-full ${badgeToneClass}`}>
            <Text className="font-label text-label-sm" numberOfLines={1}>
              {understanding.statusBadgeText}
            </Text>
          </View>
        </View>
      </View>

      {/* Rich Contextual Summary */}
      <View className="bg-surface border border-border rounded-input p-compact gap-minimal">
        <View className="flex-row flex-wrap items-center justify-between gap-minimal">
          <Text className="font-label text-label-sm text-primary">
            Category: {understanding.categoryLabel}
          </Text>
          <Text className="font-label text-label-xs text-on-surface-variant">
            {understanding.analysisSource === 'manual_override'
              ? 'User Adjusted'
              : understanding.analysisSource === 'hybrid_ai'
                ? 'AI + Context Verified'
                : 'On-Device Context'}
          </Text>
        </View>

        <Text className="font-label-bold text-label-lg text-on-surface">
          {understanding.eventLabel}
        </Text>

        <Text className="font-body text-body-sm text-on-surface">
          {understanding.meaningSummary}
        </Text>

        <View className="flex-row flex-wrap gap-sm pt-minimal">
          <View className="px-sm py-minimal rounded-full bg-pale-mint border border-border">
            <Text className="font-label text-label-xs text-on-surface">
              Intent: {understanding.userIntent}
            </Text>
          </View>
          <View className="px-sm py-minimal rounded-full bg-pale-mint border border-border">
            <Text className="font-label text-label-xs text-on-surface">
              Status: {understanding.eventStatus}
            </Text>
          </View>
          <View className="px-sm py-minimal rounded-full bg-soft-sky">
            <Text className="font-label text-label-xs text-on-soft-sky">
              Certainty: {certaintyLabel}
            </Text>
          </View>
          {understanding.context.timeReference.raw ? (
            <View className="px-sm py-minimal rounded-full bg-soft-mint">
              <Text className="font-label text-label-xs text-on-soft-mint">
                Time: {understanding.context.timeReference.label}
              </Text>
            </View>
          ) : null}
        </View>

        {understanding.context.secondaryEventHint ? (
          <Text className="font-body text-body-sm text-on-surface-variant pt-minimal">
            Note: {understanding.context.secondaryEventHint}
          </Text>
        ) : null}
      </View>

      {/* Clarification / Ambiguity Notice + Disambiguation Chips */}
      {understanding.requiresConfirmation && understanding.clarificationPrompt ? (
        <View className="gap-compact">
          <Toast tone="warning" message={understanding.clarificationPrompt} />

          {understanding.candidateEvents.length > 0 ? (
            <View className="gap-minimal">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Select what this refers to:
              </Text>
              <View className="flex-row flex-wrap gap-sm">
                {understanding.candidateEvents.map((candId) => {
                  const candDef = getEventDefinition(candId);
                  return (
                    <CategoryChip
                      key={candId}
                      label={candDef.label}
                      selected={understanding.eventId === candId}
                      onPress={() => onSelectEvent(candId)}
                    />
                  );
                })}
              </View>
            </View>
          ) : understanding.eventId !== 'unknown' ? (
            <SecondaryButton
              label="Confirm This Meaning"
              icon="check-circle-outline"
              tone="mint"
              compact
              onPress={onConfirmUnderstanding}
            />
          ) : null}
        </View>
      ) : null}

      {/* Event Type Selector + Dynamic Event-Specific Dropdowns */}
      <View className="gap-compact">
        <View className="flex-row flex-wrap">
          <PickerField
            label="Detected Event"
            valueLabel={understanding.eventLabel}
            hintTag={
              understanding.analysisSource === 'manual_override' ? 'Edited' : 'Detected'
            }
            options={allEventOptions}
            selectedValue={understanding.eventId}
            onSelect={(val) => onSelectEvent(val as RichEventId)}
          />
        </View>

        <DynamicDropdownRenderer
          fields={visibleFields}
          values={understanding.configValues}
          userEditedFields={understanding.userEditedFields}
          onFieldChange={onUpdateField}
        />
      </View>

      {mappedOutcome?.blockedReason ? (
        <View className="gap-minimal">
          <Toast tone="error" message={mappedOutcome.blockedReason} />
          {mappedOutcome.alternativeSuggestion ? (
            <Text className="font-body text-body-sm text-on-surface-variant">
              {mappedOutcome.alternativeSuggestion}
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Actions */}
      <View className="gap-sm pt-minimal">
        <PrimaryButton
          label="Generate Pattern"
          icon="vibration"
          onPress={onGeneratePattern}
        />
        <SecondaryButton
          label="Check Meaning Again"
          icon="refresh"
          disabled={isTranslating}
          onPress={onRecheckMeaning}
        />
      </View>
    </View>
  );
}
