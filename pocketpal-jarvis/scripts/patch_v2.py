#!/usr/bin/env python3
"""The v2 changes to PocketPal's own files: running with the app closed,
warning about memory once, and transcribing Portuguese faster.

Usage: patch_v2.py /path/to/pocketpal-ai. Safe to run again.
"""
import re
import sys
from pathlib import Path

VERSION_SUFFIX = '-jarvis.15'
KIWIX = 'org.kiwix:libkiwix:2.7.0'
PICK_FIRST = "pickFirsts.add('**/libc++_shared.so')"
WHISPER_FILE = 'cpp/jsi/RNWhisperJSI.cpp'
WHISPER_HUNK = '''diff --git a/node_modules/whisper.rn/cpp/jsi/RNWhisperJSI.cpp b/node_modules/whisper.rn/cpp/jsi/RNWhisperJSI.cpp
--- a/node_modules/whisper.rn/cpp/jsi/RNWhisperJSI.cpp
+++ b/node_modules/whisper.rn/cpp/jsi/RNWhisperJSI.cpp
@@ -888,6 +888,8 @@
     config.params.max_len = getIntProperty(runtime, options, "maxLen", config.params.max_len);
     config.params.n_max_text_ctx =
         getIntProperty(runtime, options, "maxContext", config.params.n_max_text_ctx);
+    config.params.audio_ctx =
+        getIntProperty(runtime, options, "audioCtx", config.params.audio_ctx);
     config.params.offset_ms =
         getIntProperty(runtime, options, "offset", config.params.offset_ms);
     config.params.duration_ms =
'''


class Source:
    """One PocketPal file; every replacement must find its place exactly once."""

    def __init__(self, root: Path, name: str):
        self.path = root / name
        self.name = name
        self.text = self.path.read_text()

    def __enter__(self):
        return self

    def __exit__(self, kind, *_):
        if kind is None:
            self.path.write_text(self.text)

    def replace(self, old: str, new: str, count: int = 1) -> None:
        if new in self.text:
            return
        found = self.text.count(old)
        if found != count:
            raise SystemExit(f'{self.name}: esperava {count}x, achei {found}x:\n{old}')
        self.text = self.text.replace(old, new)

    def remove(self, old: str) -> None:
        self.text = self.text.replace(old, '')

    def add_import(self, line: str, after: str) -> None:
        if line not in self.text:
            self.replace(after, f'{after}\n{line}')


def patch_speech(root: Path) -> None:
    # The speech library already takes it; PocketPal's own type leaves it out.
    with Source(root, 'src/services/tts/types.ts') as s:
        s.replace('''export interface StreamOptions {
''', '''export interface StreamOptions {
  /** Speech rate, 1 being normal. Without it Android speaks at half speed. */
  speed?: number;
''')


def patch_engine(root: Path) -> None:
    # How sure the model was of each token; PocketPal drops it on the way.
    with Source(root, 'src/utils/completionTypes.ts') as s:
        s.replace('''  tokens_predicted?: number;
  tokens_evaluated?: number;
''', '''  tokens_predicted?: number;
  /** Only when `n_probs` asks for it. */
  completion_probabilities?: Array<{
    content: string;
    probs: Array<{tok_str: string; prob: number}>;
  }>;
  tokens_evaluated?: number;
''')
    with Source(root, 'src/api/completionEngines.ts') as s:
        s.replace('''      tokens_predicted: result.tokens_predicted,
''', '''      tokens_predicted: result.tokens_predicted,
      ...(result.completion_probabilities
        ? {completion_probabilities: result.completion_probabilities}
        : {}),
''')


def patch_entry(root: Path) -> None:
    with Source(root, 'index.js') as s:
        s.add_import("import {registerJarvis} from './src/assistant/register';",
                     "import {name as appName} from './app.json';")
        register = 'AppRegistry.registerComponent(appName, () => App);'
        s.replace(register, register + '\nregisterJarvis();')


