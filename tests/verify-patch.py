"""Checks that need neither PocketPal nor Android: mostly that the two halves
of Jarvis, TypeScript and Kotlin, agree with each other."""
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
KOTLIN = 'android/app/src/main/java/com/pocketpal/assistant/'


def read(path: str) -> str:
    return (root / path).read_text()


bridge_ts = read('src/assistant/native/AssistantBridge.ts')
module = read(KOTLIN + 'bridge/AssistantBridgeModule.kt')
overlay = read(KOTLIN + 'overlay/AssistantOverlayService.kt')
states = read(KOTLIN + 'overlay/AssistantState.kt')
tasks = read(KOTLIN + 'overlay/AssistantJsTasks.kt')
access = read(KOTLIN + 'accessibility/AssistantAccessibilityService.kt')
screen_text = read(KOTLIN + 'accessibility/ScreenText.kt')
phone = read(KOTLIN + 'bridge/PhoneCommands.kt')
sensitive = read('src/assistant/core/sensitive.ts')
protocol = read('src/assistant/core/protocol.ts')
actions = read('src/assistant/core/AndroidActions.ts')
register = read('src/assistant/register.ts')
script = read('scripts/apply-pocketpal-patch.sh')
patch_v2 = read('scripts/patch_v2.py')
patch_v3 = read('scripts/patch_v3.py')
wiki_kt = read(KOTLIN + 'wiki/OfflineWiki.kt')
setup_models = read('src/assistant/setup/models.ts')
settings_dir = root / 'src/assistant/settings'
workflow = read('.github/workflows/android-build.yml')
additions = read('android/AndroidManifest.additions.xml')
pals = read('src/screens/PalsScreen/PalsScreen.local.tsx')


def ts_rule(name: str) -> str:
    return re.search(rf'const {name} =\s*/\^\((.*?)\)\\b/;', sensitive, re.S).group(1)


def kt_rule(name: str) -> str:
    body = re.search(rf'val {name} = Regex\((.*?)\n    \)', screen_text, re.S).group(1)
    joined = ''.join(re.findall(r'"(.*?)"', body))
    return re.fullmatch(r'\^\((.*)\)\\\\b', joined).group(1)


called = set(re.findall(r'Native\??\.(\w+)\(', bridge_ts))
offered = set(re.findall(r'@ReactMethod\s+fun (\w+)\(', module))
events = set(re.findall(r"'(Assistant\w+)'", bridge_ts))
island_ts = set(re.findall(r"\| '(\w+)'", bridge_ts.split('IslandState =')[1].split(';')[0]))
commands = set(re.findall(r"'(\w+)'", protocol.split('SYSTEM_COMMANDS = [')[1].split(']')[0]))
global_commands = set(re.findall(r'^  (\w+): \'', actions.split('> = {')[1].split('};')[0], re.M))
permissions = set(re.findall(r'uses-permission android:name="([^"]+)"', additions))

