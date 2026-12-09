import { createContext, useContext } from 'react';
import { Dimensions } from 'react-native';
import type { Drama, Episode } from '@/data/types';

/**
 * Lets the tablet player shell host the existing vertical player inside a
 * 9:16 box with side panels, without changing how the phone player works.
 *
 * - PlayerViewportContext: the size of the box the pager should fill. On
 *   phones there is no provider, so the player gets the same full-window
 *   size it always used (captured once, exactly like the old module constant).
 * - PlayerBridgeContext: the player reports its state (drama, episodes,
 *   current episode) to the side panels, and the panels can ask it to jump to
 *   an episode. On phones there is no provider and nothing is reported.
 */

const PHONE_VIEWPORT = Dimensions.get('window');

export type PlayerViewport = { width: number; height: number };
export const PlayerViewportContext = createContext<PlayerViewport | null>(null);

export function usePlayerViewport(): PlayerViewport {
  return useContext(PlayerViewportContext) ?? { width: PHONE_VIEWPORT.width, height: PHONE_VIEWPORT.height };
}

export type PlayerSessionState = {
  drama: Drama;
  episodes: Episode[];
  activeIndex: number;
  /** One flag per episode, same rule the player uses to show its lock screen. */
  unlocked: boolean[];
};

export type PlayerBridge = {
  report: (state: PlayerSessionState) => void;
  /** The player registers how to jump; returns an unregister function. */
  registerJump: (jump: (index: number) => void) => () => void;
};

export const PlayerBridgeContext = createContext<PlayerBridge | null>(null);

export function usePlayerBridge(): PlayerBridge | null {
  return useContext(PlayerBridgeContext);
}
