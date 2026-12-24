import { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { Stack } from 'expo-router';

import { copy } from '@/copy';
import { checkSession } from '@/state/sessions';
import { Body, Screen, SectionTitle } from '@/ui/Screen';
import { colors, font, space } from '@/ui/theme';

const GLYPH = { pass: '✓', fail: '✕', skip: '–' } as const;

export default function Why() {
  const w = copy.why;
  const v = checkSession.use().verdict;
  const [tech, setTech] = useState(false);
  if (!v) return <Screen title={w.title}>{null}</Screen>;
  const t = v.technical;
  const rows: [string, string][] = [
    [w.photoId, t.photoId ?? '—'],
    [w.scheme, t.scheme ?? '—'],
    [w.rung, t.rung === null ? '—' : String(t.rung)],
    [w.ber, t.bitErrorRate === null ? '—' : t.bitErrorRate.toFixed(3)],
    [w.dhashLabel, t.dhashDistance === null ? '—' : w.dhash(t.dhashDistance)],
    [w.receivedHash, t.receivedSha256],
    [w.recordHash, t.recordSha256 ?? '—'],
  ];
  return (
    <Screen title={w.title}>
      <Stack.Screen options={{ title: '' }} />
      {v.evidence
        .filter((e) => e.status !== 'skip' || e.id === 'mark')
        .map((e) => {
          const c = copy.evidence[e.id];
          return (
            <View key={e.id} style={styles.row} accessible accessibilityLabel={`${c.label}: ${c[e.status]}`}>
              <Text style={[styles.glyph, { color: e.status === 'pass' ? colors.green : colors.grey }]}>{GLYPH[e.status]}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{c.label}</Text>
                <Text style={styles.value}>{c[e.status]}</Text>
              </View>
            </View>
          );
        })}
      {v.notes
        .filter((n) => n !== 'directory_unreachable')
        .map((n) => (
          <Body key={n} muted>
            {copy.notes[n]}
          </Body>
        ))}

      <View style={styles.toggle}>
        <Text style={styles.label}>{w.technicalToggle}</Text>
        <Switch value={tech} onValueChange={setTech} accessibilityLabel={w.technicalToggle} />
      </View>
      {tech
        ? rows.map(([k, val]) => (
            <View key={k} style={styles.tech} accessible accessibilityLabel={`${k}: ${val}`}>
              <Text style={styles.techKey}>{k}</Text>
              <Text style={styles.techVal} selectable>
                {val}
              </Text>
            </View>
          ))
        : null}

      <SectionTitle>{w.glossaryTitle}</SectionTitle>
      {w.glossary.map(([term, def]) => (
        <Body key={term}>
          <Text style={{ fontWeight: '700' }}>{term}: </Text>
          {def}
        </Body>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.sm, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  glyph: { width: 24, fontSize: font.headline, fontWeight: '700' },
  label: { fontSize: font.body, fontWeight: '600', color: colors.text, flexShrink: 1 },
  value: { fontSize: font.small, color: colors.textMuted },
  toggle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.lg, flexWrap: 'wrap' },
  tech: { paddingVertical: space.xs },
  techKey: { fontSize: font.small, color: colors.textMuted },
  techVal: { fontSize: font.small, color: colors.text, fontFamily: 'monospace' },
});
