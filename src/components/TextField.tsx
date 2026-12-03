import { useId, useState } from 'react';
import {
  InputAccessoryView,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import { colors, minTouchSize, radius, spacing, typography } from '@/theme';

import { AppText } from './AppText';

type Props = TextInputProps & {
  label: string;
  hint?: string;
  error?: string;
};

/** Teclados só de números: no iPhone eles não têm Enter, então ganham uma barra com "OK" para fechar. */
const NUMERIC_KEYBOARDS = new Set(['number-pad', 'decimal-pad', 'numeric', 'phone-pad']);

export function TextField({ label, hint, error, style, onFocus, onBlur, ...rest }: Props) {
  const [focused, setFocused] = useState(false);
  const id = useId();
  const accessoryId = `ok-${id.replace(/[^a-zA-Z0-9]/g, '')}`;
  const withOkBar = Platform.OS === 'ios' && NUMERIC_KEYBOARDS.has(rest.keyboardType ?? '');

  return (
    <View style={styles.wrapper}>
      <AppText variant="label" nativeID={id}>
        {label}
      </AppText>
      <TextInput
        accessibilityLabelledBy={id}
        accessibilityLabel={label}
        placeholderTextColor={colors.textFaint}
        selectionColor={colors.primary}
        keyboardAppearance="dark"
        returnKeyType="done"
        submitBehavior={rest.multiline ? 'newline' : 'blurAndSubmit'}
        inputAccessoryViewID={withOkBar ? accessoryId : undefined}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[styles.input, focused && styles.focused, !!error && styles.invalid, style]}
        {...rest}
      />
      {withOkBar ? (
        <InputAccessoryView nativeID={accessoryId}>
          <View style={styles.okBar}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="OK, fechar o teclado"
              onPress={() => Keyboard.dismiss()}
              style={styles.okButton}
            >
              <AppText variant="label" style={styles.okText}>
                OK
              </AppText>
            </Pressable>
          </View>
        </InputAccessoryView>
      ) : null}
      {error ? (
        <AppText variant="caption" style={styles.error}>
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="caption">{hint}</AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: spacing.xs },
  input: {
    ...typography.body,
    minHeight: minTouchSize,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  focused: { borderColor: colors.primary },
  invalid: { borderColor: colors.danger },
  error: { color: colors.danger },
  okBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: spacing.sm,
  },
  okButton: { minHeight: minTouchSize, minWidth: 72, alignItems: 'center', justifyContent: 'center' },
  okText: { color: colors.primary },
});
