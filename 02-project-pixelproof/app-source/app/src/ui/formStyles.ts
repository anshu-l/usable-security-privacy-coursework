import { StyleSheet } from 'react-native';

import { colors, font, radius, space } from '@/ui/theme';

export const formStyles = StyleSheet.create({
  label: { fontSize: font.body, fontWeight: '600', color: colors.text, marginTop: space.md },
  input: {
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: space.sm + 4,
    fontSize: font.headline,
    color: colors.text,
    marginVertical: space.sm,
    minHeight: 48,
  },
  /** Errors use the orange tone plus words; never red. */
  error: { color: colors.orange, fontSize: font.body, fontWeight: '600', marginVertical: space.xs },
});
