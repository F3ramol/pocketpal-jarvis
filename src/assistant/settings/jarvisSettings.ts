import {makeAutoObservable} from 'mobx';
import {makePersistable} from 'mobx-persist-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

/** What the person chose for Jarvis, kept across restarts. */
export class JarvisSettings {
  /** `system`: the phone's pt-BR voice; `app`: the voice picked in PocketPal. */
  voiceSource: 'system' | 'app' = 'system';
  /** Keep listening after every answer, not only after a question. */
  continuous = false;
  /** Keep the models loaded while the bubble is on. */
  keepLoaded = true;
  /** Extra words for the recognizer, separated by commas. */
  customWords = '';
  /** Model used from the bubble; null follows the app's current model. */
  modelId: string | null = null;
  /** The low-memory warning was accepted once. */
  memoryWarningAccepted = false;
  /** Portuguese was applied once to PocketPal's own voice settings. */
  portugueseApplied = false;

  readonly ready: Promise<void>;

  constructor() {
    makeAutoObservable(this, {ready: false}, {autoBind: true});
    this.ready = makePersistable(this, {
      name: 'JarvisSettings',
      properties: [
        'voiceSource',
        'continuous',
        'keepLoaded',
        'customWords',
        'modelId',
        'memoryWarningAccepted',
        'portugueseApplied',
      ],
      storage: AsyncStorage,
    }).then(
      () => undefined,
      error => console.warn('[jarvis] settings not loaded:', error),
    );
  }

  setVoiceSource(value: 'system' | 'app') {
    this.voiceSource = value;
  }
  setContinuous(value: boolean) {
    this.continuous = value;
  }
  setKeepLoaded(value: boolean) {
    this.keepLoaded = value;
  }
  setCustomWords(value: string) {
    this.customWords = value;
  }
  setModelId(value: string | null) {
    this.modelId = value;
  }
  acceptMemoryWarning() {
    this.memoryWarningAccepted = true;
  }
  markPortugueseApplied() {
    this.portugueseApplied = true;
  }
}

export const jarvisSettings = new JarvisSettings();
