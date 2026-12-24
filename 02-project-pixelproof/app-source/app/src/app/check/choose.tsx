import { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';

import { messageFor } from '@/account/actions';
import { copy } from '@/copy';
import { pickImageDocument, pickTextDocument } from '@/lib/pick';
import { checkSession } from '@/state/sessions';
import { parseProofFile } from '@/verify/proofFile';
import { OnPhoneBadge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { formStyles } from '@/ui/formStyles';
import { Body, Screen } from '@/ui/Screen';
import { colors, font, space } from '@/ui/theme';
import { useSingleFlight } from '@/ui/useSingleFlight';

export default function CheckChoose() {
  const c = copy.check;
  const s = checkSession.use();
  const [showProof, setShowProof] = useState(!!s.proof);
  const [error, setError] = useState<string | null>(null);

  const pickPhoto = useSingleFlight(async () => {
    setError(null);
    try {
      const p = await pickImageDocument();
      if (!p) return;
      checkSession.set({ photoBytes: p.bytes, photoName: p.name, verdict: null, extras: null });
      router.push('/check/progress');
    } catch (e) {
      setError(messageFor(e));
    }
  });

  const pickProof = useSingleFlight(async () => {
    setError(null);
    try {
      const t = await pickTextDocument();
      if (!t) return;
      const proof = parseProofFile(t.text);
      if (!proof) {
        setError(c.proofInvalid);
        return;
      }
      checkSession.set({ proof, proofName: t.name });
    } catch (e) {
      setError(messageFor(e));
    }
  });

  return (
    <Screen title={c.chooseTitle}>
      <Stack.Screen options={{ title: '' }} />
      <OnPhoneBadge />
      <Body>{c.chooseBody}</Body>
      {/* Proof file is optional and collapsed by default (PRD 6, screen 3.1). */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.sm, marginVertical: space.sm }}>
        <Text style={{ fontSize: font.body, color: colors.text, flexShrink: 1 }}>{c.proofToggle}</Text>
        <Switch
          value={showProof}
          onValueChange={(v) => {
            setShowProof(v);
            if (!v) checkSession.set({ proof: null, proofName: null });
          }}
          accessibilityLabel={c.proofToggle}
        />
      </View>
      {showProof ? (
        <>
          <Button label={c.pickProof} onPress={pickProof} variant="secondary" />
          {s.proofName ? <Body muted>{c.proofChosen(s.proofName)}</Body> : null}
        </>
      ) : null}
      {error ? (
        <Text style={formStyles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Button label={c.pickPhoto} onPress={pickPhoto} />
    </Screen>
  );
}
