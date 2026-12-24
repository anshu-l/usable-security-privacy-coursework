import { useState } from 'react';
import { Text, TextInput } from 'react-native';
import { router, Stack } from 'expo-router';

import { api } from '@/api';
import { messageFor } from '@/account/actions';
import { EMAIL_DOMAIN } from '@/config';
import { copy } from '@/copy';
import { normaliseEmail } from '@/lib/email';
import { onboarding } from '@/state/sessions';
import { Button } from '@/ui/Button';
import { Body, Screen } from '@/ui/Screen';
import { formStyles as styles } from '@/ui/formStyles';
import { colors } from '@/ui/theme';
import { useSingleFlight } from '@/ui/useSingleFlight';

export default function EmailScreen() {
  const c = copy.email;
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = useSingleFlight(async () => {
    const email = normaliseEmail(text);
    if (!email) {
      setError(c.invalid(EMAIL_DOMAIN));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api.otpRequest(email);
      onboarding.set({ email, otpId: r.otp_id, resendAfterS: r.resend_after_s, expiresInS: r.expires_in_s, token: null, purpose: null });
      router.push('/code');
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  });

  return (
    <Screen title={c.title}>
      <Stack.Screen options={{ title: '' }} />
      <Body>{c.body(EMAIL_DOMAIN)}</Body>
      <Text style={styles.label} nativeID="emailLabel">
        {c.label}
      </Text>
      <TextInput
        style={styles.input}
        value={text}
        onChangeText={setText}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={c.placeholder(EMAIL_DOMAIN)}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={c.label}
        accessibilityLabelledBy="emailLabel"
        maxLength={254}
      />
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Body muted>{c.privacy}</Body>
      <Button label={busy ? copy.common.loading : c.send} onPress={send} disabled={busy || !text.includes('@')} />
    </Screen>
  );
}
