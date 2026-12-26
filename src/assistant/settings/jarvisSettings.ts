import {makeAutoObservable} from 'mobx';
import {makePersistable} from 'mobx-persist-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

/** What the person chose for Jarvis, kept across restarts. */
export class JarvisSettings {
  /** `system`: the phone's pt-BR voice; `app`: the voice picked in PocketPal. */
  voiceSource: 'system' | 'app' = 'system';
  /** One of the phone's voices; null picks the best pt-BR one. */
  voiceId: string | null = null;
  /** 1 is the normal speed. */
  speechRate = 1.15;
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

  /** The conversation in PocketPal's chat list; null starts a new one. */
  chatId: string | null = null;
  /** Notes Jarvis keeps, one per line; the person can edit them. */
  keptNotes = '';
  /** An order stopped halfway, to go on with later. */
  unfinishedJob = '';
  /** receitas.json as last downloaded. */
  recipesJson = '';
  /** Where the time of the last order went, for the settings card. */
  lastCost = '';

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
        'lastCost',
        'voiceId',
        'speechRate',
        'chatId',
        'recipesJson',
        'keptNotes',
        'unfinishedJob',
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
  setVoiceId(value: string | null) {
    this.voiceId = value;
  }
  setSpeechRate(value: number) {
    this.speechRate = value;
  }
  setChatId(value: string | null) {
    this.chatId = value;
  }
  setKeptNotes(value: string) {
    this.keptNotes = value;
  }
  setUnfinishedJob(value: string) {
    this.unfinishedJob = value;
  }
  setRecipesJson(value: string) {
    this.recipesJson = value;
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
  setLastCost(value: string) {
    this.lastCost = value;
  }
  markPortugueseApplied() {
    this.portugueseApplied = true;
  }
}

export const jarvisSettings = new JarvisSettings();
