import { useCallback, useEffect, useState } from 'react';
import { Linking, Text } from 'react-native';
import { router, Stack } from 'expo-router';

import { messageFor, registerWithToken, restoreList } from '@/account/actions';
import { copy } from '@/copy';
import { getLockState, KeyUnavailableError } from '@/crypto/keys';
import { onboarding } from '@/state/sessions';
import { Badge, OnPhoneBadge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { DeviceBoundary } from '@/ui/DeviceBoundary';
import { formStyles } from '@/ui/formStyles';
import { Body, Screen } from '@/ui/Screen';
import { Sheet } from '@/ui/Sheet';
import { useSingleFlight } from '@/ui/useSingleFlight';

type Phase = 'checking' | 'no-lock' | 'ready' | 'working' | 'done';

export default function SetupScreen() {
  const s = copy.setup;
  const session = onboarding.use();
  const [phase, setPhase] = useState<Phase>('checking');
  const [error, setError] = useState<string | null>(null);
  const [appLock, setAppLock] = useState(false);
  const [restored, setRestored] = useState<string | null>(null);

  const checkLock = useCallback(async () => {
    const lock = await getLockState();
    setPhase(lock.hasScreenLock ? 'ready' : 'no-lock');
  }, []);

  useEffect(() => {
    let alive = true;
    getLockState().then(
      (lock) => alive && setPhase(lock.hasScreenLock ? 'ready' : 'no-lock'),
      () => alive && setPhase('ready'),
    );
    return () => {
      alive = false;
    };
  }, []);

  // One key creation at a time: the onboarding token is single use.
  const create = useSingleFlight(async () => {
    if (!session.token || !session.purpose) {
      router.replace('/email');
      return;
    }
    setPhase('working');
    setError(null);
    try {
      const r = await registerWithToken(session.token, session.purpose, session.email);
      setAppLock(r.mode === 'app-lock');
      // The token is single use; drop it from memory.
      onboarding.set({ token: null, otpId: null });
      setPhase('done');
    } catch (e) {
      if (e instanceof KeyUnavailableError && e.reason === 'no_screen_lock') {
        setPhase('no-lock');
        return;
      }
      setError(messageFor(e));
      setPhase('ready');
    }
  });

  const restore = useSingleFlight(async () => {
    try {
      const n = await restoreList();
      setRestored(copy.profile.restored(n));
    } catch (e) {
      setRestored(messageFor(e));
    }
  });

  const recovered = session.purpose === 'recovery';

  return (
    <Screen title={phase === 'done' && recovered ? s.recoveredTitle : s.title}>
      <Stack.Screen options={{ title: '' }} />
      <OnPhoneBadge />
      <DeviceBoundary />
      <Body>{s.body}</Body>
      {phase === 'working' ? <Body muted>{s.creating}</Body> : null}
      {error ? (
        <Text style={formStyles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {appLock ? <Badge label={copy.profile.keyProtectedApp} tone="grey" /> : null}
      {appLock ? <Body muted>{s.appLockNote}</Body> : null}

      {phase === 'ready' || phase === 'working' ? (
        <Button label={error ? s.retry : s.continue} onPress={create} disabled={phase === 'working'} />
      ) : null}

      {phase === 'done' && !recovered ? <Button label={s.continue} onPress={() => router.replace('/name')} /> : null}
      {phase === 'done' && recovered ? (
        <>
          <Body>{s.recoveredBody}</Body>
          <Button label={copy.profile.restore} onPress={restore} variant="secondary" accessibilityHint={copy.profile.restoreBody} />
          {restored ? <Body muted>{restored}</Body> : null}
          <Button label={s.continue} onPress={() => router.replace('/home')} />
        </>
      ) : null}

      <Sheet
        visible={phase === 'no-lock'}
        title={copy.sheets.noScreenLock.title}
        body={copy.sheets.noScreenLock.body}
        onClose={() => router.back()}
        actions={[
          {
            label: copy.sheets.noScreenLock.openSettings,
            onPress: () => {
              Linking.sendIntent('android.settings.SECURITY_SETTINGS').catch(() => Linking.openSettings());
            },
          },
          { label: copy.sheets.noScreenLock.retry, onPress: () => checkLock(), variant: 'secondary' },
        ]}
      />
    </Screen>
  );
}
