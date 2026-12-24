// Home reads only the local database: no network call, no unlock prompt.
import { useCallback, useState } from 'react';
import { router, Stack, useFocusEffect } from 'expo-router';

import { copy } from '@/copy';
import { listProtectedPhotos, type ProtectedPhoto } from '@/db/local';
import { Button } from '@/ui/Button';
import { PhotoRow } from '@/ui/PhotoRow';
import { Body, Screen, SectionTitle } from '@/ui/Screen';

export default function Home() {
  const [photos, setPhotos] = useState<ProtectedPhoto[]>([]);
  useFocusEffect(
    useCallback(() => {
      listProtectedPhotos().then(setPhotos).catch(() => setPhotos([]));
    }, []),
  );
  const h = copy.home;
  return (
    <Screen>
      <Stack.Screen
        options={{
          title: h.title,
          headerRight: () => (
            <Button label={h.profile} variant="text" onPress={() => router.push('/profile')} />
          ),
        }}
      />
      <Button label={h.protect} onPress={() => router.push('/protect/choose')} />
      <Button label={h.check} onPress={() => router.push('/check/choose')} variant="secondary" />
      <SectionTitle>{h.myPhotos}</SectionTitle>
      {photos.length === 0 ? <Body muted>{h.empty}</Body> : photos.map((p) => <PhotoRow key={p.photo_id} p={p} />)}
    </Screen>
  );
}
