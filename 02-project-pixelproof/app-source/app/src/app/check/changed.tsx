// "What changed?" v1 (PRD 9): size, estimated JPEG quality, format, metadata.
import { StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';

import { copy } from '@/copy';
import { checkSession } from '@/state/sessions';
import { Body, Screen } from '@/ui/Screen';
import { colors, font, space } from '@/ui/theme';

function Row({ k, v }: { k: string; v: string }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${k}: ${v}`}>
      <Text style={styles.k}>{k}</Text>
      <Text style={styles.v}>{v}</Text>
    </View>
  );
}

export default function Changed() {
  const c = copy.changed;
  const { verdict: v, extras } = checkSession.use();
  if (!v) return <Screen title={c.title}>{null}</Screen>;
  const rec = v.technical.recordSize;
  const got = v.technical.receivedSize;
  const sameSize = rec && rec.width === got.width && rec.height === got.height;
  return (
    <Screen title={c.title}>
      <Stack.Screen options={{ title: '' }} />
      {rec ? (
        <Row k={c.size} v={sameSize ? c.sizeSame : c.sizeValue(rec.width, rec.height, got.width, got.height)} />
      ) : (
        <Body muted>{c.noRecord}</Body>
      )}
      <Row k={c.quality} v={c.qualityValue(extras?.estimatedQuality ?? null)} />
      {extras?.metadata ? <Row k={c.format} v={c.formatValue(extras.metadata.format)} /> : null}
      {extras?.metadata ? <Row k={c.metadata} v={extras.metadata.hasExif ? c.metadataYes : c.metadataNo} /> : null}
      <Body>{c.limit}</Body>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  k: { fontSize: font.small, color: colors.textMuted },
  v: { fontSize: font.body, color: colors.text, fontWeight: '600' },
});
