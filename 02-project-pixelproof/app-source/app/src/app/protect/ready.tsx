import { useCallback, useRef } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { router, Stack, useFocusEffect } from 'expo-router';

import { copy } from '@/copy';
import { protectSession } from '@/state/sessions';
import { Badge, OnPhoneBadge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { Body, Screen, SectionTitle } from '@/ui/Screen';
import { colors, font, space } from '@/ui/theme';

export default function ProtectReady() {
  const c = copy.protect;
  const s = protectSession.use();
  const m = s.metadata;
  const hasDevice = !!(m?.make || m?.model);
  // A double tap would push two progress screens, i.e. two protect runs and
  // two records. Re-armed when the user comes back to this screen.
  const pushed = useRef(false);
  useFocusEffect(
    useCallback(() => {
      pushed.current = false;
    }, []),
  );

  if (!s.image) {
    return (
      <Screen title={c.readyTitle}>
        <Button label={c.chooseTitle} onPress={() => router.replace('/protect/choose')} />
      </Screen>
    );
  }

  return (
    <Screen title={c.readyTitle}>
      <Stack.Screen options={{ title: '' }} />
      <OnPhoneBadge />
      {s.looksLikeScreenshot ? <Badge label={c.screenshotWarn} tone="amber" /> : null}
      {c.consequences.map((t) => (
        <Text key={t} style={styles.bullet}>
          {'•  '}
          {t}
        </Text>
      ))}
      <Body muted>{c.noRecipient}</Body>

      <SectionTitle>{c.metaTitle}</SectionTitle>
      {m?.hasGps ? <Text style={styles.bullet}>{'•  '}{c.metaLocation}</Text> : null}
      {hasDevice ? <Text style={styles.bullet}>{'•  '}{c.metaDevice}</Text> : null}
      {/* Only what is actually present, never a place name (PRD 6, screen 2.2). */}
      {!m?.hasGps ? <Body muted>{c.metaAndroidRemoved}</Body> : null}
      <View style={styles.toggle}>
        <Text style={styles.toggleLabel} nativeID="metaToggle">
          {c.metaToggle}
        </Text>
        {/* Locked on: the re-encoded copy never carries metadata in v1. */}
        <Switch value disabled accessibilityLabel={c.metaToggle} accessibilityHint={c.metaToggleNote} />
      </View>
      <Body muted>{c.metaToggleNote}</Body>

      <Button
        label={c.protectButton}
        onPress={() => {
          if (pushed.current) return;
          pushed.current = true;
          protectSession.set({ sealOnly: false });
          router.push('/protect/progress');
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  bullet: { fontSize: font.body, color: colors.text, marginVertical: space.xs },
  toggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', marginTop: space.sm, gap: space.sm },
  toggleLabel: { fontSize: font.body, color: colors.text, flexShrink: 1 },
});
