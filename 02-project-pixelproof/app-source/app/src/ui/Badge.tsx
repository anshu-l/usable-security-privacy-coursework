import { StyleSheet, Text, View } from 'react-native';

import { copy } from '@/copy';
import { colors, font, radius, space } from '@/ui/theme';

export function Badge({ label, tone = 'teal' }: { label: string; tone?: 'teal' | 'grey' | 'amber' }) {
  const bg = tone === 'teal' ? colors.tealTint : tone === 'amber' ? colors.amberTint : colors.greyTint;
  const fg = tone === 'teal' ? colors.teal : tone === 'amber' ? colors.amber : colors.grey;
  return (
    <View style={[styles.badge, { backgroundColor: bg, borderColor: fg }]} accessible accessibilityRole="text" accessibilityLabel={label}>
      <Text style={[styles.text, { color: fg }]}>{label}</Text>
    </View>
  );
}

/** "On this phone · not uploaded" – shown wherever pixel work happens. */
export function OnPhoneBadge() {
  return <Badge label={copy.badges.onPhone} tone="teal" />;
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: space.sm + 4,
    paddingVertical: space.xs,
    marginVertical: space.xs,
    maxWidth: '100%',
  },
  text: { fontSize: font.small, fontWeight: '600' },
});
