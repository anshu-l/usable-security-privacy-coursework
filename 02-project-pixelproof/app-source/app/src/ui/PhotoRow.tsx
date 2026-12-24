import type { ReactNode } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { copy } from '@/copy';
import type { ProtectedPhoto } from '@/db/local';
import { formatDate } from '@/lib/format';
import { colors, font, radius, space } from '@/ui/theme';

export function PhotoRow({ p, right }: { p: ProtectedPhoto; right?: ReactNode }) {
  const status =
    p.status === 'unpublished' ? copy.home.unpublished : p.status === 'restored' ? copy.home.restored : p.sealed_without_mark ? copy.home.sealOnly : null;
  return (
    <View style={styles.row} accessible accessibilityLabel={`${formatDate(p.received_at)}, ${p.width} by ${p.height}${status ? `, ${status}` : ''}`}>
      {p.thumb_uri ? (
        <Image source={{ uri: p.thumb_uri }} style={styles.thumb} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.thumb, styles.noThumb]} />
      )}
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{formatDate(p.received_at)}</Text>
        <Text style={styles.rowSub}>
          {p.width} × {p.height}
        </Text>
        {status ? <Text style={styles.rowSub}>{status}</Text> : null}
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    flexWrap: 'wrap',
  },
  thumb: { width: 64, height: 64, borderRadius: radius.sm, backgroundColor: colors.surface },
  noThumb: { borderWidth: 1, borderColor: colors.border },
  rowText: { flex: 1, minWidth: 120 },
  rowTitle: { fontSize: font.body, fontWeight: '600', color: colors.text },
  rowSub: { fontSize: font.small, color: colors.textMuted },
});
