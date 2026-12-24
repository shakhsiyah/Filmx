// TV / mobile detection. Build-time flag is the primary signal; falls back
// to Platform.isTV for real Apple TV / Android TV hardware, and (on Android
// only) to expo-device as a last resort for TV emulators that don't flip
// Platform.isTV.
//
// The device-type fallback is restricted to Android because iOS phones were
// occasionally misreported as TV by expo-device — we must never render the
// TV tree on an iPhone.

import { Platform } from 'react-native';
import * as Device from 'expo-device';

const DEBUG_TV = true;

let logged = false;
const logOnce = (reason: string, result: boolean) => {
  if (!DEBUG_TV || logged) return;
  logged = true;
  // eslint-disable-next-line no-console
  console.log('[isTVDevice]', {
    result,
    reason,
    EXPO_PUBLIC_TV: process.env.EXPO_PUBLIC_TV,
    platformIsTV: Platform.isTV,
    platformOS: Platform.OS,
    deviceType: Device.deviceType,
    deviceTypeTV: Device.DeviceType.TV,
    modelName: Device.modelName,
  });
};

export const isTVDevice = (): boolean => {
  if (process.env.EXPO_PUBLIC_TV === '1') { logOnce('env', true); return true; }
  if (Platform.isTV) { logOnce('platform.isTV', true); return true; }
  if (Platform.OS === 'android' && Device.deviceType === Device.DeviceType.TV) {
    logOnce('android device-type TV', true);
    return true;
  }
  logOnce('fallback mobile', false);
  return false;
};
