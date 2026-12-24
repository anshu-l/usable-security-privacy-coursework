import { useEffect, useState } from 'react';
import { Text, TextInput } from 'react-native';
import { router, Stack } from 'expo-router';

import { api } from '@/api';
import { messageFor } from '@/account/actions';
import { copy } from '@/copy';
import { emailHint } from '@/lib/email';
import { onboarding } from '@/state/sessions';
import { Button } from '@/ui/Button';
import { Body, Screen } from '@/ui/Screen';
import { colors } from '@/ui/theme';
import { formStyles as styles } from '@/ui/formStyles';
import { useSingleFlight } from '@/ui/useSingleFlight';

export default function CodeScreen() {
  const c = copy.code;
  const s = onboarding.use();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(s.resendAfterS);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  // The OTP is single use; a second verify would fail and overwrite the token.
  const verify = useSingleFlight(async () => {
    if (!s.otpId) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.otpVerify(s.otpId, code);
      onboarding.set({ token: r.onboarding_token, purpose: r.purpose });
      router.replace('/setup');
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  });

  async function resend() {
    if (!s.email) return;
    setError(null);
    try {
      const r = await api.otpRequest(s.email);
      onboarding.set({ otpId: r.otp_id, resendAfterS: r.resend_after_s, expiresInS: r.expires_in_s });
      setWait(r.resend_after_s);
    } catch (e) {
      setError(messageFor(e));
    }
  }

  return (
    <Screen title={c.title}>
      <Stack.Screen options={{ title: '' }} />
      <Body>{c.body(emailHint(s.email ?? ''))}</Body>
      <TextInput
        style={[styles.input, { letterSpacing: 8, textAlign: 'center' }]}
        value={code}
        onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        autoComplete="off"
        textContentType="oneTimeCode"
        accessibilityLabel={c.label}
        maxLength={6}
        placeholderTextColor={colors.textMuted}
      />
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Button label={busy ? copy.common.loading : c.verify} onPress={verify} disabled={busy || code.length !== 6} />
      <Button label={wait > 0 ? c.resendIn(wait) : c.resend} onPress={resend} disabled={wait > 0} variant="secondary" />
      <Button label={c.wrongEmail} onPress={() => router.back()} variant="text" />
    </Screen>
  );
}
