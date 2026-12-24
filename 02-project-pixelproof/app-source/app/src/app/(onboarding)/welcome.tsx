import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { copy } from '@/copy';
import { account } from '@/state/account';
import { Badge } from '@/ui/Badge';
import { colors, font, radius, space } from '@/ui/theme';

function Card({ title, body, onPress }: { title: string; body: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
    >
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.cardBody}>{body}</Text>
    </Pressable>
  );
}

export default function Welcome() {
  const a = account.use();
  const w = copy.welcome;
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        {/* Logo is deliberately not tappable (PRD 6, screen 1.1). */}
        <Text style={styles.logo} accessibilityRole="header" accessibilityLabel={w.logoLabel}>
          {w.title}
        </Text>
        <Text style={styles.tagline}>{w.tagline}</Text>
        <Badge label={copy.badges.welcome} tone="teal" />
        <View style={styles.cards}>
          <Card
            title={w.protectTitle}
            body={w.protectBody}
            onPress={() => router.push(a.registered ? '/home' : '/email')}
          />
          <Card title={w.checkTitle} body={w.checkBody} onPress={() => router.push('/check/choose')} />
        </View>
        <Text style={styles.scope}>{w.scopeLine}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { flexGrow: 1, padding: space.md, justifyContent: 'center' },
  logo: { fontSize: 32, fontWeight: '800', color: colors.primary },
  tagline: { fontSize: font.headline, color: colors.text, marginVertical: space.sm },
  cards: { gap: space.md, marginVertical: space.lg },
  card: {
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: radius.lg,
    padding: space.lg,
    backgroundColor: colors.surface,
  },
  cardTitle: { fontSize: font.headline, fontWeight: '700', color: colors.text },
  cardBody: { fontSize: font.body, color: colors.textMuted, marginTop: space.xs },
  scope: { fontSize: font.small, color: colors.textMuted, textAlign: 'center' },
});
