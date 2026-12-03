/**
 * Native bridge for FilmX Live Activities.
 *
 * iOS: delegates to the local `expo-live-activity` module (modules/expo-live-activity/).
 *      When the native module is not yet linked (first install on a dev build
 *      before the Widget Extension target was added in Xcode), every method
 *      falls back to a no-op so the manager cleanly reports isSupported()=false.
 *
 * Android: the Android "equivalent" is handled entirely by react-native-video
 *          v6's built-in MediaSession notification (see app/player.tsx —
 *          `showNotificationControls` and `metadata`). This bridge therefore
 *          reports isSupported()=false on Android so the manager short-
 *          circuits; nothing here interferes with the existing notification.
 */

import { Platform } from 'react-native';
import type {
  LiveActivityCommand,
  LiveActivityContent,
} from './LiveActivityTypes';

export type LiveActivityBridge = {
  isSupported: () => Promise<boolean>;
  hasPermission: () => Promise<boolean>;
  requestPermission: () => Promise<boolean>;
  start: (content: LiveActivityContent) => Promise<void>;
  update: (content: LiveActivityContent) => Promise<void>;
  end: () => Promise<void>;
  onCommand: (handler: (cmd: LiveActivityCommand) => void) => () => void;
};

// Resolve the Expo module lazily so Android (and any environment where the
// module isn't linked) just falls through to the stub below without throwing
// at module-load time.
// Imported by path: the local module isn't installed as a package, so the bare
// name 'expo-live-activity' doesn't resolve. Inside this try/catch Metro treats
// an unresolvable require as optional, so it failed silently and every call
// fell through to the no-op stub (isSupported() === false).
type NativeModuleShape = typeof import('../../modules/expo-live-activity');
let native: NativeModuleShape | null = null;

if (Platform.OS === 'ios') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    native = require('../../modules/expo-live-activity') as NativeModuleShape;
  } catch {
    native = null;
  }
}

const stub: LiveActivityBridge = {
  isSupported: async () => false,
  hasPermission: async () => false,
  requestPermission: async () => false,
  start: async () => {},
  update: async () => {},
  end: async () => {},
  onCommand: () => () => {},
};

const ios: LiveActivityBridge = {
  isSupported: () => native?.isSupported() ?? Promise.resolve(false),
  hasPermission: () => native?.hasPermission() ?? Promise.resolve(false),
  requestPermission: () => native?.requestPermission() ?? Promise.resolve(false),
  start: (content) => native?.startActivity(content) ?? Promise.resolve(),
  update: (content) => native?.updateActivity(content) ?? Promise.resolve(),
  end: () => native?.endActivity() ?? Promise.resolve(),
  onCommand: (handler) => {
    if (!native) return () => {};
    // Deliver any commands that queued while the app was suspended, then
    // start the live subscription so subsequent in-foreground taps flow
    // through immediately.
    void native.drainCommands().then((queued) => {
      for (const c of queued) handler(c as LiveActivityCommand);
    });
    const sub = native.addCommandListener(handler as any);
    return () => sub.remove();
  },
};

export const bridge: LiveActivityBridge = Platform.OS === 'ios' && native ? ios : stub;
