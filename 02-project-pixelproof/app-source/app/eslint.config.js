// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'android/*', 'ios/*', 'coverage/*'],
  },
  {
    rules: {
      // Security-relevant randomness must come from expo-crypto (CLAUDE.md).
      'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Use expo-crypto getRandomBytes.' }],
    },
  },
]);
