/**
 * Thin helpers for translating Live Activity commands into imperative player
 * operations. The promo-style activity only ever emits 'open', which the
 * player screen handles by navigating back to the drama. Kept here so the
 * manager stays agnostic of router/player specifics.
 */

import type { LiveActivityCommand } from './LiveActivityTypes';

export type PlayerOps = {
  /** Navigate to the drama's player screen. */
  openDrama: (dramaId: string) => void;
};

export const applyCommand = (cmd: LiveActivityCommand, _ops: PlayerOps): void => {
  // The promo activity uses widgetURL for taps, which iOS routes directly as
  // a deep link into the app. This handler is only invoked if we later add
  // explicit App Intents back to the widget.
  switch (cmd.kind) {
    case 'open':
      // Deep-link routing is handled by the URL handler in app/_layout.tsx;
      // no additional action needed here.
      break;
  }
};
