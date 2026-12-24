// Runs a user action and routes failures to the right system sheet:
// key problems → "Signing key unavailable", network → "Can't reach the
// creator directory", anything else → a calm inline message.
import { useCallback, useRef, useState } from 'react';

import { messageFor } from '@/account/actions';
import { ApiError } from '@/api';
import { KeyUnavailableError, type KeyUnavailableReason } from '@/crypto/keys';
import { KeyUnavailableSheet, UnreachableSheet } from '@/ui/KeySheet';

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keyReason, setKeyReason] = useState<KeyUnavailableReason | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const last = useRef<(() => Promise<void>) | null>(null);
  // A ref, not `busy`: a double tap on Confirm reaches here twice before the
  // re-render, and two signed actions would mean two unlock prompts.
  const running = useRef(false);

  const run = useCallback(async (fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    last.current = fn;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      if (e instanceof KeyUnavailableError) setKeyReason(e.reason);
      else if (e instanceof ApiError && e.isNetwork) setUnreachable(true);
      else setError(messageFor(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  const retry = () => {
    setKeyReason(null);
    setUnreachable(false);
    if (last.current) void run(last.current);
  };

  const sheets = (
    <>
      <KeyUnavailableSheet reason={keyReason} onRetry={retry} onClose={() => setKeyReason(null)} />
      <UnreachableSheet visible={unreachable} onRetry={retry} onClose={() => setUnreachable(false)} />
    </>
  );

  return { run, busy, error, setError, sheets };
}
