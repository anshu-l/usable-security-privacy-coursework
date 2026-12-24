// Hidden on-phone parity check (PRD 15, S4): embed → encode → decode →
// detect on a bundled sample, plus the EXIF-orientation fixture. Dev only.
import { useState } from 'react';
import { Text } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { detect, dhash64, embed, photoIdFromBytes, protect } from '@pixelproof/wm-core';

import { OUTPUT_QUALITY } from '@/config';
import { randomBytes, sha256HexAsync } from '@/crypto/hash';
import { decodeWithInfo, skiaCodec } from '@/image/skiaCodec';
import { Button } from '@/ui/Button';
import { Screen } from '@/ui/Screen';

async function loadAsset(mod: number): Promise<Uint8Array> {
  const a = Asset.fromModule(mod);
  await a.downloadAsync();
  return new File(a.localUri ?? a.uri).bytes();
}

export default function SelfTest() {
  const [lines, setLines] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  if (!__DEV__) return <Redirect href="/" />;

  async function run() {
    setBusy(true);
    const out: string[] = [];
    const log = (s: string) => {
      out.push(s);
      setLines([...out]);
    };
    const time = async <T,>(label: string, fn: () => Promise<T> | T): Promise<T> => {
      const t0 = performance.now();
      const r = await fn();
      log(`${label}: ${(performance.now() - t0).toFixed(0)} ms`);
      return r;
    };
    try {
      const bytes = await loadAsset(require('../../../assets/selftest/sample.jpg'));
      log(`sample: ${bytes.length} bytes, sha256 ${(await sha256HexAsync(bytes)).slice(0, 16)}…`);
      const { img } = await time('decode', () => decodeWithInfo(bytes));
      log(`decoded ${img.width}×${img.height}, dHash ${dhash64(img)}`);
      const id = photoIdFromBytes(randomBytes(8));
      log(`photo id ${id}`);
      const marked = await time('embed (rung 0)', () => embed(img, id, { rung: 0 }));
      const jpg = await time(`encode JPEG ${OUTPUT_QUALITY}`, () => skiaCodec.encodeJpeg(marked, OUTPUT_QUALITY));
      const back = await time('decode marked', () => skiaCodec.decode(jpg));
      const det = await time('detect', () => detect(back));
      log(`detect: found=${det.found} id=${det.photoId} match=${det.photoId === id} rung=${det.rung} BER=${det.bitErrorRate?.toFixed(3)}`);
      const small = await time('WhatsApp-like resize 1600', () => skiaCodec.resizeLongEdge(back, 1600));
      const q60 = await time('encode JPEG 60', () => skiaCodec.encodeJpeg(small, 60));
      const det2 = detect(await skiaCodec.decode(q60));
      log(`after WhatsApp-like copy: found=${det2.found} match=${det2.photoId === id}`);
      const p = await time('full protect()', () => protect(img, photoIdFromBytes(randomBytes(8)), skiaCodec));
      log(`protect ok=${p.ok} rung=${p.rung} rounds=${p.rounds} psnr=${p.psnrDb?.toFixed(1)}`);

      const o6 = await loadAsset(require('../../../assets/selftest/orient6.jpg'));
      const { img: oi, info } = await decodeWithInfo(o6);
      log(
        `orientation fixture: exif=${info.orientation} decoded ${oi.width}×${oi.height} (expect 1024×768) manual=${info.manuallyOriented} dHash diff vs sample=${dhash64(oi) === dhash64(img) ? 0 : 'see harness'}`,
      );
      log('done');
    } catch (e) {
      log(`FAILED: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title="Self-test">
      <Stack.Screen options={{ title: 'Dev self-test' }} />
      <Button label={busy ? 'Running…' : 'Run self-test'} onPress={run} disabled={busy} />
      {lines.map((l, i) => (
        <Text key={i} style={{ fontFamily: 'monospace', fontSize: 13 }} selectable>
          {l}
        </Text>
      ))}
    </Screen>
  );
}
