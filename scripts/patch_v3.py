#!/usr/bin/env python3
"""v10: the app's own name, the first-start guide, no Pals, and Settings in
two tabs. Applied after patch_v2.py. Usage: patch_v3.py /path/to/pocketpal-ai.
Safe to run again."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from patch_v2 import Source

APP_NAME = 'OAIJP'
KEEP_UPSTREAM = re.compile(
    r'Plus|support|apoi|feedback|improve|melhor|Tell us|Conte|frequ|How often|'
    r'using PocketPal|usando o PocketPal|Thank|Obrigad|report|relat', re.I)
ACCESSIBILITY_PT = ('Permite ao OAIJP ler a tela e tocar, digitar e rolar quando você pede. '
                    'Tudo é feito no próprio celular; senhas nunca são lidas.')
ACCESSIBILITY_EN = ('Lets OAIJP read the screen and tap, type and scroll when you ask. '
                    'Everything happens on the phone; passwords are never read.')


def patch_app(root: Path) -> None:
    with Source(root, 'App.tsx') as s:
        if 'SetupGuide' not in s.text:
            s.add_import("import {SetupGuide} from './src/assistant/setup/SetupGuide';\n"
                         "import {jarvisSettings} from './src/assistant/settings/jarvisSettings';",
                         "import {OnboardingStack} from './src/screens/OnboardingScreens';")
            # The first start is the assistant's own guide, never the Pals one.
            s.replace('''  if (!isHydrated(uiStore)) {
    return null;
  }
  if (!uiStore.hasCompletedOnboarding) {
    return <OnboardingStack />;
  }''', '''  if (!isHydrated(uiStore) || !isHydrated(jarvisSettings)) {
    return null;
  }
  if (!uiStore.hasCompletedOnboarding || !jarvisSettings.setupDone) {
    return <SetupGuide />;
  }''')
            s.remove("import {OnboardingStack} from './src/screens/OnboardingScreens';\n")
            s.remove("import PalsScreen from './src/screens/PalsScreen';\n")
            s.remove('  PalHeaderRight,\n')
            s.text, count = re.subn(
                r"\n[ \t]*<Drawer\.Screen\n[ \t]*name=\{ROUTES\.PALS\}[\s\S]*?\/>\n", '\n', s.text, count=1)
            if count != 1:
                raise SystemExit('App.tsx: tela dos Pals não encontrada')


def patch_sidebar(root: Path) -> None:
    with Source(root, 'src/components/SidebarContent/SidebarContent.tsx') as s:
        if 'drawer-item-pals' in s.text:
            s.text, count = re.subn(
                r"\n[ \t]*<Drawer\.Item\n[ \t]*label=\{l10n\.components\.sidebarContent\.menuItems\.pals\}[\s\S]*?testID=\"drawer-item-pals\"\n[ \t]*\/>",
                '', s.text, count=1)
            if count != 1:
                raise SystemExit('SidebarContent: item dos Pals não encontrado')
            s.text = re.sub(r"\n[ \t]*PalIcon,", '', s.text, count=1)


def patch_chat_input(root: Path) -> None:
    with Source(root, 'src/components/ChatInput/ChatInput.tsx') as s:
        if 'SHOW_PALS' not in s.text:
            s.text, count = re.subn(
                r"(\n[ \t]*)\{/\* Pal Selector \*/\}\n([\s\S]*?)(\n\n[ \t]*\{/\* Thinking Toggle Button)",
                lambda m: f"{m.group(1)}{{/* Pal Selector: no Pals in this app */}}{m.group(1)}{{SHOW_PALS && (\n{m.group(2)}\n{m.group(1).lstrip(chr(10))})}}{m.group(3)}",
                s.text, count=1)
            if count != 1:
                raise SystemExit('ChatInput: seletor de Pals não encontrado')
            anchor = re.search(r"^/\*\* Bottom bar input component", s.text, re.M) or \
                re.search(r"^export const ChatInput", s.text, re.M)
            if not anchor:
                raise SystemExit('ChatInput: componente não encontrado')
            s.text = (s.text[:anchor.start()] +
                      '/** The app has no Pals: the assistant is the only one. */\nconst SHOW_PALS = false;\n\n' +
                      s.text[anchor.start():])


def patch_settings(root: Path) -> None:
    with Source(root, 'src/screens/SettingsScreen/SettingsScreen.tsx') as s:
        if 'ADVANCED_TAB' not in s.text:
            card = "{Platform.OS === 'android' && <AssistantSettingsCard />}"
            if card not in s.text:
                raise SystemExit('SettingsScreen: cartão do assistente não encontrado')
            # The app's own settings go in the advanced tab, under the card.
            s.replace(card, card + "\n          {/* ADVANCED_TAB */}\n"
                      "          {jarvisSettings.settingsTab === 'advanced' && (\n          <>")
            closing = '        </ScrollView>\n      </TouchableWithoutFeedback>'
            if s.text.count(closing) != 1:
                raise SystemExit('SettingsScreen: fim da lista não encontrado')
            s.replace(closing, '          </>\n          )}\n' + closing)
            s.add_import("import {jarvisSettings} from '../../assistant/settings/jarvisSettings';",
                         "import {AssistantSettingsCard} from '../../assistant/settings/AssistantSettingsCard';")
            # One language switch only: the assistant's, in the simple tab.
            s.text, count = re.subn(
                r"\n[ \t]*\{/\* Language Selection \*/\}[\s\S]*?(?=\n[ \t]*\{/\* Dark Mode \*/\})",
                '', s.text, count=1)
            if count != 1:
                raise SystemExit('SettingsScreen: escolha de idioma não encontrada')
            s.text = re.sub(r"\n[ \t]*GlobeIcon,", '', s.text, count=1)
            s.text = re.sub(r"\n[ \t]*LanguageSelector,", '', s.text, count=1)


def patch_names(root: Path) -> None:
    """The app's own name where the person reads it."""
    for name in ('en', 'pt', 'pt_BR'):
        p = root / 'src/locales' / f'{name}.json'
        data = json.loads(p.read_text())

        def rename(value):
            if isinstance(value, str):
                # Donations, Plus, feedback and error reports still go to the
                # PocketPal project: those keep its name, to stay true.
                if KEEP_UPSTREAM.search(value):
                    return value
                return value.replace('PocketPal AI', APP_NAME).replace('PocketPal', APP_NAME)
            if isinstance(value, dict):
                return {k: rename(v) for k, v in value.items()}
            if isinstance(value, list):
                return [rename(v) for v in value]
            return value

        p.write_text(json.dumps(rename(data), ensure_ascii=False, indent=2) + '\n')

    p = root / 'android/app/src/main/res/values/strings.xml'
    s = p.read_text()
    s = re.sub(r'<string name="app_name">[\s\S]*?</string>', f'<string name="app_name">{APP_NAME}</string>', s, count=1)
    s = re.sub(r'(<string name="assistant_accessibility_description">)[\s\S]*?(</string>)',
               lambda m: m.group(1) + ACCESSIBILITY_PT + m.group(2), s, count=1)
    p.write_text(s)
    # The phone's own language picks this one in Android's accessibility list.
    english = root / 'android/app/src/main/res/values-en/strings.xml'
    english.parent.mkdir(parents=True, exist_ok=True)
    line = f'    <string name="assistant_accessibility_description">{ACCESSIBILITY_EN}</string>\n'
    if english.exists():
        s = english.read_text()
        if 'assistant_accessibility_description' not in s:
            s = s.replace('</resources>', line + '</resources>', 1)
        english.write_text(s)
    else:
        english.write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n' + line + '</resources>\n')


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    root = Path(sys.argv[1])
    patch_app(root)
    patch_sidebar(root)
    patch_chat_input(root)
    patch_settings(root)
    patch_names(root)
    print('v10 aplicada: nome, início guiado, sem Pals e configurações em abas.')


if __name__ == '__main__':
    main()
