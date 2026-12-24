import { router, Stack } from 'expo-router';

import { copy } from '@/copy';
import { account } from '@/state/account';
import { checkSession } from '@/state/sessions';
import { Button } from '@/ui/Button';
import { ResultCard } from '@/ui/ResultCard';
import { Body, Screen } from '@/ui/Screen';

export default function CheckResult() {
  const c = copy.check;
  const v = checkSession.use().verdict;
  if (!v || v.state === 'unreachable') {
    return (
      <Screen>
        <Button label={c.another} onPress={() => router.replace('/check/choose')} />
      </Screen>
    );
  }
  // Only notes that help a non-technical reader are shown here; the rest are under "Why this result?".
  const visibleNotes = v.notes.filter((n) => n === 'proof_for_different_file' || n === 'record_not_found' || n === 'proof_key_replaced');
  return (
    <Screen>
      <Stack.Screen options={{ title: '', headerBackVisible: false }} />
      <ResultCard state={v.state} creator={v.creator} protectedAt={v.protectedAt} usedSavedRecord={v.usedSavedRecord} />
      {visibleNotes.map((n) => (
        <Body key={n} muted>
          {copy.notes[n]}
        </Body>
      ))}
      <Button label={c.why} variant="secondary" onPress={() => router.push('/check/why')} />
      {v.state !== 4 ? <Button label={c.changed} variant="secondary" onPress={() => router.push('/check/changed')} /> : null}
      <Button
        label={c.another}
        onPress={() => {
          checkSession.reset();
          router.replace('/check/choose');
        }}
      />
      {/* Not '/': index redirects with replace, so it is never in the stack and
          dismissTo would push a second Home instead of returning to the first. */}
      <Button label={c.home} variant="text" onPress={() => router.dismissTo(account.get().registered ? '/home' : '/welcome')} />
    </Screen>
  );
}
