/**
 * Flags the PocketPal stores read when the app leaves the screen. Kept free of
 * imports so any store can depend on it without a cycle.
 */
export const jarvisRuntime = {
  /** A voice session is running. */
  sessionActive: false,
  /** The bubble is on: models stay loaded while the app is in background. */
  keepLoaded: false,
};

/** True while PocketPal must not free its models on background. */
export const jarvisHoldsModels = (): boolean =>
  jarvisRuntime.sessionActive || jarvisRuntime.keepLoaded;