checks = {
    'every bridge call exists in Kotlin': bool(called) and called <= offered,
    'every event has the same name in Kotlin': len(events) == 3 and all(f'"{e}"' in overlay for e in events),
    'the island knows every state': island_ts == set(re.findall(r'^    [A-Z]+\("(\w+)"', states, re.M)),
    'both sides use the same task names': all(n in tasks and n in register for n in ('JarvisSession', 'JarvisWarmUp')),
    'every system command is carried out': commands - global_commands <= set(re.findall(r'"(\w+)" ->', phone)),
    'blocked words are the same in both languages': ts_rule('BLOCKED') == kt_rule('BLOCKED'),
    'words to confirm are the same in both languages': ts_rule('CONFIRM') == kt_rule('CONFIRM'),
    'password fields are neither read nor written': 'Kind.SECRET' in access and access.count('isSecretField(field)') == 2,
    'the script merges every permission': all(p in script for p in permissions),
    'contacts and calls stay out': not any(p in script + additions + bridge_ts + module + phone for p in ('READ_CONTACTS', 'CALL_PHONE', 'ontacts(')),
    'the service may use the microphone': 'specialUse|microphone' in additions and 'specialUse|microphone' in script,
    'the session is registered at start': 'registerJarvis();' in patch_v2,
    'speech speed reaches Android': 'patch_speech' in patch_v2 and 'speed: jarvisSettings.speechRate' in read('src/assistant/session/voice.ts'),
    'the recipe file is where the app looks for it': 'src/assistant/recipes/receitas.json' in read('src/assistant/recipes/update.ts') and (root / 'src/assistant/recipes/receitas.json').exists(),
    'whisper gets a shorter window and looks for alternatives': 'audioCtx' in patch_v2 and 'beamSize' in patch_v2,
    'every gesture reaches the screen': all(f'fun {name}(' in module and f'fun {name}(' in access for name in ('tap', 'longPress', 'swipe', 'typeText', 'scroll')),
    'a click that did nothing is touched again': 'private fun press(' in access and 'touchAt(item.node)' in access,
    'one model, one free loop, no task splitting': (root / 'src/assistant/session/loop.ts').exists() and not any((root / p).exists() for p in ('src/assistant/session/cycle.ts', 'src/assistant/session/strong.ts', 'src/assistant/recipes/tasks.ts', 'src/assistant/session/stages.ts')),
    'nothing touches a locked phone': all(f'unlocked(promise, "{c}")' in module for c in ('SCREEN', 'LAUNCH', 'URL', 'MUSIC', 'SYSTEM')) and 'TYPE_ACCESSIBILITY_OVERLAY' in overlay,
    'v2 patch runs after the first one': 'patch_v2.py' in script,
    'plain JSON calls work in the written chat': 'parseTextTalentCall' in script,
    'settings card integrated': 'AssistantSettingsCard' in script,
    'online settings hidden': 'HFTokenSheet' in script and 'LocalApiServerCard' in script,
    'Pals screen is local-only': 'searchPalsHubPals' not in pals and "name: 'android_control'" in pals,
    'separate app ID protects the original install': 'applicationIdSuffix ".jarvis"' in script,
    'local-only build flags': all(f in workflow for f in (
        'ENABLE_PALSHUB_INTEGRATION=false', 'ENABLE_AUTHENTICATION=false', 'ENABLE_OFFLINE_MODE=true')),
    'the Wikipedia reader is built in, with its own libc++ kept once': 'org.kiwix:libkiwix:' in patch_v2 and "pickFirsts.add('**/libc++_shared.so')" in patch_v2,
    'the Wikipedia is read only, even when locked': all(f'fun {n}(' in module for n in ('wikiSearch', 'wikiRead', 'wikiSuggest')) and 'unlocked(promise, "WIKI' not in module,
    'v3 patch runs after v2': script.index('patch_v2.py') < script.index('patch_v3.py'),
    'the app is called OAIJP everywhere the person reads it': "APP_NAME = 'OAIJP'" in patch_v3 and '<string name="app_name">OAIJP</string>' in script and "APP_NAME = 'OAIJP'" in read('src/assistant/core/lang.ts'),
    'no Pals in the menu, the drawer or the chat': all(k in patch_v3 for k in ('drawer-item-pals', 'name=\\{ROUTES\\.PALS\\}', 'SHOW_PALS = false')),
    'the first start is the guide, with reasons for each permission': 'return <SetupGuide />;' in patch_v3 and read('src/assistant/settings/useSetupSteps.ts').count('why: tr(') >= 6,
    'settings have a simple and an advanced tab': "settingsTab === 'advanced'" in patch_v3 and "settingsTab === 'advanced'" in read('src/assistant/settings/AssistantSettingsCard.tsx'),
    'one language switch and one offline switch': 'Language Selection' in patch_v3 and sum(f.read_text().count('jarvisSettings.setOffline') for f in settings_dir.glob('*.tsx')) == 1,
    'About credits PocketPal and links its code': 'https://github.com/a-ghorbani/pocketpal-ai' in read('src/assistant/settings/AssistantSettingsCard.tsx'),
    'the island and notification follow the language': 'Lang.load(this)' in overlay and 'fun setLanguage(' in module,
    'online Wikipedia follows the language': '${lang()}.wikipedia.org' in read('src/assistant/search/web.ts'),
    'the recommended files are the ones tested': all(str(n) in setup_models for n in (379217696, 2707513696)),
    'a Wikipedia download is never opened half done': 'PART = ".part"' in wiki_kt and 'finishDownload(context)' in wiki_kt,
    'workflow type-checks and tests': 'yarn typecheck' in workflow and 'src/assistant' in workflow,
}
for name, ok in checks.items():
    print(('OK   ' if ok else 'FAIL ') + name)
if not all(checks.values()):
    sys.exit(1)
