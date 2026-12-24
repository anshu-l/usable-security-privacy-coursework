// File pickers. The check flow needs the exact received bytes (state 1 is a
// SHA-256 match), so it always uses the document picker. Protect uses the
// image picker only once S0 shows it does not re-encode (config flag).
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';

export interface Picked {
  bytes: Uint8Array;
  name: string | null;
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/*'];

export async function pickImageDocument(): Promise<Picked | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: IMAGE_TYPES, copyToCacheDirectory: true, multiple: false });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  return { bytes: await new File(a.uri).bytes(), name: a.name ?? null };
}

export async function pickImageGallery(): Promise<Picked | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false, exif: false });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  return { bytes: await new File(a.uri).bytes(), name: a.fileName ?? null };
}

export async function pickTextDocument(): Promise<{ text: string; name: string | null } | null> {
  // Some file managers report .json as octet-stream, so accept anything and validate the content.
  const r = await DocumentPicker.getDocumentAsync({ type: ['application/json', '*/*'], copyToCacheDirectory: true, multiple: false });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  const f = new File(a.uri);
  if (f.size > 64 * 1024) return { text: '', name: a.name ?? null };
  return { text: await f.text(), name: a.name ?? null };
}
