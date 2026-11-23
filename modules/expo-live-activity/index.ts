/**
 * TypeScript facade for the local Expo module. All methods delegate to the
 * Swift ExpoLiveActivityModule; the shape matches what services/liveActivity
 * expects from its native bridge.
 */

import { requireNativeModule, Platform, EventSubscription } from 'expo-modules-core';

type NativeModule = {
  isSupported(): Promise<boolean>;
  hasPermission(): Promise<boolean>;
  requestPermission(): Promise<boolean>;
  startActivity(payload: string): Promise<void>;
  updateActivity(payload: string): Promise<void>;
  endActivity(): Promise<void>;
  drainCommands(): Promise<string>;
  addListener(name: string): void;
  removeListeners(count: number): void;
};

let cachedModule: NativeModule | null = null;

function getModule(): NativeModule | null {
  if (cachedModule) return cachedModule;
  if (Platform.OS !== 'ios') return null;
  try {
    cachedModule = requireNativeModule<NativeModule>('ExpoLiveActivityModule');
    return cachedModule;
  } catch {
    // Not linked yet — Phase 3a didn't add the module to the main app target,
    // or we're running in a context without native modules (web / jest).
    return null;
  }
}

export async function isSupported(): Promise<boolean> {
  const m = getModule();
  return m ? m.isSupported() : false;
}

export async function hasPermission(): Promise<boolean> {
  const m = getModule();
  return m ? m.hasPermission() : false;
}

export async function requestPermission(): Promise<boolean> {
  const m = getModule();
  return m ? m.requestPermission() : false;
}

export async function startActivity(content: object): Promise<void> {
  const m = getModule();
  if (!m) return;
  await m.startActivity(JSON.stringify(content));
}

export async function updateActivity(content: object): Promise<void> {
  const m = getModule();
  if (!m) return;
  await m.updateActivity(JSON.stringify(content));
}

export async function endActivity(): Promise<void> {
  const m = getModule();
  if (!m) return;
  await m.endActivity();
}

/** Drains any commands queued by the Widget Extension while the app was
 *  suspended. Returns parsed commands; caller forwards them to the manager. */
export async function drainCommands(): Promise<Array<{ kind: string; at: number }>> {
  const m = getModule();
  if (!m) return [];
  const raw = await m.drainCommands();
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export type CommandEvent = { kind: 'open'; at: number };

/** Subscribes to live command events (fired while the app is running). */
export function addCommandListener(
  listener: (e: CommandEvent) => void,
): EventSubscription {
  const m = getModule();
  if (!m) return { remove: () => {} } as EventSubscription;
  // The Swift side emits events via the standard EventEmitter protocol.
  const { EventEmitter } = require('expo-modules-core');
  const emitter = new EventEmitter(m as any);
  const sub = emitter.addListener('onCommand', listener);
  return sub;
}
