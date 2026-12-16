import { Platform, Linking, Alert } from 'react-native';

/**
 * Prompt the user to rate the app. Two-step strategy:
 *
 * 1. If StoreReview.isAvailableAsync + hasAction both return true, call
 *    requestReview() — iOS shows SKStoreReviewController, Android shows the
 *    Play In-App Review overlay. Both are native and non-dismissable-by-us.
 *
 * 2. If the native prompt isn't available (TestFlight, APK sideload, Expo
 *    Go, emulator) OR Apple/Google decides to throttle it on prod, fall
 *    back to opening the store's write-review URL directly. That always
 *    works as long as a Store app is installed.
 *
 * You cannot control WHETHER the native prompt appears on prod — Apple caps
 * it to 3 shows per year per user, Google is similarly opaque. The fallback
 * ensures the Profile row still does something even when the API no-ops.
 *
 * `expo-store-review` is lazy-required inside the function so a dev client
 * built BEFORE the package was installed still boots — the require throws
 * "Cannot find native module 'ExpoStoreReview'", we catch it, and fall
 * through to the URL fallback. Rebuild the native app to activate the
 * native prompt path.
 */

const APP_STORE_ID = '6837957853';
const PLAY_PACKAGE = 'com.originmax1.app';

export const rateApp = async (): Promise<void> => {
  // Explicit `catch (err)` binding — Hermes has had intermittent issues with
  // parameterless `catch {}` propagating errors out of their scope. We also
  // split the `require()` into its own inner try so a throw during module
  // evaluation (the "Cannot find native module 'ExpoStoreReview'" case) is
  // unambiguously isolated from the method calls below it.
  let StoreReview: any = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    StoreReview = require('expo-store-review');
  } catch (_err) {
    // Native module not in this dev-client build — skip straight to URL fallback.
    StoreReview = null;
  }
  if (StoreReview) {
    try {
      const available = await StoreReview.isAvailableAsync();
      const hasAction = await StoreReview.hasAction();
      if (available && hasAction) {
        await StoreReview.requestReview();
        return;
      }
    } catch (_err) {
      // StoreReview throttled or runtime error — fall through to URL fallback.
    }
  }

  // `itms-apps://` opens the App Store app directly (not Safari first).
  // `market://` is the Android equivalent for the Play Store app.
  const url = Platform.OS === 'ios'
    ? `itms-apps://itunes.apple.com/app/id${APP_STORE_ID}?action=write-review`
    : `market://details?id=${PLAY_PACKAGE}`;

  try {
    const can = await Linking.canOpenURL(url);
    if (can) {
      await Linking.openURL(url);
      return;
    }
    // Last-resort HTTPS fallback (desktop, unusual setups) so the tap is
    // never a no-op.
    const web = Platform.OS === 'ios'
      ? `https://apps.apple.com/app/id${APP_STORE_ID}?action=write-review`
      : `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE}`;
    const canWeb = await Linking.canOpenURL(web);
    if (canWeb) {
      await Linking.openURL(web);
      return;
    }
    // Simulator / unusual device with no store app AND no browser can
    // honour the URL. Tell the user explicitly instead of silently doing
    // nothing — matters mostly on the iOS Simulator where neither
    // itms-apps:// nor https://apps.apple.com resolves to anything.
    Alert.alert(
      'Not available here',
      'Open the App Store (or Play Store) on a real device to leave a review.',
    );
  } catch (_err) {
    Alert.alert(
      'Store unavailable',
      'Please leave a review from the App Store or Play Store directly.',
    );
  }
};
