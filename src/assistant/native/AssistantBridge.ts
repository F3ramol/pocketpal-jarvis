import {NativeEventEmitter, NativeModules, Platform} from 'react-native';

import type {AppEntry} from '../core/text';

// The native module exists only in the Android build. Keep module import safe
// on iOS and in Jest so registering the talent never crashes those runtimes.
const Native = Platform.OS === 'android' ? NativeModules.AssistantBridge : null;
const emitter = Native ? new NativeEventEmitter(Native) : null;
const listen = <T>(event: string, callback: (value: T) => void) =>
  emitter?.addListener(event, value => callback(value as T)) ?? {
    remove: () => {},
  };
const unavailable = () =>
  Promise.reject(
    new Error('O controle Android está disponível apenas no APK Android.'),
  );

/** What the island shows. */
export type IslandState =
  | 'idle'
  | 'preparing'
  | 'listening'
  | 'processing'
  | 'thinking'
  | 'acting'
  | 'speaking'
  | 'confirm'
  | 'done'
  | 'error';

/**
 * - `ok`: done.
 * - `not_found`: nothing on screen matches.
 * - `sensitive`: needs a spoken yes; `label` is what would be tapped.
 * - `blocked`: money or secrets; never done.
 * - `failed`: Android refused.
 */
export interface ActionResult {
  status: 'ok' | 'not_found' | 'sensitive' | 'blocked' | 'failed';
  label?: string;
}

export interface AssistantStatus {
  overlayPermission: boolean;
  accessibility: boolean;
  bubbleRunning: boolean;
  batteryUnrestricted: boolean;
}

export const AssistantBridge = {
  isAvailable: Native != null,

  // --- Permissions and setup ---
  getStatus: (): Promise<AssistantStatus> =>
    Native
      ? Native.getStatus()
      : Promise.resolve({
          overlayPermission: false,
          accessibility: false,
          bubbleRunning: false,
          batteryUnrestricted: false,
        }),
  openOverlayPermissionSettings: (): Promise<boolean> =>
    Native ? Native.openOverlayPermissionSettings() : unavailable(),
  openAccessibilitySettings: (): Promise<boolean> =>
    Native ? Native.openAccessibilitySettings() : unavailable(),
  openAppDetails: (): Promise<boolean> =>
    Native ? Native.openAppDetails() : unavailable(),
  openBatterySettings: (): Promise<boolean> =>
    Native ? Native.openBatterySettings() : unavailable(),
  openVoiceSettings: (): Promise<boolean> =>
    Native ? Native.openVoiceSettings() : unavailable(),
  openPocketPal: (): Promise<boolean> =>
    Native ? Native.openPocketPal() : unavailable(),

  // --- Bubble and island ---
  startFloatingButton: (): Promise<boolean> =>
    Native ? Native.startFloatingButton() : unavailable(),
  stopFloatingButton: (): Promise<boolean> =>
    Native ? Native.stopFloatingButton() : unavailable(),
  setIsland: (state: IslandState, title: string, detail = ''): void => {
    Native?.setIsland(state, title, detail);
  },
  /** Microphone loudness, 0..1. */
  setLevel: (level: number): void => {
    Native?.setLevel(level);
  },
  /** Whether the mic may be opened now, with the app possibly off screen. */
  prepareMicrophone: (): Promise<boolean> =>
    Native ? Native.prepareMicrophone() : Promise.resolve(true),

  // --- Screen control ---
  /** The sentences of a page over several screens; empty when none. */
  readPage: (): Promise<string> => (Native ? Native.readPage() : unavailable()),
  readScreen: (): Promise<string> =>
    Native ? Native.readScreen() : unavailable(),
  tap: (target: string, confirmed: boolean): Promise<ActionResult> =>
    Native ? Native.tap(target, confirmed) : unavailable(),
  longPress: (target: string, confirmed: boolean): Promise<ActionResult> =>
    Native ? Native.longPress(target, confirmed) : unavailable(),
  /** Turns a page sideways. */
  swipe: (direction: 'next' | 'previous'): Promise<ActionResult> =>
    Native ? Native.swipe(direction) : unavailable(),
  typeText: (target: string | null, value: string): Promise<ActionResult> =>
    Native ? Native.typeText(target, value) : unavailable(),
  pressEnter: (confirmed: boolean): Promise<ActionResult> =>
    Native ? Native.pressEnter(confirmed) : unavailable(),
  scroll: (direction: 'forward' | 'backward'): Promise<ActionResult> =>
    Native ? Native.scroll(direction) : unavailable(),
  globalAction: (
    name: 'back' | 'home' | 'recents' | 'notifications' | 'lock' | 'screenshot',
  ): Promise<ActionResult> =>
    Native ? Native.globalAction(name) : unavailable(),
  /** Resolves when the screen stops changing, or after `timeoutMs`. */
  waitForScreen: (
    packageName: string | null,
    timeoutMs: number,
  ): Promise<boolean> =>
    Native ? Native.waitForScreen(packageName, timeoutMs) : unavailable(),

  // --- Phone ---
  /** Whether the lock screen is up at this moment; never keep the answer. */
  isLocked: (): Promise<boolean> =>
    Native ? Native.isLocked() : Promise.resolve(false),
  listApps: (): Promise<AppEntry[]> =>
    Native ? Native.listApps() : Promise.resolve([]),
  launchApp: (packageName: string): Promise<boolean> =>
    Native ? Native.launchApp(packageName) : unavailable(),
  openUrl: (url: string): Promise<boolean> =>
    Native ? Native.openUrl(url) : unavailable(),
  /** Opens an https address inside one app, or in the default one. */
  openUrlIn: (url: string, packageName: string | null): Promise<boolean> =>
    Native ? Native.openUrlIn(url, packageName) : unavailable(),
  /** Plays what the app finds for these words. */
  playMusic: (query: string, packageName: string): Promise<boolean> =>
    Native ? Native.playMusic(query, packageName) : unavailable(),
  systemCommand: (name: string, value: string | null): Promise<ActionResult> =>
    Native ? Native.systemCommand(name, value) : unavailable(),

  // --- Events ---
  /** The bubble was tapped while a session runs. */
  onBubbleTap: (callback: () => void) =>
    listen<null>('AssistantBubbleTap', callback),
  /** The island's Sim/Não buttons, or its X (`cancel`). */
  onIslandButton: (callback: (button: 'yes' | 'no' | 'cancel') => void) =>
    listen('AssistantIslandButton', callback),
  onBubbleChanged: (callback: (running: boolean) => void) =>
    listen('AssistantBubbleChanged', callback),
};
