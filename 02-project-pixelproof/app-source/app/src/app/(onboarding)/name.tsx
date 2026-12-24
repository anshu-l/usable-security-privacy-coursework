import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';

import { messageFor, updateDisplay } from '@/account/actions';
import { copy } from '@/copy';
import { displayNameProblem } from '@/lib/validate';
import { account } from '@/state/account';
import { Button } from '@/ui/Button';
import { formStyles } from '@/ui/formStyles';
import { Body, Screen } from '@/ui/Screen';
import { useSingleFlight } from '@/ui/useSingleFlight';
import { colors, font, minTouch, radius, space } from '@/ui/theme';

type Choice = 'name' | 'pseudonym' | 'hidden';

export default function NameScreen() {
  const c = copy.name;
  const { from } = useLocalSearchParams<{ from?: string }>();
  const a = account.use();
  const [choice, setChoice] = useState<Choice>(a.displayMode === 'named' ? 'name' : 'hidden');
  const [text, setText] = useState(a.displayName ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const finish = () => (from === 'profile' ? router.back() : router.replace('/home'));

  const save = useSingleFlight(async () => {
    const named = choice !== 'hidden';
    const problem = named ? displayNameProblem(text) : null;
    if (problem) {
      setError(problem === 'invisible' ? c.invalidInvisible : c.invalid);
      return;
    }
    if (!named && a.displayMode === 'hidden') {
      finish(); // nothing changes, so no unlock prompt
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateDisplay(named ? 'named' : 'hidden', named ? text : null);
      finish();
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  });

  const options: [Choice, string][] = [
    ['name', c.optName],
    ['pseudonym', c.optPseudonym],
    ['hidden', c.optHidden],
  ];

  return (
    <Screen title={c.title}>
      <Stack.Screen options={{ title: '' }} />
      <Body>{c.body}</Body>
      <View accessibilityRole="radiogroup">
        {options.map(([k, label]) => (
          <Pressable
            key={k}
            onPress={() => setChoice(k)}
            accessibilityRole="radio"
            accessibilityState={{ checked: choice === k }}
            accessibilityLabel={label}
            style={[styles.option, choice === k && styles.optionOn]}
          >
            <Text style={styles.radio}>{choice === k ? '◉' : '○'}</Text>
            <Text style={styles.optionText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {choice !== 'hidden' ? (
        <>
          <Text style={formStyles.label}>{c.label}</Text>
          <TextInput
            style={formStyles.input}
            value={text}
            onChangeText={setText}
            maxLength={40}
            accessibilityLabel={c.label}
            autoCapitalize="words"
          />
          <Body muted>{c.asTyped}</Body>
        </>
      ) : (
        <Body muted>{c.hiddenPreview}</Body>
      )}
      {error ? (
        <Text style={formStyles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Button label={busy ? copy.common.loading : c.save} onPress={save} disabled={busy} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: minTouch,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    marginVertical: space.xs,
    gap: space.sm,
  },
  optionOn: { borderColor: colors.primary, backgroundColor: colors.surface },
  radio: { fontSize: font.headline, color: colors.primary },
  optionText: { fontSize: font.body, color: colors.text, flexShrink: 1 },
});
