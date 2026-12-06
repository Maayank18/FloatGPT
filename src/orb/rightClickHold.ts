export const RIGHT_HOLD_HINT_MS = 180;
export const RIGHT_HOLD_TALK_MS = 750;

export interface RightClickControllerOptions {
  hintMs?: number;
  holdMs?: number;
  onHintChange: (arming: boolean) => void;
  onShortClick: () => void;
  onLongHoldStart: () => void;
  onLongHoldRelease: () => void;
}

/**
 * Distinguishes a quick Orb right-click (toggles the Talk / InkSight menu)
 * from a sustained right-button hold (starts direct push-to-talk after ~1s).
 */
export function createRightClickController(options: RightClickControllerOptions) {
  const hintMs = options.hintMs ?? RIGHT_HOLD_HINT_MS;
  const holdMs = options.holdMs ?? RIGHT_HOLD_TALK_MS;

  let hintTimer: ReturnType<typeof setTimeout> | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let active = false;
  let voiceStarted = false;

  const clearTimers = () => {
    if (hintTimer !== null) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
  };

  const resetVisuals = () => {
    clearTimers();
    options.onHintChange(false);
  };

  return {
    isActive: () => active,
    press() {
      resetVisuals();
      active = true;
      voiceStarted = false;

      hintTimer = setTimeout(() => {
        if (!active || voiceStarted) return;
        options.onHintChange(true);
      }, hintMs);

      holdTimer = setTimeout(() => {
        if (!active) return;
        voiceStarted = true;
        clearTimers();
        options.onHintChange(false);
        options.onLongHoldStart();
      }, holdMs);
    },
    release() {
      if (!active) return;
      const started = voiceStarted;
      active = false;
      voiceStarted = false;
      resetVisuals();
      if (started) {
        options.onLongHoldRelease();
      } else {
        options.onShortClick();
      }
    },
    cancel() {
      if (!active && hintTimer === null && holdTimer === null) return;
      active = false;
      voiceStarted = false;
      resetVisuals();
    },
  };
}
