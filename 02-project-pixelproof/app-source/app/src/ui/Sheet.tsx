// Bottom sheet for the three system sheets and confirmations.
import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/ui/Button';
import { colors, font, radius, space } from '@/ui/theme';

export interface SheetAction {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'text';
}

export function Sheet({
  visible,
  title,
  body,
  children,
  actions,
  onClose,
}: {
  visible: boolean;
  title: string;
  body?: string;
  children?: ReactNode;
  actions: SheetAction[];
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
      <View style={styles.sheet} accessibilityViewIsModal>
        <ScrollView>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          {body ? <Text style={styles.body}>{body}</Text> : null}
          {children}
          {actions.map((a) => (
            <Button key={a.label} label={a.label} onPress={a.onPress} variant={a.variant ?? 'primary'} />
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    maxHeight: '85%',
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: space.md,
  },
  title: { fontSize: font.headline, fontWeight: '700', color: colors.text, marginBottom: space.sm },
  body: { fontSize: font.body, color: colors.text, marginBottom: space.md, lineHeight: 22 },
});
