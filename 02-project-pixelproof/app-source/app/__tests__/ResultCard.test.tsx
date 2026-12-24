import { render, screen } from '@testing-library/react-native';

import { ResultCard } from '@/ui/ResultCard';

const kabir = { displayMode: 'named' as const, displayName: 'Kabir Mehta', creatorCode: 'KM7F2A' };

describe('ResultCard', () => {
  test.each([1, 2, 3, 4, 5] as const)('state %i snapshot', async (state) => {
    const r = await render(<ResultCard state={state} creator={state === 4 ? null : kabir} protectedAt="2026-10-18T10:42:08Z" />);
    expect(r.toJSON()).toMatchSnapshot();
  });

  test('state 2 A/B variant', async () => {
    await render(<ResultCard state={2} creator={kabir} protectedAt="2026-10-18T10:42:08Z" state2Variant="quality_changed" />);
    expect(screen.getByText('From Kabir Mehta – quality changed')).toBeTruthy();
  });

  test('hidden creator and saved-record badge', async () => {
    await render(
      <ResultCard state={1} creator={{ displayMode: 'hidden', displayName: null, creatorCode: 'KM7F2A' }} protectedAt="2026-10-18T10:42:08Z" usedSavedRecord />,
    );
    expect(screen.getByText('Protected by A PixelProof creator (name hidden)')).toBeTruthy();
    expect(screen.getByText('Using a saved record')).toBeTruthy();
    expect(screen.getByText('Name chosen by the creator · email confirmed')).toBeTruthy();
    expect(screen.getByText('Creator code KM7F2A')).toBeTruthy();
  });

  test('every state shows meaning and a does-not-mean line; state 4 shows no creator', async () => {
    await render(<ResultCard state={4} creator={kabir} protectedAt={null} />);
    expect(screen.getByText('This does NOT mean the photo is fake or made by AI.')).toBeTruthy();
    expect(screen.queryByText(/Kabir/)).toBeNull();
  });

  test('headline is exposed as an accessible header', async () => {
    await render(<ResultCard state={5} creator={kabir} protectedAt="2026-10-18T10:42:08Z" />);
    expect(screen.getByRole('header', { name: "Result: Mark found – content doesn't match" })).toBeTruthy();
  });
});
