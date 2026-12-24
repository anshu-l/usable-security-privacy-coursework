import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Text } from 'react-native';
import { router, Stack } from 'expo-router';

import { messageFor, translateKeyError } from '@/account/actions';
import { ApiError } from '@/api';
import { copy } from '@/copy';
import { KeyUnavailableError, type KeyUnavailableReason } from '@/crypto/keys';
import { runProtect, type UiStage } from '@/protect/pipeline';
import { protectSession } from '@/state/sessions';
import { OnPhoneBadge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { formStyles } from '@/ui/formStyles';
import { KeyUnavailableSheet, UnreachableSheet } from '@/ui/KeySheet';
import { ProgressBar } from '@/ui/ProgressBar';
import { Body, Screen } from '@/ui/Screen';
import { Sheet } from '@/ui/Sheet';
import { StepList } from '@/ui/StepList';
import { useMounted } from '@/ui/useSingleFlight';

const ORDER: UiStage[] = ['prepare', 'embed', 'encode', 'verify-exact', 'verify-whatsapp', 'seal', 'send', 'done'];
const SEAL_ONLY_ORDER: UiStage[] = ['prepare', 'encode', 'seal', 'send', 'done'];

type Hard = 'too-small' | 'not-detectable' | 'quality-floor';

export default function ProtectProgress() {
  const c = copy.protect;
  const s = protectSession.use();
  const [stage, setStage] = useState<UiStage | null>(null);
  const [round, setRound] = useState(1);
  const [hard, setHard] = useState<Hard | null>(null);
  const [keyReason, setKeyReason] = useState<KeyUnavailableReason | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const [running, setRunning] = useState(false);
  const mounted = useMounted();
  const order = s.sealOnly ? SEAL_ONLY_ORDER : ORDER;

  // Android back while protecting would leave the run going in the background
  // (it cannot be cancelled once the record may be on its way) and it would
  // later replace whatever screen the user had moved to. Back is held until
  // the run ends; the sheets below then offer a way out.
  useEffect(() => {
    if (!running) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [running]);

  const start = useCallback(async () => {
    const img = protectSession.get().image;
    if (!img) {
      router.replace('/protect/choose');
      return;
    }
    setError(null);
    setRunning(true);
    try {
      const out = await runProtect(img, {
        sealOnly: protectSession.get().sealOnly,
        unlockReason: c.unlockReason,
        onStage: (st, r) => {
          setStage(st);
          setRound(r);
        },
      });
      if (out.kind === 'hard') {
        setHard(out.reason);
        return;
      }
      const p = out.photo;
      protectSession.set({
        result: { photoId: p.photo_id, fileUri: p.file_uri ?? '', width: p.width, height: p.height, sealOnly: !!p.sealed_without_mark },
        image: null,
      });
      if (mounted.current) router.replace('/protect/done');
    } catch (raw) {
      const e = await translateKeyError(raw);
      if (e instanceof KeyUnavailableError) setKeyReason(e.reason);
      else if (e instanceof ApiError && e.isNetwork) setUnreachable(true);
      else setError(messageFor(e));
    } finally {
      setRunning(false);
    }
  }, [c.unlockReason, mounted]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start();
  }, [start]);

  const idx = stage ? order.indexOf(stage) : -1;
  const steps = order.filter((k) => k !== 'done').map((k) => ({ key: k, label: c.stages[k] }));
  const h = copy.sheets.hardToProtect;
  const retry = () => {
    setKeyReason(null);
    setUnreachable(false);
    void start();
  };

  return (
    <Screen title={c.progressTitle}>
      <Stack.Screen options={{ title: '', headerBackVisible: false, gestureEnabled: false }} />
      <OnPhoneBadge />
      <ProgressBar value={idx < 0 ? 0 : (idx + 1) / order.length} label={c.progressTitle} />
      <StepList steps={steps} current={stage} />
      {round > 1 && stage && stage !== 'seal' && stage !== 'send' ? <Body muted>{c.round(round)}</Body> : null}
      {error ? (
        <>
          <Text style={formStyles.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
          <Button label={copy.sheets.error.retry} onPress={retry} />
          <Button label={copy.common.back} variant="text" onPress={() => router.back()} />
        </>
      ) : null}

      <Sheet
        visible={hard !== null}
        title={h.title}
        body={hard ? `${h.body} ${h.reasons[hard]}` : h.body}
        onClose={() => router.back()}
        actions={[
          ...(hard !== 'too-small'
            ? [
                {
                  label: h.sealOnly,
                  onPress: () => {
                    setHard(null);
                    protectSession.set({ sealOnly: true });
                    setStage(null);
                    void start();
                  },
                  variant: 'secondary' as const,
                },
              ]
            : []),
          { label: h.choose, onPress: () => router.replace('/protect/choose') },
        ]}
      >
        {hard !== 'too-small' ? <Body muted>{h.sealOnlyHint}</Body> : null}
      </Sheet>
      <KeyUnavailableSheet reason={keyReason} onRetry={retry} onClose={() => router.back()} />
      <UnreachableSheet visible={unreachable} onRetry={retry} onClose={() => router.back()} />
    </Screen>
  );
}
