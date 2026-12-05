/**
 * Central feature flags for staged or paused FloatGPT capabilities.
 * Flip a flag back to `true` to restore the full UI and runtime surface.
 */
export const FEATURE_FLAGS = {
  /** Screen Canvas drawing overlay & toolbar (hidden until AI-integrated overhaul). */
  screenCanvas: false,
  /** PriceLens shopping comparison panel (hidden for now). */
  priceLens: false,
  /** Beside peer-to-peer call & dock overlay (hidden for now). */
  beside: false,
} as const;
