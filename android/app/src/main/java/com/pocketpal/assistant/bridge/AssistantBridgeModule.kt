package com.pocketpal.assistant.bridge

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.pocketpal.assistant.accessibility.ActionResult
import com.pocketpal.assistant.accessibility.AssistantAccessibilityService
import com.pocketpal.assistant.overlay.AssistantOverlayService
import java.util.concurrent.Executors

/** The native half of src/assistant/native/AssistantBridge.ts. */
class AssistantBridgeModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
    private val phone = PhoneCommands(ctx)
    /** One thread, so that actions keep their order and may wait. */
    private val worker = Executors.newSingleThreadExecutor()

    override fun getName() = "AssistantBridge"

    override fun invalidate() {
        worker.shutdown()
        super.invalidate()
    }

    private fun run(promise: Promise, code: String, block: () -> Any?) {
        worker.execute {
            try {
                promise.resolve(block())
            } catch (e: Exception) {
                promise.reject(code, e)
            }
        }
    }

    /** Touches the phone: refused on the lock screen, whatever the model asked. */
    private fun unlocked(promise: Promise, code: String, block: () -> Any?) = run(promise, code) {
        check(!PhoneLock.isLocked(ctx)) { "O celular está bloqueado." }
        block()
    }

    private fun onScreen(promise: Promise, block: (AssistantAccessibilityService) -> Any?) {
        val service = AssistantAccessibilityService.current
        if (service == null) {
            promise.reject("ACCESSIBILITY_OFF", "Ative o Jarvis em Acessibilidade para ele mexer na tela.")
        } else {
            unlocked(promise, "SCREEN") { block(service) }
        }
    }

    private fun ActionResult.toMap() = Arguments.createMap().also {
        it.putString("status", status)
        if (label != null) it.putString("label", label)
    }

    private fun openSettings(promise: Promise, intent: Intent) = run(promise, "SETTINGS") {
        phone.open(intent)
        true
    }

    private fun thisApp() = Uri.parse("package:${ctx.packageName}")

    // --- Permissions and setup ---

    @ReactMethod
    fun getStatus(promise: Promise) = run(promise, "STATUS") {
        val power = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
        Arguments.createMap().also {
            it.putBoolean("overlayPermission", Settings.canDrawOverlays(ctx))
            it.putBoolean("accessibility", AssistantAccessibilityService.current != null)
            it.putBoolean("bubbleRunning", AssistantOverlayService.current != null)
            it.putBoolean("batteryUnrestricted", power.isIgnoringBatteryOptimizations(ctx.packageName))
        }
    }

    @ReactMethod
    fun openOverlayPermissionSettings(promise: Promise) =
        openSettings(promise, Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, thisApp()))

    @ReactMethod
    fun openAccessibilitySettings(promise: Promise) =
        openSettings(promise, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))

    @ReactMethod
    fun openAppDetails(promise: Promise) =
        openSettings(promise, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, thisApp()))

    @SuppressLint("BatteryLife")
    @ReactMethod
    fun openBatterySettings(promise: Promise) =
        openSettings(promise, Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, thisApp()))

    @ReactMethod
    fun openVoiceSettings(promise: Promise) =
        openSettings(promise, Intent("com.android.settings.TTS_SETTINGS"))

    @ReactMethod
    fun openPocketPal(promise: Promise) = run(promise, "OPEN") { phone.launch(ctx.packageName) }

    // --- Bubble and island ---

    @ReactMethod
    fun startFloatingButton(promise: Promise) {
        if (!Settings.canDrawOverlays(ctx)) {
            promise.reject("OVERLAY_PERMISSION", "Permita que o PocketPal apareça sobre outros apps.")
            return
        }
        run(promise, "OVERLAY_START") {
            AssistantOverlayService.startService(ctx)
            true
        }
    }

    @ReactMethod
    fun stopFloatingButton(promise: Promise) = run(promise, "OVERLAY_STOP") {
        ctx.stopService(Intent(ctx, AssistantOverlayService::class.java))
    }

    @ReactMethod
    fun setIsland(state: String, title: String, detail: String) =
        AssistantOverlayService.setIsland(state, title, detail)

    @ReactMethod
    fun setLevel(level: Double) = AssistantOverlayService.setLevel(level.toFloat())

    @ReactMethod
    fun prepareMicrophone(promise: Promise) = AssistantOverlayService.prepareMicrophone { promise.resolve(it) }

    // --- Screen control ---

    @ReactMethod
    fun readScreen(promise: Promise) = onScreen(promise) { it.readScreen() }

    @ReactMethod
    fun readPage(promise: Promise) = onScreen(promise) { it.readPage() }

    @ReactMethod
    fun tap(target: String, confirmed: Boolean, promise: Promise) =
        onScreen(promise) { it.tap(target, confirmed).toMap() }

    @ReactMethod
    fun longPress(target: String, confirmed: Boolean, promise: Promise) =
        onScreen(promise) { it.longPress(target, confirmed).toMap() }

    @ReactMethod
    fun swipe(direction: String, promise: Promise) = onScreen(promise) { it.swipe(direction == "next").toMap() }

    @ReactMethod
    fun typeText(target: String?, value: String, promise: Promise) =
        onScreen(promise) { it.typeText(target, value).toMap() }

    @ReactMethod
    fun pressEnter(confirmed: Boolean, promise: Promise) = onScreen(promise) { it.pressEnter(confirmed).toMap() }

    @ReactMethod
    fun scroll(direction: String, promise: Promise) = onScreen(promise) { it.scroll(direction == "forward").toMap() }

    @ReactMethod
    fun globalAction(name: String, promise: Promise) = onScreen(promise) { it.globalAction(name).toMap() }

    @ReactMethod
    fun waitForScreen(packageName: String?, timeoutMs: Double, promise: Promise) =
        onScreen(promise) { it.waitForScreen(packageName, timeoutMs.toLong()) }

    // --- Phone ---

    @ReactMethod
    fun isLocked(promise: Promise) = promise.resolve(PhoneLock.isLocked(ctx))

    @ReactMethod
    fun listApps(promise: Promise) = run(promise, "APPS") {
        val apps = Arguments.createArray()
        phone.apps().forEach { (packageName, label) ->
            apps.pushMap(Arguments.createMap().also {
                it.putString("packageName", packageName)
                it.putString("label", label)
            })
        }
        apps
    }

    @ReactMethod
    fun launchApp(packageName: String, promise: Promise) = unlocked(promise, "LAUNCH") { phone.launch(packageName) }

    @ReactMethod
    fun openUrl(url: String, promise: Promise) = unlocked(promise, "URL") { phone.openUrl(url) }

    @ReactMethod
    fun openUrlIn(url: String, packageName: String?, promise: Promise) =
        unlocked(promise, "URL") { phone.openUrl(url, packageName) }

    @ReactMethod
    fun playMusic(query: String, packageName: String, promise: Promise) =
        unlocked(promise, "MUSIC") { phone.playMusic(query, packageName) }

    @ReactMethod
    fun systemCommand(name: String, value: String?, promise: Promise) =
        unlocked(promise, "SYSTEM") { ActionResult.of(phone.run(name, value)).toMap() }

    // Required by NativeEventEmitter.
    @ReactMethod fun addListener(eventName: String) = Unit
    @ReactMethod fun removeListeners(count: Double) = Unit
}
