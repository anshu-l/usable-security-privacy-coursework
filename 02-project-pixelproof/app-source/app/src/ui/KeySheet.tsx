// "Signing key unavailable" system sheet (PRD 6): retry or recover.
import { router } from 'expo-router';

import { copy } from '@/copy';
import type { KeyUnavailableReason } from '@/crypto/keys';
import { Sheet } from '@/ui/Sheet';

export function KeyUnavailableSheet({
  reason,
  onRetry,
  onClose,
}: {
  reason: KeyUnavailableReason | null;
  onRetry: () => void;
  onClose: () => void;
}) {
  const s = copy.sheets.keyUnavailable;
  const actions = [{ label: s.retry, onPress: onRetry }];
  if (reason === 'missing') {
    actions.push({
      label: s.recover,
      onPress: () => {
        onClose();
        router.push('/(onboarding)/phone');
      },
    });
  }
  return (
    <Sheet
      visible={reason !== null}
      title={s.title}
      body={reason ? `${s.body} ${s[reason]}` : s.body}
      onClose={onClose}
      actions={[...actions, { label: s.close, onPress: onClose, variant: 'text' as const }]}
    />
  );
}

export function UnreachableSheet({ visible, onRetry, onClose }: { visible: boolean; onRetry: () => void; onClose: () => void }) {
  const s = copy.sheets.unreachable;
  return (
    <Sheet
      visible={visible}
      title={s.title}
      body={`${s.body}\n\n${s.hint}`}
      onClose={onClose}
      actions={[
        { label: s.retry, onPress: onRetry },
        { label: s.close, onPress: onClose, variant: 'text' },
      ]}
    />
  );
}
