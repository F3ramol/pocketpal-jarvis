package com.pocketpal.assistant.bridge

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.provider.Settings
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.pocketpal.assistant.accessibility.AssistantAccessibilityService
import com.pocketpal.assistant.overlay.AssistantOverlayService

class AssistantBridgeModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
    private var receiverRegistered = false
    private val activationReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == AssistantOverlayService.ACTION_ACTIVATE) {
                ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit("AssistantOverlayActivated", null)
            }
        }
    }

    override fun getName() = "AssistantBridge"

    init {
        if (!receiverRegistered) {
            val filter = IntentFilter(AssistantOverlayService.ACTION_ACTIVATE)
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.TIRAMISU) {
                ctx.registerReceiver(activationReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                @Suppress("DEPRECATION")
                ctx.registerReceiver(activationReceiver, filter)
            }
            receiverRegistered = true
        }
    }

    @ReactMethod
    fun canDrawOverlays(promise: Promise) = promise.resolve(Settings.canDrawOverlays(ctx))

    @ReactMethod
    fun openOverlayPermissionSettings(promise: Promise) {
        try {
            val intent = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${ctx.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) { promise.reject("OVERLAY_SETTINGS", e) }
    }

    @ReactMethod
    fun startFloatingButton(promise: Promise) {
        if (!Settings.canDrawOverlays(ctx)) {
            promise.reject("OVERLAY_PERMISSION", "Permissão de sobreposição não concedida")
            return
        }
        try {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                ctx.startForegroundService(Intent(ctx, AssistantOverlayService::class.java))
            } else {
                ctx.startService(Intent(ctx, AssistantOverlayService::class.java))
            }
            promise.resolve(true)
        } catch (e: Exception) { promise.reject("OVERLAY_START", e) }
    }

    @ReactMethod
    fun stopFloatingButton(promise: Promise) {
        promise.resolve(ctx.stopService(Intent(ctx, AssistantOverlayService::class.java)))
    }

    @ReactMethod
    fun openAccessibilitySettings(promise: Promise) {
        try {
            val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) { promise.reject("ACCESSIBILITY_SETTINGS", e) }
    }

    @ReactMethod
    fun isAccessibilityEnabled(promise: Promise) = promise.resolve(AssistantAccessibilityService.isConnected())

    @ReactMethod
    fun readScreen(promise: Promise) {
        val service = AssistantAccessibilityService.current
        if (service == null) promise.reject("ACCESSIBILITY_OFF", "Ative o serviço de Acessibilidade do assistente")
        else promise.resolve(service.readActiveWindow())
    }

    @ReactMethod
    fun tapText(text: String, promise: Promise) {
        val service = AssistantAccessibilityService.current
        if (service == null) promise.reject("ACCESSIBILITY_OFF", "Acessibilidade não está conectada")
        else promise.resolve(service.tapText(text))
    }

    @ReactMethod
    fun typeInto(textToFind: String, value: String, promise: Promise) {
        val service = AssistantAccessibilityService.current
        if (service == null) promise.reject("ACCESSIBILITY_OFF", "Acessibilidade não está conectada")
        else promise.resolve(service.setText(textToFind, value))
    }

    @ReactMethod
    fun pressEnter(target: String, promise: Promise) {
        val service = AssistantAccessibilityService.current
        if (service == null) promise.reject("ACCESSIBILITY_OFF", "Acessibilidade não está conectada")
        else promise.resolve(service.pressNavigationEnter(target))
    }

    @ReactMethod
    fun scroll(direction: String, promise: Promise) {
        val service = AssistantAccessibilityService.current
        if (service == null) promise.reject("ACCESSIBILITY_OFF", "Acessibilidade não está conectada")
        else promise.resolve(service.scroll(direction))
    }

    @ReactMethod
    fun goBack(promise: Promise) {
        val service = AssistantAccessibilityService.current
        if (service == null) promise.reject("ACCESSIBILITY_OFF", "Acessibilidade não está conectada")
        else promise.resolve(service.globalBack())
    }

    @ReactMethod
    fun listApps(promise: Promise) {
        val service = AssistantAccessibilityService.current
        if (service == null) {
            promise.reject("ACCESSIBILITY_OFF", "Acessibilidade não está conectada")
            return
        }
        val apps = Arguments.createArray()
        service.listLaunchableApps().forEach { (packageName, label) ->
            val item = Arguments.createMap().apply {
                putString("packageName", packageName)
                putString("label", label)
            }
            apps.pushMap(item)
        }
        promise.resolve(apps)
    }

    @ReactMethod
    fun launchApp(packageName: String, promise: Promise) {
        val service = AssistantAccessibilityService.current
        if (service == null) promise.reject("ACCESSIBILITY_OFF", "Acessibilidade não está conectada")
        else promise.resolve(service.launchPackage(packageName))
    }

    @ReactMethod fun addListener(eventName: String) = Unit
    @ReactMethod fun removeListeners(count: Int) = Unit

    override fun invalidate() {
        if (receiverRegistered) {
            try { ctx.unregisterReceiver(activationReceiver) } catch (_: Exception) { }
            receiverRegistered = false
        }
        super.invalidate()
    }
}
