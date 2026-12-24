import { renderHook } from '@testing-library/react-native';

import { useSingleFlight } from '@/ui/useSingleFlight';

test('a double tap runs the handler once while it is in flight, and again after it finishes', async () => {
  let calls = 0;
  let release!: () => void;
  const { result } = await renderHook(() =>
    useSingleFlight(async () => {
      calls++;
      await new Promise<void>((r) => (release = r));
    }),
  );
  const a = result.current();
  const b = result.current();
  expect(calls).toBe(1);
  release();
  await Promise.all([a, b]);
  const c = result.current();
  expect(calls).toBe(2);
  release();
  await c;
});
