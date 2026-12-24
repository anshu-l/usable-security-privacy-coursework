import { StyleSheet, Text, View } from 'react-native';

import { colors, font, space } from '@/ui/theme';

/** Checklist of real steps: done ✓, current ▸, waiting ○. */
export function StepList({ steps, current }: { steps: { key: string; label: string }[]; current: string | null }) {
  const idx = steps.findIndex((s) => s.key === current);
  return (
    <View>
      {steps.map((s, i) => {
        const state = idx < 0 ? 'todo' : i < idx ? 'done' : i === idx ? 'now' : 'todo';
        const glyph = state === 'done' ? '✓' : state === 'now' ? '▸' : '○';
        const a11y = state === 'done' ? 'done' : state === 'now' ? 'in progress' : 'waiting';
        return (
          <View key={s.key} style={styles.row} accessible accessibilityLabel={`${s.label}, ${a11y}`}>
            <Text style={[styles.glyph, state === 'now' && styles.now]}>{glyph}</Text>
            <Text style={[styles.label, state === 'todo' && styles.todo, state === 'now' && styles.now]}>{s.label}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.sm, paddingVertical: space.xs, alignItems: 'flex-start' },
  glyph: { width: 24, fontSize: font.body, color: colors.green, fontWeight: '700' },
  label: { flex: 1, fontSize: font.body, color: colors.text },
  todo: { color: colors.textMuted },
  now: { color: colors.primary, fontWeight: '700' },
});