def patch_model_store(root: Path) -> None:
    with Source(root, 'src/store/ModelStore.ts') as s:
        first = "import {AppState, AppStateStatus, Platform, Alert} from 'react-native';"
        s.add_import('''
import {
  acceptMemoryWarning,
  skipMemoryWarning,
} from '../assistant/settings/memoryConsent';''', first)
        s.replace('''      return true; // No warning needed
    }
''', '''      return true; // No warning needed
    }
    if (await skipMemoryWarning()) {
      return true;
    }
''')
        s.replace('''          text: uiStore.l10n.memory.alerts.continue,
          onPress: () => resolve(true),''', '''          text: uiStore.l10n.memory.alerts.continue,
          onPress: () => {
            acceptMemoryWarning();
            resolve(true);
          },''')


def patch_speech_stores(root: Path) -> None:
    runtime = "import {jarvisHoldsModels} from '../assistant/runtime';"
    with Source(root, 'src/store/TTSStore.ts') as s:
        s.add_import(runtime, "import {vtrace} from '../utils/voiceTrace';")
        s.replace("    if (nextAppState === 'background' && !this.speechServiceWanted) {",
                  '''    if (
      nextAppState === 'background' &&
      !this.speechServiceWanted &&
      !jarvisHoldsModels()
    ) {''')
        s.replace("      Platform.OS === 'android' && AppState.currentState === 'background';",
                  '''      Platform.OS === 'android' &&
      AppState.currentState === 'background' &&
      !jarvisHoldsModels();''')

    with Source(root, 'src/store/ASRStore.ts') as s:
        anchor = re.search(r"^import \{modelStore\} from '\./ModelStore';$", s.text, re.M)
        if not anchor:
            raise SystemExit('ASRStore: import do ModelStore não encontrado')
        s.add_import(runtime + '''
import {
  acceptMemoryWarning,
  memoryWarningAccepted,
} from '../assistant/settings/memoryConsent';''', anchor.group(0))
        s.replace('''      nextAppState === 'background' &&
      (this.captureState === 'idle' ''', '''      nextAppState === 'background' &&
      !jarvisHoldsModels() &&
      (this.captureState === 'idle' ''')
        s.replace('''      return {status: 'fits', neededBytes: 0};
    }
''', '''      return {status: 'fits', neededBytes: 0};
    }
    if (memory.status === 'tight' && memoryWarningAccepted()) {
      return {status: 'fits', neededBytes: memory.needBytes};
    }
''')
        s.replace('    this.acceptedCaptureBytes = neededBytes;\n',
                  '    this.acceptedCaptureBytes = neededBytes;\n    acceptMemoryWarning();\n')


def patch_voice_mode(root: Path) -> None:
    with Source(root, 'src/hooks/useVoiceMode.ts') as s:
        s.add_import('''import {jarvisRuntime} from '../assistant/runtime';
import {
  acceptMemoryWarning,
  memoryWarningAccepted,
} from '../assistant/settings/memoryConsent';''', "import {ModelOrigin} from '../utils/types';")
        s.replace('''    if (this.open || this.disposed || this.setupPending) {
      return;
    }
    this.actions = actions;''', '''    if (
      this.open ||
      this.disposed ||
      this.setupPending ||
      jarvisRuntime.sessionActive
    ) {
      return;
    }
    this.actions = actions;''')
        # More than the phone's whole memory is still refused.
        s.replace("    if (fit.status === 'fits') {", """    if (
      fit.status === 'fits' ||
      (fit.status === 'tight' && memoryWarningAccepted())
    ) {""")
        s.replace('''  async continueAnyway(tier: AsrTier): Promise<void> {
''', '''  async continueAnyway(tier: AsrTier): Promise<void> {
    acceptMemoryWarning();
''')

    with Source(root, 'src/services/voice/constants.ts') as s:
        s.replace('VOICE_FIRST_CHUNK_HOLD_MS = 1500;', 'VOICE_FIRST_CHUNK_HOLD_MS = 300;')

    with Source(root, 'src/services/voice/cascadeEngine.ts') as s:
        # Same Portuguese, app names and shorter window as the bubble.
        s.remove("import {fromByteArray} from 'base64-js';\n")
        s.replace("import type {AsrTier, AsrTranscript} from '../asr';",
                  "import type {AsrTier} from '../asr';")
        s.replace("import {asrStore, chatSessionStore, ttsStore} from '../../store';",
                  "import {chatSessionStore, ttsStore} from '../../store';")
        s.replace('      let transcript: AsrTranscript;', '      let transcript: {text: string};')
        s.add_import("import {transcribe} from '../../assistant/session/recognizer';",
                     "import {vtrace} from '../../utils/voiceTrace';")
        s.replace('''        transcript = await whisperAsrEngine.transcribe(
          fromByteArray(utterance),
          {tier: this.tier, language: asrStore.spokenLanguage ?? undefined},
        );''', '''        transcript = {text: await transcribe(utterance, this.tier)};''')


