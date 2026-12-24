// One card for all five result states (PRD 6/9): colour band + icon +
// headline, who/when, what this means, what this does NOT mean, next steps.
import { StyleSheet, Text, View } from 'react-native';

import { STATE2_HEADLINE_VARIANT } from '@/config';
import { copy, creatorDisplayName, type StateKey } from '@/copy';
import { formatDate } from '@/lib/format';
import { colors, font, radius, space, stateGlyph, stateTone, toneColors } from '@/ui/theme';
import { Badge } from '@/ui/Badge';

export interface ResultCardProps {
  state: StateKey;
  creator: { displayMode: 'named' | 'hidden'; displayName: string | null; creatorCode: string } | null;
  /** ISO time: record received_at (states 1, 2, 5) or proof signed_at (state 3). */
  protectedAt: string | null;
  usedSavedRecord?: boolean;
  /** Override for the A/B test; defaults to config. */
  state2Variant?: 'file_changed' | 'quality_changed';
}

export function ResultCard({ state, creator, protectedAt, usedSavedRecord, state2Variant = STATE2_HEADLINE_VARIANT }: ResultCardProps) {
  const c = copy.states[state];
  const tone = toneColors(stateTone[state]);
  const name = creatorDisplayName(creator);
  const date = formatDate(protectedAt);
  const headline = state === 2 ? copy.state2Headline[state2Variant](name) : c.headline(name);
  const showWho = state !== 4 && creator !== null;

  return (
    <View style={[styles.card, { borderColor: tone.band, backgroundColor: tone.tint }]} testID={`result-card-${state}`}>
      <View
        style={[styles.band, { backgroundColor: tone.band }]}
        accessible
        accessibilityRole="header"
        accessibilityLabel={`${c.a11yPrefix}: ${headline}`}
      >
        <View style={[styles.icon, { borderColor: tone.onBand }]} importantForAccessibility="no-hide-descendants">
          <Text style={[styles.iconText, { color: tone.onBand }]} accessibilityLabel={copy.stateIconLabel[state]}>
            {stateGlyph[state]}
          </Text>
        </View>
        <Text style={[styles.headline, { color: tone.onBand }]}>{headline}</Text>
      </View>

      <View style={styles.body}>
        {usedSavedRecord ? <Badge label={copy.badges.savedRecord} tone="amber" /> : null}
        {showWho ? (
          <View style={styles.who} accessible accessibilityRole="text">
            <Text style={styles.whoName}>{copy.creator.protectedBy(name)}</Text>
            <Text style={styles.small}>{copy.creator.nameSuffix}</Text>
            <Text style={styles.small}>{copy.creator.code(creator!.creatorCode)}</Text>
            {date ? <Text style={styles.small}>{state === 3 ? copy.creator.sealedOn(date) : copy.creator.protectedOn(date)}</Text> : null}
          </View>
        ) : null}

        <Text style={styles.sectionTitle} accessibilityRole="header">
          What this means
        </Text>
        <Text style={styles.text}>{c.meaning(name, date)}</Text>

        <View style={[styles.notMean, { borderLeftColor: tone.band }]}>
          <Text style={styles.notMeanText}>{c.doesNotMean}</Text>
        </View>

        <Text style={styles.sectionTitle} accessibilityRole="header">
          What you can do
        </Text>
        {c.nextSteps(name).map((s) => (
          <Text key={s} style={styles.step}>
            {'•  '}
            {s}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 2, borderRadius: radius.lg, overflow: 'hidden', marginVertical: space.sm },
  band: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', padding: space.md, gap: space.sm },
  icon: { minWidth: 36, minHeight: 36, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: font.headline, fontWeight: '700' },
  headline: { flexShrink: 1, flexGrow: 1, fontSize: font.headline, fontWeight: '700' },
  body: { padding: space.md, backgroundColor: colors.bg },
  who: { marginBottom: space.sm },
  whoName: { fontSize: font.body, fontWeight: '700', color: colors.text },
  small: { fontSize: font.small, color: colors.textMuted },
  sectionTitle: { fontSize: font.body, fontWeight: '700', color: colors.text, marginTop: space.sm },
  text: { fontSize: font.body, color: colors.text, marginTop: space.xs },
  notMean: { borderLeftWidth: 4, paddingLeft: space.sm, marginTop: space.md },
  notMeanText: { fontSize: font.body, fontWeight: '600', color: colors.text },
  step: { fontSize: font.body, color: colors.text, marginTop: space.xs },
});
