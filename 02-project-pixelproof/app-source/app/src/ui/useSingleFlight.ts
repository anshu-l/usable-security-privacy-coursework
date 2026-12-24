import { useCallback, useEffect, useRef } from 'react';

/**
 * Wraps an async handler so a second call while the first is running is
 * ignored. `disabled={busy}` alone is not enough: a double tap delivers both
 * presses before React re-renders the button, and for signed actions that
 * means two unlock prompts (Android allows one) or two records.
 */
export function useSingleFlight<A extends unknown[]>(fn: (...args: A) => Promise<void>): (...args: A) => Promise<void> {
  const running = useRef(false);
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  return useCallback(async (...args: A) => {
    if (running.current) return;
    running.current = true;
    try {
      await latest.current(...args);
    } finally {
      running.current = false;
    }
  }, []);
}

/** False once the screen has unmounted, so late async work does not navigate. */
export function useMounted(): { readonly current: boolean } {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