def patch_whisper(root: Path) -> None:
    options = 'opts: {tier: AsrTier; language?: string; prompt?: string},'
    wider = '''opts: {
      tier: AsrTier;
      language?: string;
      prompt?: string;
      /** Encoder window in 20 ms steps; 1500 (30 s) when left out. */
      audioCtx?: number;
      /** Alternatives kept while decoding; greedy when left out. */
      beamSize?: number;
    },'''
    with Source(root, 'src/services/asr/types.ts') as s:
        s.replace(options, wider)
    with Source(root, 'src/services/asr/engines/whisper/index.ts') as s:
        s.replace(options, wider)
        s.replace('''      prompt: opts.prompt,
''', '''      prompt: opts.prompt,
      ...(opts.audioCtx ? {audioCtx: opts.audioCtx} : {}),
      ...(opts.beamSize ? {beamSize: opts.beamSize} : {}),
''')
    # whisper.rn declares audioCtx but never reads it for whisper models.
    # patch-package applies this file during `yarn install`.
    patches = list((root / 'patches').glob('whisper.rn+*.patch'))
    if len(patches) != 1:
        raise SystemExit(f'Esperava um patch do whisper.rn; achei {len(patches)}')
    text = patches[0].read_text()
    if WHISPER_FILE not in text:
        patches[0].write_text(text.rstrip('\n') + '\n' + WHISPER_HUNK)


def patch_gradle(root: Path) -> None:
    gradle = root / 'android/app/build.gradle'
    text = gradle.read_text()
    if VERSION_SUFFIX not in text:
        text, names = re.subn(r'(versionName\s+")([^"]+)"', rf'\g<1>\g<2>{VERSION_SUFFIX}"', text, count=1)
        if names != 1:
            raise SystemExit('versionName não encontrado')
    # Phones are arm64; leaving the emulator's x86_64 out halves the build.
    text = text.replace('abiFilters "arm64-v8a", "x86_64"', 'abiFilters "arm64-v8a"')
    # Reads the offline Wikipedia (.zim). Its own copy of the C++ library
    # meets React Native's: one is kept.
    if KIWIX not in text:
        anchor = 'dependencies {'
        if text.count(anchor) != 1:
            raise SystemExit('Bloco dependencies não encontrado em android/app/build.gradle')
        text = text.replace(anchor, anchor + f'\n    implementation "{KIWIX}"', 1)
    if PICK_FIRST not in text:
        text = text.rstrip('\n') + f'\n\nandroid {{\n    packagingOptions {{\n        jniLibs {{\n            {PICK_FIRST}\n        }}\n    }}\n}}\n'
    gradle.write_text(text)


def patch_settings(root: Path) -> None:
    # On Android the Jarvis card downloads and picks the recognizer; the same
    # list again further down only confuses.
    with Source(root, 'src/screens/SettingsScreen/SettingsScreen.tsx') as s:
        s.replace('''                {(asrStore.asrAvailable || voiceModeStore.supported) && (
''', '''                {Platform.OS !== 'android' &&
                  (asrStore.asrAvailable || voiceModeStore.supported) && (
''')


def main() -> None:
    root = Path(sys.argv[1])
    for step in (patch_entry, patch_engine, patch_speech, patch_model_store, patch_speech_stores,
                 patch_voice_mode, patch_whisper, patch_settings, patch_gradle):
        step(root)
    print('v2 aplicada: sessão em segundo plano, aviso de memória único e voz em português.')


if __name__ == '__main__':
    main()
