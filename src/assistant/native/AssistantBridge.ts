import {NativeEventEmitter, NativeModules, Platform} from 'react-native';

// The native module exists only in the Android build. Keep module import safe
// on iOS and in Jest so registering the talent never crashes those runtimes.
const Native = Platform.OS === 'android' ? NativeModules.AssistantBridge : null;
const emitter = Native ? new NativeEventEmitter(Native) : null;
const unavailable = () =>
  Promise.reject(new Error('O controle Android está disponível apenas no APK Android.'));

export const AssistantBridge = {
  canDrawOverlays: (): Promise<boolean> =>
    Native ? Native.canDrawOverlays() : Promise.resolve(false),
  openOverlayPermissionSettings: (): Promise<boolean> =>
    Native ? Native.openOverlayPermissionSettings() : unavailable(),
  startFloatingButton: (): Promise<boolean> =>
    Native ? Native.startFloatingButton() : unavailable(),
  stopFloatingButton: (): Promise<boolean> =>
    Native ? Native.stopFloatingButton() : unavailable(),
  openAccessibilitySettings: (): Promise<boolean> =>
    Native ? Native.openAccessibilitySettings() : unavailable(),
  isAccessibilityEnabled: (): Promise<boolean> =>
    Native ? Native.isAccessibilityEnabled() : Promise.resolve(false),
  readScreen: (): Promise<string> => Native ? Native.readScreen() : unavailable(),
  tapText: (text: string): Promise<boolean> =>
    Native ? Native.tapText(text) : unavailable(),
  typeInto: (target: string, value: string): Promise<boolean> =>
    Native ? Native.typeInto(target, value) : unavailable(),
  pressEnter: (target: string): Promise<boolean> =>
    Native ? Native.pressEnter(target) : unavailable(),
  scroll: (direction: 'forward' | 'backward'): Promise<boolean> =>
    Native ? Native.scroll(direction) : unavailable(),
  goBack: (): Promise<boolean> => Native ? Native.goBack() : unavailable(),
  listApps: (): Promise<Array<{packageName: string; label: string}>> =>
    Native ? Native.listApps() : Promise.resolve([]),
  launchApp: (packageNameOrLabel: string): Promise<boolean> =>
    Native ? Native.launchApp(packageNameOrLabel) : unavailable(),
  onOverlayActivated: (callback: () => void) =>
    emitter?.addListener('AssistantOverlayActivated', callback) ?? {remove: () => {}},
};
