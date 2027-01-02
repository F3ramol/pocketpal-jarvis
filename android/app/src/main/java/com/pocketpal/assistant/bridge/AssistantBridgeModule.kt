package com.pocketpal.assistant.bridge

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.pocketpal.assistant.accessibility.ActionResult
import com.pocketpal.assistant.accessibility.AssistantAccessibilityService
import com.pocketpal.assistant.overlay.AssistantOverlayService
import com.pocketpal.assistant.i18n.Lang
import com.pocketpal.assistant.wiki.OfflineWiki
import java.util.concurrent.Executors

/** The native half of src/assistant/native/AssistantBridge.ts. */
class AssistantBridgeModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
    private val phone = PhoneCommands(ctx)
    /** One thread, so that actions keep their order and may wait. */
    private val worker = Executors.newSingleThreadExecutor()
    /** The Wikipedia has its own: a search never waits behind a tap. */
    private val reader = Executors.newSingleThreadExecutor()
    private var picking: Promise? = null

    private val pickerResult = object : ActivityEventListener {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode != PICK_WIKI) return
            val promise = picking ?: return
            picking = null
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri == null) {
                promise.resolve(null)
                return
            }
            reader.execute {
                try {
                    promise.resolve(OfflineWiki.choose(ctx, uri).toMap())
                } catch (e: Exception) {
                    promise.reject("WIKI", e)
                }
            }
        }

        override fun onNewIntent(intent: Intent) = Unit
    }

    init {
        Lang.load(ctx)
        ctx.addActivityEventListener(pickerResult)
    }

    override fun getName() = "AssistantBridge"

    override fun invalidate() {
        ctx.removeActivityEventListener(pickerResult)
        worker.shutdown()
        reader.shutdown()
        super.invalidate()
    }

    private fun wiki(promise: Promise, block: () -> Any?) {
        reader.execute {
            try {
                promise.resolve(block())
            } catch (e: Exception) {
                promise.reject("WIKI", e.message ?: Lang.tr("A Wikipédia falhou.", "Wikipedia failed."), e)
            }
        }
    }

    private fun OfflineWiki.Status.toMap() = Arguments.createMap().also {
        it.putBoolean("ready", ready)
        it.putString("name", name)
        it.putInt("articles", articles)
        it.putBoolean("fullText", fullText)
        if (problem != null) it.putString("problem", problem)
        it.putString("folder", folder)
    }

    private fun List<OfflineWiki.Hit>.toArray() = Arguments.createArray().also { array ->
        forEach { hit ->
            array.pushMap(Arguments.createMap().also {
                it.putString("title", hit.title)
                it.putString("path", hit.path)
                it.putString("snippet", hit.snippet)
            })
        }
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
        check(!PhoneLock.isLocked(ctx)) { Lang.tr("O celular está bloqueado.", "The phone is locked.") }
        block()
    }

    private fun onScreen(promise: Promise, block: (AssistantAccessibilityService) -> Any?) {
        val service = AssistantAccessibilityService.current
        if (service == null) {
            promise.reject("ACCESSIBILITY_OFF", Lang.tr("Ative o OAIJP em Acessibilidade para ele mexer na tela.", "Turn OAIJP on in Accessibility so it can use the screen."))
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
            promise.reject("OVERLAY_PERMISSION", Lang.tr("Permita que o OAIJP apareça sobre outros apps.", "Allow OAIJP to display over other apps."))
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

    // --- Offline Wikipedia: only reads a file, so the lock screen may use it ---

    @ReactMethod
    fun wikiStatus(promise: Promise) = wiki(promise) { OfflineWiki.status(ctx).toMap() }

    /** The Android file picker; null when the person backed out. */
    @ReactMethod
    fun wikiChoose(promise: Promise) {
        val activity = ctx.currentActivity
        if (activity == null) {
            promise.reject("WIKI", Lang.tr("Abra o OAIJP para escolher o arquivo.", "Open OAIJP to choose the file."))
            return
        }
        picking?.resolve(null)
        picking = promise
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        try {
            activity.startActivityForResult(intent, PICK_WIKI)
        } catch (e: Exception) {
            picking = null
            promise.reject("WIKI", Lang.tr("Este celular não abriu a escolha de arquivos.", "This phone did not open the file picker."), e)
        }
    }

    /** Downloads a Wikipedia with Android's downloader, into the app's folder. */
    @ReactMethod
    fun wikiDownload(url: String, fileName: String, wifiOnly: Boolean, promise: Promise) = wiki(promise) {
        OfflineWiki.download(ctx, url, fileName, wifiOnly)
        true
    }

    @ReactMethod
    fun wikiDownloadProgress(promise: Promise) = wiki(promise) {
        val p = OfflineWiki.progress(ctx)
        Arguments.createMap().also {
            it.putString("state", p.state)
            it.putDouble("done", p.done.toDouble())
            it.putDouble("total", p.total.toDouble())
            it.putInt("reason", p.reason)
            it.putString("name", p.name)
        }
    }

    @ReactMethod
    fun wikiDownloadCancel(promise: Promise) = wiki(promise) {
        OfflineWiki.cancelDownload(ctx)
        true
    }

    @ReactMethod
    fun wikiUseFolder(promise: Promise) = wiki(promise) { OfflineWiki.useFolder(ctx).toMap() }

    @ReactMethod
    fun wikiForget(promise: Promise) = wiki(promise) {
        OfflineWiki.forget(ctx)
        true
    }

    @ReactMethod
    fun wikiSearch(words: String, max: Double, promise: Promise) =
        wiki(promise) { OfflineWiki.search(ctx, words, max.toInt()).toArray() }

    @ReactMethod
    fun wikiSuggest(words: String, max: Double, promise: Promise) =
        wiki(promise) { OfflineWiki.suggest(ctx, words, max.toInt()).toArray() }

    /** {title, text}, or null when there is no such article. */
    @ReactMethod
    fun wikiRead(pathOrTitle: String, promise: Promise) = wiki(promise) {
        OfflineWiki.read(ctx, pathOrTitle)?.let { (title, text) ->
            Arguments.createMap().also {
                it.putString("title", title)
                it.putString("text", text)
            }
        }
    }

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

    @ReactMethod
    fun setLanguage(language: String) = Lang.set(ctx, language)

    /** What the model thought and did, under the island when it is opened. */
    @ReactMethod
    fun setReasoning(text: String) = AssistantOverlayService.setReasoning(text)

    // Required by NativeEventEmitter.
    @ReactMethod fun addListener(eventName: String) = Unit
    @ReactMethod fun removeListeners(count: Double) = Unit

    private companion object {
        const val PICK_WIKI = 7105
    }
}
