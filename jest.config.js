/** Jest config for the Expo / React Native app.
 *
 *  Uses the Expo preset so TypeScript + React Native imports resolve the
 *  same way they do in the app.
 *
 *  Dev dependencies (jest, jest-expo, @types/jest) are in package.json
 *  and the "test" script runs `jest`.
 *
 *  Run with `npm test`. No test may assert a fake enhancement success;
 *  see TESTING.md.
 */
module.exports = {
  preset: 'jest-expo',
  testMatch: ['**/__tests__/**/*.test.ts?(x)'],
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@unimodules/.*|unimodules|sentry-expo|native-base|react-native-svg)',
  ],
  collectCoverageFrom: [
    'src/utils/**/*.ts',
    'src/services/errors.ts',
    'src/services/fileManager.ts',
    'src/services/historyStore.ts',
  ],
};
