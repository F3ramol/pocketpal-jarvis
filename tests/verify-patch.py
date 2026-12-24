from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1]
def read(path: str) -> str:
    return (root / path).read_text()

checks = {
    'AccessibilityService exists': 'class AssistantAccessibilityService' in read('android/app/src/main/java/com/pocketpal/assistant/accessibility/AssistantAccessibilityService.kt'),
    'password/OTP filtering': 'isSensitiveEntry' in read('android/app/src/main/java/com/pocketpal/assistant/accessibility/AssistantAccessibilityService.kt'),
    'navigation Enter is restricted': 'isSafeNavigationField' in read('android/app/src/main/java/com/pocketpal/assistant/accessibility/AssistantAccessibilityService.kt'),
    'native bridge exposes pressEnter': 'fun pressEnter(' in read('android/app/src/main/java/com/pocketpal/assistant/bridge/AssistantBridgeModule.kt'),
    'overlay is foreground and draggable': 'startForeground(7104, notification)' in read('android/app/src/main/java/com/pocketpal/assistant/overlay/AssistantOverlayService.kt') and 'MotionEvent.ACTION_MOVE' in read('android/app/src/main/java/com/pocketpal/assistant/overlay/AssistantOverlayService.kt'),
    'TalentEngine adapter': 'implements TalentEngine' in read('src/services/talents/AndroidControlEngine.ts'),
    'post-action screen verification': 'Tela após a ação' in read('src/services/talents/AndroidControlEngine.ts'),
    'sensitive action block': 'BLOCKED_TAP' in read('src/services/talents/AndroidControlEngine.ts'),
    'JSON fallback patched into AgentRunner': 'parseTextTalentCall' in read('scripts/apply-pocketpal-patch.sh') and 'Resultado da ação' in read('scripts/apply-pocketpal-patch.sh'),
    'voice entry uses existing ChatView callback': 'AssistantBridge.onOverlayActivated' in read('scripts/apply-pocketpal-patch.sh') and 'onVoiceModePress({' in read('scripts/apply-pocketpal-patch.sh'),
    'settings card integrated': 'AssistantSettingsCard' in read('scripts/apply-pocketpal-patch.sh'),
    'online settings hidden': 'HFTokenSheet' in read('scripts/apply-pocketpal-patch.sh') and 'LocalApiServerCard' in read('scripts/apply-pocketpal-patch.sh') and 'remove_named_imports' in read('scripts/apply-pocketpal-patch.sh'),
    'overlay activates existing voice mode': 'AssistantBridge.onOverlayActivated' in read('scripts/apply-pocketpal-patch.sh') and 'focusInputRef.current = focusInput;' in read('scripts/apply-pocketpal-patch.sh'),
    'Pals screen is local-only and preconfigures Jarvis': 'getLocalPals()' in read('src/screens/PalsScreen/PalsScreen.local.tsx') and 'palStore.ready' in read('src/screens/PalsScreen/PalsScreen.local.tsx') and 'searchPalsHubPals' not in read('src/screens/PalsScreen/PalsScreen.local.tsx') and "name = 'Jarvis'" in read('src/screens/PalsScreen/PalsScreen.local.tsx') and "name: 'android_control'" in read('src/screens/PalsScreen/PalsScreen.local.tsx'),
    'online talents are not registered': "talentRegistry.register(new WebSearchEngine(searchAccess))" in read('scripts/apply-pocketpal-patch.sh') and "s = s.replace(" in read('scripts/apply-pocketpal-patch.sh'),
    'local-only build flags': 'ENABLE_PALSHUB_INTEGRATION=false' in read('.github/workflows/android-build.yml') and 'ENABLE_AUTHENTICATION=false' in read('.github/workflows/android-build.yml') and 'ENABLE_OFFLINE_MODE=true' in read('.github/workflows/android-build.yml'),
    'workflow builds official PocketPal': 'repository: a-ghorbani/pocketpal-ai' in read('.github/workflows/android-build.yml'),
    'workflow checks TypeScript': 'yarn typecheck' in read('.github/workflows/android-build.yml'),
    'separate app ID protects original install': 'applicationIdSuffix \".jarvis\"' in read('scripts/apply-pocketpal-patch.sh'),
}
for name, ok in checks.items():
    print(('OK   ' if ok else 'FAIL ') + name)
if not all(checks.values()):
    sys.exit(1)
