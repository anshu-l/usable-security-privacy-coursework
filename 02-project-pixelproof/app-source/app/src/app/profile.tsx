// Profile and privacy (screen 4.1). Opens from local data; every change is
// one explicit, signed action with one unlock.
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { router, Stack, useFocusEffect } from 'expo-router';

import { deleteAccount, refreshProfile, replaceKey, restoreList, unpublish } from '@/account/actions';
import { client } from '@/api';
import { CLOCK_SKEW_NOTE_S } from '@/config';
import { copy, creatorDisplayName } from '@/copy';
import { listProtectedPhotos, type ProtectedPhoto } from '@/db/local';
import { account } from '@/state/account';
import { Badge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { formStyles } from '@/ui/formStyles';
import { PhotoRow } from '@/ui/PhotoRow';
import { Body, Screen, SectionTitle } from '@/ui/Screen';
import { Sheet } from '@/ui/Sheet';
import { useAction } from '@/ui/useAction';

type Confirm = { title: string; body: string; run: () => Promise<void> } | null;

export default function Profile() {
  const p = copy.profile;
  const a = account.use();
  const [photos, setPhotos] = useState<ProtectedPhoto[]>([]);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [info, setInfo] = useState<string | null>(null);
  const action = useAction();

  const reload = useCallback(() => {
    listProtectedPhotos().then(setPhotos).catch(() => setPhotos([]));
  }, []);
  useFocusEffect(reload);

  const offset = client.clockOffset;
  const skewed = offset !== null && Math.abs(offset) > CLOCK_SKEW_NOTE_S;

  const ask = (title: string, body: string, run: () => Promise<void>) => setConfirm({ title, body, run });

  return (
    <Screen title={p.title}>
      <Stack.Screen options={{ title: '' }} />

      <SectionTitle>{p.shownAs}</SectionTitle>
      <Body>{creatorDisplayName(a)}</Body>
      <Body muted>{copy.creator.nameSuffix}</Body>
      <Button label={p.editName} variant="secondary" onPress={() => router.push({ pathname: '/name', params: { from: 'profile' } })} />

      <SectionTitle>{p.creatorCode}</SectionTitle>
      <Text style={{ fontSize: 28, fontWeight: '800', letterSpacing: 4 }} accessibilityLabel={`${p.creatorCode}: ${(a.creatorCode ?? '').split('').join(' ')}`}>
        {a.creatorCode ?? '—'}
      </Text>
      <Body muted>{p.creatorCodeHint}</Body>
      {a.emailHint ? <Body muted>{p.email(a.emailHint)}</Body> : null}

      <SectionTitle>{p.keyStatus}</SectionTitle>
      <Body>{a.keyStatus === 'revoked' ? p.keyRevoked : p.keyActive}</Body>
      <Badge label={a.keyMode === 'app-lock' ? p.keyProtectedApp : p.keyProtectedKeystore} tone={a.keyMode === 'app-lock' ? 'grey' : 'teal'} />
      {skewed ? <Body muted>{p.clockNote}</Body> : null}
      <Button label={p.refresh} variant="text" onPress={() => action.run(async () => void (await refreshProfile()))} />
      <Button
        label={p.replaceKey}
        variant="secondary"
        accessibilityHint={p.replaceKeyBody}
        onPress={() => ask(p.replaceKey, p.replaceKeyBody, async () => replaceKey())}
      />

      <SectionTitle>{copy.home.myPhotos}</SectionTitle>
      <Button
        label={p.restore}
        variant="secondary"
        accessibilityHint={p.restoreBody}
        onPress={() =>
          action.run(async () => {
            const n = await restoreList();
            setInfo(p.restored(n));
            reload();
          })
        }
      />
      {info ? <Body muted>{info}</Body> : null}
      {photos.map((ph) => (
        <PhotoRow
          key={ph.photo_id}
          p={ph}
          right={
            ph.status !== 'unpublished' ? (
              <View>
                <Button
                  label={p.unpublish}
                  variant="text"
                  accessibilityLabel={`${p.unpublish} photo ${ph.photo_id}`}
                  onPress={() =>
                    ask(p.unpublish, p.unpublishBody, async () => {
                      await unpublish(ph.photo_id);
                      reload();
                    })
                  }
                />
              </View>
            ) : null
          }
        />
      ))}

      <SectionTitle>{p.deleteAccount}</SectionTitle>
      <Body muted>{p.deleteBody}</Body>
      <Button
        label={p.deleteAccount}
        variant="secondary"
        onPress={() =>
          ask(p.deleteAccount, p.deleteBody, async () => {
            await deleteAccount();
            router.replace('/welcome');
          })
        }
      />

      {__DEV__ ? <Button label={p.selfTest} variant="text" onPress={() => router.push('/dev/selftest')} /> : null}

      {action.error ? (
        <Text style={formStyles.error} accessibilityLiveRegion="polite">
          {action.error}
        </Text>
      ) : null}
      {action.sheets}
      <Sheet
        visible={confirm !== null}
        title={confirm?.title ?? ''}
        body={confirm?.body}
        onClose={() => setConfirm(null)}
        actions={[
          {
            label: p.confirm,
            onPress: () => {
              const c = confirm;
              setConfirm(null);
              if (c) void action.run(c.run);
            },
          },
          { label: p.cancel, onPress: () => setConfirm(null), variant: 'text' },
        ]}
      />
    </Screen>
  );
}
