import { useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { router, Stack } from 'expo-router';

import { messageFor } from '@/account/actions';
import { ApiError } from '@/api';
import { IMAGE_PICKER_PRESERVES_BYTES } from '@/config';
import { copy } from '@/copy';
import { pickImageDocument, pickImageGallery, type Picked } from '@/lib/pick';
import { preparePhoto } from '@/protect/pipeline';
import { protectSession } from '@/state/sessions';
import { OnPhoneBadge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { formStyles } from '@/ui/formStyles';
import { UnreachableSheet } from '@/ui/KeySheet';
import { Body, Screen } from '@/ui/Screen';
import { Sheet } from '@/ui/Sheet';
import { colors } from '@/ui/theme';
import { useSingleFlight } from '@/ui/useSingleFlight';

export default function ProtectChoose() {
  const c = copy.protect;
  const s = protectSession.use();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [lastPick, setLastPick] = useState<Picked | null>(null);

  async function analyse(p: Picked) {
    setBusy(true);
    setError(null);
    try {
      protectSession.reset();
      const prepared = await preparePhoto(p.bytes, p.name);
      protectSession.set(prepared);
      if (!prepared.existingMark) router.push('/protect/ready');
    } catch (e) {
      if (e instanceof ApiError && e.isNetwork) setUnreachable(true);
      else setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  }

  const pick = useSingleFlight(async (from: 'document' | 'gallery') => {
    setError(null);
    try {
      const p = from === 'document' ? await pickImageDocument() : await pickImageGallery();
      if (!p) return;
      setLastPick(p);
      await analyse(p);
    } catch (e) {
      setError(messageFor(e));
    }
  });

  const mark = s.existingMark;
  const ex = copy.sheets.existingMark;

  return (
    <Screen title={c.chooseTitle}>
      <Stack.Screen options={{ title: '' }} />
      <OnPhoneBadge />
      <Body>{c.chooseBody}</Body>
      <Button label={c.pickFile} onPress={() => pick('document')} disabled={busy} />
      {IMAGE_PICKER_PRESERVES_BYTES ? <Button label={c.pickGallery} onPress={() => pick('gallery')} disabled={busy} variant="secondary" /> : null}
      {busy ? (
        <>
          <ActivityIndicator color={colors.primary} accessibilityLabel={c.checkingMark} />
          <Body muted>{c.checkingMark}</Body>
        </>
      ) : null}
      {error ? (
        <Text style={formStyles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}

      <Sheet
        visible={!!mark}
        title={mark?.own ? ex.ownTitle : ex.otherTitle}
        body={mark ? (mark.own ? ex.ownBody : ex.otherBody(mark.creatorName)) : ''}
        onClose={() => protectSession.set({ existingMark: null, image: null })}
        actions={
          mark?.own
            ? [
                {
                  label: ex.continue,
                  onPress: () => {
                    protectSession.set({ existingMark: null });
                    router.push('/protect/ready');
                  },
                },
                { label: ex.cancel, onPress: () => protectSession.set({ existingMark: null, image: null }), variant: 'text' },
              ]
            : [{ label: ex.cancel, onPress: () => protectSession.set({ existingMark: null, image: null }) }]
        }
      />
      <UnreachableSheet
        visible={unreachable}
        onRetry={() => {
          setUnreachable(false);
          if (lastPick) void analyse(lastPick);
        }}
        onClose={() => setUnreachable(false)}
      />
    </Screen>
  );
}
