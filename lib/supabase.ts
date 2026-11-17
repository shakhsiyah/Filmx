import 'react-native-url-polyfill/auto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { env, isSupabaseConfigured } from './env';

// SecureStore has a 2KB value limit on iOS. Supabase session tokens fit, but
// we chunk long values just in case Google / Apple tweak JWT sizes in future.
const CHUNK_SIZE = 1800;

const secureStoreAdapter = {
  getItem: async (key: string): Promise<string | null> => {
    try {
      const head = await SecureStore.getItemAsync(key);
      if (!head) return null;
      // Non-chunked value — most of the time.
      if (!head.startsWith('__chunks__:')) return head;
      const count = Number(head.slice('__chunks__:'.length));
      const parts: string[] = [];
      for (let i = 0; i < count; i++) {
        const part = await SecureStore.getItemAsync(`${key}.${i}`);
        if (part === null) return null;
        parts.push(part);
      }
      return parts.join('');
    } catch {
      return null;
    }
  },
  setItem: async (key: string, value: string): Promise<void> => {
    if (value.length <= CHUNK_SIZE) {
      await SecureStore.setItemAsync(key, value);
      return;
    }
    const chunks: string[] = [];
    for (let i = 0; i < value.length; i += CHUNK_SIZE) {
      chunks.push(value.slice(i, i + CHUNK_SIZE));
    }
    await SecureStore.setItemAsync(key, `__chunks__:${chunks.length}`);
    await Promise.all(
      chunks.map((part, i) => SecureStore.setItemAsync(`${key}.${i}`, part)),
    );
  },
  removeItem: async (key: string): Promise<void> => {
    try {
      const head = await SecureStore.getItemAsync(key);
      await SecureStore.deleteItemAsync(key);
      if (head?.startsWith('__chunks__:')) {
        const count = Number(head.slice('__chunks__:'.length));
        await Promise.all(
          Array.from({ length: count }, (_, i) => SecureStore.deleteItemAsync(`${key}.${i}`)),
        );
      }
    } catch {
      // ignore — key wasn't there anyway
    }
  },
};

let client: SupabaseClient | null = null;

/**
 * Lazy singleton. Returns null when env vars are missing — callers should
 * check before use (services already do this via shouldUseMock()).
 */
export const getSupabase = (): SupabaseClient | null => {
  if (!isSupabaseConfigured()) return null;
  if (client) return client;

  client = createClient(env.supabaseUrl!, env.supabaseAnonKey!, {
    auth: {
      storage: Platform.OS === 'web' ? undefined : secureStoreAdapter,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });

  return client;
};

/**
 * Convenience accessor that throws instead of returning null — useful inside
 * code paths that have already verified Supabase is configured.
 */
export const supabase = (): SupabaseClient => {
  const c = getSupabase();
  if (!c) throw new Error('Supabase client not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.');
  return c;
};
