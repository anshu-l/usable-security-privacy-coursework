// Device-boundary picture (screen 1.4): what stays on the phone vs what the
// directory receives. Plain views so it scales with the font size.
import { StyleSheet, Text, View } from 'react-native';

import { copy } from '@/copy';
import { colors, font, radius, space } from '@/ui/theme';

export function DeviceBoundary() {
  const s = copy.setup;
  return (
    <View
      style={styles.wrap}
      accessible
      accessibilityLabel={`${s.boundaryPhone}: ${s.boundaryPhoneItems.join(', ')}. ${s.boundaryServer}: ${s.boundaryServerItems.join(', ')}.`}
    >
      <View style={[styles.box, styles.phone]}>
        <Text style={styles.icon}>📱</Text>
        <Text style={styles.title}>{s.boundaryPhone}</Text>
        {s.boundaryPhoneItems.map((i) => (
          <Text key={i} style={styles.item}>
            {'•  '}
            {i}
          </Text>
        ))}
      </View>
      <View style={styles.arrow}>
        <Text style={styles.arrowText}>↓</Text>
      </View>
      <View style={[styles.box, styles.server]}>
        <Text style={styles.icon}>🗂</Text>
        <Text style={styles.title}>{s.boundaryServer}</Text>
        {s.boundaryServerItems.map((i) => (
          <Text key={i} style={styles.item}>
            {'•  '}
            {i}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginVertical: space.md },
  box: { borderWidth: 2, borderRadius: radius.lg, padding: space.md },
  phone: { borderColor: colors.teal, backgroundColor: colors.tealTint, borderStyle: 'solid' },
  server: { borderColor: colors.grey, backgroundColor: colors.greyTint, borderStyle: 'dashed' },
  icon: { fontSize: font.title },
  title: { fontSize: font.body, fontWeight: '700', color: colors.text, marginVertical: space.xs },
  item: { fontSize: font.body, color: colors.text },
  arrow: { alignItems: 'center', paddingVertical: space.xs },
  arrowText: { fontSize: font.title, color: colors.textMuted },
});
