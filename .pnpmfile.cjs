/**
 * pnpm install hook that swaps `react-native` for the community
 * `react-native-tvos` fork when EXPO_TV=1 is set at install time.
 *
 * Mobile install (no env var):   react-native stays as published
 * TV install (EXPO_TV=1):        react-native resolves to
 *                                 npm:react-native-tvos@0.88.1-0
 *
 * The hook runs for every package pnpm considers — direct deps AND transitive
 * deps that pull in react-native. Rewriting all of them ensures autolinking
 * sees a single consistent version across the tree.
 *
 * Switching between mobile and TV therefore requires re-running
 * `pnpm install` with the appropriate EXPO_TV value. See docs/tv-architecture.md
 * for the full build workflow.
 */

const TV_PACKAGE = 'react-native-tvos';
// Pin to the exact tag we validated against. Bump this alongside the
// upstream `react-native` version in package.json (e.g. RN 0.89 → 0.89.0-0).
const TV_VERSION = '0.88.1-0';

function readPackage(pkg /*, context */) {
  if (process.env.EXPO_TV !== '1') return pkg;
  // Only swap when we're installing for Apple TV / tvOS. Android TV uses
  // the standard `react-native` package — pulling the fork in creates
  // doppelganger entries in node_modules/.pnpm (one for each variant), and
  // the Android Gradle autolinking plugin picks the wrong one, which shows
  // up as "cannot find symbol" errors in PackageList.java.
  if (process.env.EXPO_TV_PLATFORM && process.env.EXPO_TV_PLATFORM !== 'ios') {
    return pkg;
  }

  // Rewrite any dependency on `react-native` to point at the fork via an
  // npm alias — autolinking + Metro + Pod install all see the fork but
  // import paths remain `react-native`, so no code changes are needed.
  const swap = (bucket) => {
    if (!bucket) return;
    if (bucket['react-native']) {
      bucket['react-native'] = `npm:${TV_PACKAGE}@${TV_VERSION}`;
    }
  };
  swap(pkg.dependencies);
  swap(pkg.devDependencies);
  swap(pkg.peerDependencies);

  return pkg;
}

module.exports = {
  hooks: { readPackage },
};
