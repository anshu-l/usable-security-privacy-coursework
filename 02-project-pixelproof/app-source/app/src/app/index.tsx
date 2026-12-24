import { ActivityIndicator, View } from 'react-native';
import { Redirect } from 'expo-router';

import { account } from '@/state/account';
import { colors } from '@/ui/theme';

export default function Index() {
  const a = account.use();
  if (!a.loaded) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator accessibilityLabel="Loading" color={colors.primary} />
      </View>
    );
  }
  return <Redirect href={a.registered ? '/home' : '/welcome'} />;
}
