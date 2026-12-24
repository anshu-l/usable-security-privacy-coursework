import { useEffect, useState } from 'react';
import { BackHandler, Image, Text } from 'react-native';
import { router, Stack } from 'expo-router';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';

import { messageFor } from '@/account/actions';
import { copy } from '@/copy';
import { getProtectedPhoto } from '@/db/local';
import { buildProofFile, writeProofFile } from '@/protect/pipeline';
import { account } from '@/state/account';
import { protectSession } from '@/state/sessions';
import { OnPhoneBadge } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { formStyles } from '@/ui/formStyles';
import { Body, Screen, SectionTitle } from '@/ui/Screen';
import { radius } from '@/ui/theme';

export default function ProtectDone() {
  const c = copy.protect;
  const r = protectSession.use().result;
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState(false);

  // Android back from here would land on "Ready" with the photo already used;
  // go home instead, like the button.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      router.dismissTo('/home');
      return true;
    });
    return () => sub.remove();
  }, []);

  if (!r) {
    return (
      <Screen title={c.doneTitle}>
        <Button label={c.home} onPress={() => router.dismissTo('/home')} />
      </Screen>
    );
  }

  async function share() {
    setError(null);
    try {
      await Sharing.shareAsync(r!.fileUri, { mimeType: 'image/jpeg', dialogTitle: c.share });
    } catch (e) {
      setError(messageFor(e));
    }
  }

  async function save() {
    setError(null);
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true);
      if (!perm.granted) return;
      await MediaLibrary.Asset.create(r!.fileUri);
      setInfo(c.saved);
    } catch (e) {
      setError(messageFor(e));
    }
  }

  async function exportProof() {
    setError(null);
    try {
      const p = await getProtectedPhoto(r!.photoId);
      const pub = account.get().publicKey;
      if (!p || !pub) throw new Error('missing local record');
      const uri = writeProofFile(buildProofFile(p, pub));
      await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: c.exportProof });
    } catch (e) {
      setError(messageFor(e));
    }
  }

  return (
    <Screen title={c.doneTitle}>
      <Stack.Screen options={{ title: '', headerBackVisible: false }} />
      <OnPhoneBadge />
      <Image
        source={{ uri: r.fileUri }}
        style={{ width: '100%', aspectRatio: r.width / r.height, borderRadius: radius.md }}
        accessibilityLabel="Your protected photo"
        resizeMode="contain"
      />
      <Body>{r.sealOnly ? copy.sheets.hardToProtect.sealOnlyHint : c.doneBody}</Body>
      <Button label={c.share} onPress={share} />
      <Button label={c.saveGallery} onPress={save} variant="secondary" />
      {info ? <Body muted>{info}</Body> : null}
      {error ? <Text style={formStyles.error}>{error}</Text> : null}
      <Button
        label={`${c.advanced} ${advanced ? '▴' : '▾'}`}
        variant="text"
        onPress={() => setAdvanced((v) => !v)}
        accessibilityLabel={c.advanced}
      />
      {advanced ? (
        <>
          <SectionTitle>{c.advanced}</SectionTitle>
          <Body muted>{c.exportProofHint}</Body>
          <Button label={c.exportProof} onPress={exportProof} variant="secondary" />
        </>
      ) : null}
      <Button label={c.home} variant="text" onPress={() => router.dismissTo('/home')} />
    </Screen>
  );
}
