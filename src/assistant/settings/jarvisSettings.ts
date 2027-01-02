import {makeAutoObservable} from 'mobx';
import {makePersistable} from 'mobx-persist-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

/** What the person chose for Jarvis, kept across restarts. */
export class JarvisSettings {
  /** The language of the assistant and of its screens. */
  language: 'pt' | 'en' = 'pt';
  /** Settings shows the simple tab or the advanced one. */
  settingsTab: 'simple' | 'advanced' = 'simple';
  /** The first-start guide was finished or skipped. */
  setupDone = false;
  /** The Wikipedia language picked in the guide, as Kiwix names it. */
  wikiLanguage = 'pt';
  /** `system`: the phone's pt-BR voice; `app`: the voice picked in PocketPal. */
  voiceSource: 'system' | 'app' = 'system';
  /** One of the phone's voices; null picks the best pt-BR one. */
  voiceId: string | null = null;
  /** 1 is the normal speed. */
  speechRate = 1.15;
  /** Speak what the model says while it works, not only the last answer. */
  narrates = true;
  /** Let models that can think do so before acting, as in the chat. */
  thinks = true;
  /** Keep listening after every answer, not only after a question. */
  continuous = false;
  /** Keep the models loaded while the bubble is on. */
  keepLoaded = true;
  /** Nothing of Jarvis uses the internet; the models answer from memory. */
  offline = false;
  /** Before `offline`; false still means that nothing may leave the phone. */
  webSearch = true;
  /** Extra words for the recognizer, separated by commas. */
  customWords = '';
  /** The model Jarvis uses; null follows the app's current one. */
  modelId: string | null = null;
  /** The low-memory warning was accepted once. */
  memoryWarningAccepted = false;
  /** Portuguese was applied once to PocketPal's own voice settings. */
  portugueseApplied = false;

  /** The conversation in PocketPal's chat list; null starts a new one. */
  chatId: string | null = null;
  /** Notes Jarvis keeps, one per line; the person can edit them. */
  keptNotes = '';
  /** What is known about the person, one fact per line. */
  profile = '';
  /** Orders that worked and how, as JSON. */
  habits = '';
  /** receitas.json as last downloaded. */
  recipesJson = '';
  /** Where the time of the last order went, for the settings card. */
  lastCost = '';
  /** What was thought and done for it, one line each. Stays on the phone. */
  lastLog = '';

  readonly ready: Promise<void>;

  constructor() {
    makeAutoObservable(this, {ready: false}, {autoBind: true});
    this.ready = makePersistable(this, {
      name: 'JarvisSettings',
      properties: [
        'language',
        'setupDone',
        'wikiLanguage',
        'voiceSource',
        'narrates',
        'thinks',
        'continuous',
        'keepLoaded',
        'customWords',
        'offline',
        'webSearch',
        'modelId',
        'profile',
        'habits',
        'memoryWarningAccepted',
        'portugueseApplied',
        'lastCost',
        'lastLog',
        'voiceId',
        'speechRate',
        'chatId',
        'recipesJson',
        'keptNotes',
      ],
      storage: AsyncStorage,
    }).then(
      () => {
        if (!this.webSearch) {
          this.setOffline(true);
        }
      },
      error => console.warn('[jarvis] settings not loaded:', error),
    );
  }

  setLanguage(value: 'pt' | 'en') {
    if (value !== this.language) {
      this.language = value;
      // The voice picked was for the other language.
      this.voiceId = null;
      this.portugueseApplied = false;
    }
  }
  setSettingsTab(value: 'simple' | 'advanced') {
    this.settingsTab = value;
  }
  markSetupDone() {
    this.setupDone = true;
  }
  /** Shows the first-start guide again; nothing already done is undone. */
  redoSetup() {
    this.setupDone = false;
  }
  setWikiLanguage(value: string) {
    this.wikiLanguage = value;
  }
  setVoiceSource(value: 'system' | 'app') {
    this.voiceSource = value;
  }
  setNarrates(value: boolean) {
    this.narrates = value;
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
  setRecipesJson(value: string) {
    this.recipesJson = value;
  }
  setContinuous(value: boolean) {
    this.continuous = value;
  }
  setKeepLoaded(value: boolean) {
    this.keepLoaded = value;
  }
  setOffline(value: boolean) {
    this.offline = value;
    this.webSearch = true;
  }
  setThinks(value: boolean) {
    this.thinks = value;
  }
  setProfile(value: string) {
    this.profile = value;
  }
  setHabits(value: string) {
    this.habits = value;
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
  setLastLog(value: string) {
    this.lastLog = value;
  }
  setLastCost(value: string) {
    this.lastCost = value;
  }
  markPortugueseApplied() {
    this.portugueseApplied = true;
  }
}

export const jarvisSettings = new JarvisSettings();
