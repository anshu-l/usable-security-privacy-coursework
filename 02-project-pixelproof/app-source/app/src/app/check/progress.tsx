import { useCallback, useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { router, Stack } from 'expo-router';

import { messageFor } from '@/account/actions';
import { runCheck, type CheckStep } from '@/check/pipeline';
import { copy } from '@/copy';
import { checkSession } from '@/state/sessions';
import { OnPhoneBadge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { formStyles } from '@/ui/formStyles';
import { UnreachableSheet } from '@/ui/KeySheet';
import { ProgressBar } from '@/ui/ProgressBar';
import { Screen } from '@/ui/Screen';
import { StepList } from '@/ui/StepList';
import { useMounted } from '@/ui/useSingleFlight';

const ORDER: CheckStep[] = ['open', 'mark', 'record', 'compare', 'seal'];

export default function CheckProgress() {
  const c = copy.check;
  const [step, setStep] = useState<CheckStep | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  // Back is allowed while checking (nothing is sent that matters), but a
  // check that finishes after the user left must not pull them to a result.
  const mounted = useMounted();

  const start = useCallback(async () => {
    const { photoBytes, proof } = checkSession.get();
    if (!photoBytes) {
      router.replace('/check/choose');
      return;
    }
    setError(null);
    try {
      const { verdict, extras } = await runCheck(photoBytes, proof, setStep);
      if (!mounted.current) return;
      if (verdict.state === 'unreachable') {
        // Never shown as state 4 (PRD 9).
        setUnreachable(true);
        return;
      }
      checkSession.set({ verdict, extras });
      router.replace('/check/result');
    } catch (e) {
      setError(messageFor(e));
    }
  }, [mounted]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start();
  }, [start]);

  const idx = step ? ORDER.indexOf(step) : -1;
  return (
    <Screen title={c.progressTitle}>
      <Stack.Screen options={{ title: '' }} />
      <OnPhoneBadge />
      <ProgressBar value={(idx + 1) / ORDER.length} label={c.progressTitle} />
      <StepList steps={ORDER.map((k) => ({ key: k, label: c.steps[k] }))} current={step} />
      {error ? (
        <>
          <Text style={formStyles.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
          <Button label={c.another} onPress={() => router.replace('/check/choose')} />
        </>
      ) : null}
      <UnreachableSheet
        visible={unreachable}
        onRetry={() => {
          setUnreachable(false);
          void start();
        }}
        onClose={() => {
          setUnreachable(false);
          router.back();
        }}
      />
    </Screen>
  );
}
