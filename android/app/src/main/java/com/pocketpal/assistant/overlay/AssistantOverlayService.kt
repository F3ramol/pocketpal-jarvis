package com.pocketpal.assistant.overlay

import com.pocketpal.assistant.i18n.Lang
import android.Manifest
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.PixelFormat
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.view.WindowManager.LayoutParams
import com.pocketpal.assistant.accessibility.AssistantAccessibilityService
import com.pocketpal.assistant.bridge.PhoneLock
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.min

/**
 * Keeps the bubble and the island on screen, holds the microphone right while
 * PocketPal is closed, and starts the JavaScript session on a tap.
 */
class AssistantOverlayService : Service() {
    private val main = Handler(Looper.getMainLooper())
    /**
     * Android hides the windows of ordinary apps behind the lock screen, but
     * not those of an accessibility service. Null while the phone is unlocked.
     */
    private var lockHost: AssistantAccessibilityService? = null
    private val windows: WindowManager
        get() = (lockHost ?: this).getSystemService(WINDOW_SERVICE) as WindowManager
    private val screenChanges = object : BroadcastReceiver() {
        // The lock may come seconds after the screen goes off; nobody sees the
        // bubble meanwhile, so it moves at once.
        override fun onReceive(context: Context, intent: Intent) =
            place(goingDark = intent.action == Intent.ACTION_SCREEN_OFF)
    }
    private var bubble: OrbView? = null
    private var bubbleParams: LayoutParams? = null
    private var island: IslandView? = null
    private var state = AssistantState.IDLE
    private var reasoning = ""
    private var wakeLock: PowerManager.WakeLock? = null
    private var microphoneType = false
    private var notified: Pair<AssistantState, String>? = null

    private val hideIsland = Runnable { show(AssistantState.IDLE, "", "") }
    private val fadeBubble = Runnable {
        if (state == AssistantState.IDLE) bubble?.animate()?.alpha(0.55f)?.setDuration(500)?.start()
    }

    override fun onCreate() {
        super.onCreate()
        Lang.load(this)
        registerReceiver(screenChanges, IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_USER_PRESENT)
        })
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        // Android kills an app that asks for a foreground service and does not
        // show its notification, so this comes before any other check.
        promote()
        if (!Settings.canDrawOverlays(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (bubble == null) {
            place()
            showBubble()
            current = this
            AssistantJsTasks.emit(application, EVENT_CHANGED, true)
            // Not after Android revives the service by itself: loading a model
            // then could make it kill the app again.
            if (intent != null && intent.action != ACTION_TAP) runTask(AssistantJsTasks.WARM_UP) {}
        }
        if (intent?.action == ACTION_TAP) onTap()
        return START_STICKY
    }

    override fun onDestroy() {
        current = null
        unregisterReceiver(screenChanges)
        main.removeCallbacksAndMessages(null)
        bubble?.let(::detach)
        island?.let(::detach)
        bubble = null
        island = null
        releaseWakeLock()
        if (AssistantJsTasks.isRunning(application, AssistantJsTasks.SESSION)) {
            AssistantJsTasks.emit(application, EVENT_BUTTON, "cancel")
        }
        AssistantJsTasks.emit(application, EVENT_CHANGED, false)
        super.onDestroy()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // Its width depends on the screen; the next update builds it again.
        island?.let(::detach)
        island = null
        bubble?.post { snapToEdge(animated = false) }
    }

    // --- Foreground service and microphone ---

    /** The microphone type is refused when nothing of the app is visible. */
    private fun promote() {
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification)
            microphoneType = true
            return
        }
        val special = ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            try {
                startForeground(
                    NOTIFICATION_ID, notification,
                    special or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                )
                microphoneType = true
                return
            } catch (e: SecurityException) {
                Log.w(TAG, "Microfone em segundo plano recusado", e)
            }
        }
        microphoneType = false
        startForeground(NOTIFICATION_ID, notification, special)
    }

    /** Main thread. The permission may have been granted after the bubble began. */
    private fun ensureMicrophone(): Boolean {
        if (!microphoneType) promote()
        return microphoneType
    }

    private fun buildNotification(): Notification {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(CHANNEL, "Jarvis", NotificationManager.IMPORTANCE_LOW).apply {
                description = Lang.tr("Mostra o que o Jarvis está fazendo e mantém a bolha ativa.", "Shows what Jarvis is doing and keeps the bubble on.")
                setShowBadge(false)
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
        @Suppress("DEPRECATION")
        val builder =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL)
            else Notification.Builder(this)
        val title = notified?.second?.takeIf { it.isNotBlank() } ?: Lang.tr("Jarvis pronto", "Jarvis ready")
        val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
            PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
        }
        val stop = PendingIntent.getService(
            this, 1, Intent(this, AssistantOverlayService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE
        )
        // Android 16 shows it as a live chip in the status bar while he works.
        if (state != AssistantState.IDLE) builder.extras.putBoolean("android.requestPromotedOngoing", true)
        @Suppress("DEPRECATION")
        return builder
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle(title)
            .setContentText(Lang.tr("Toque na bolha para falar.", "Tap the bubble to talk."))
            .setContentIntent(open)
            .setColor(state.color)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, "Desligar", stop).build())
            .build()
    }

    // --- Session ---

    private fun onTap() {
        bubble?.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
        if (AssistantJsTasks.isRunning(application, AssistantJsTasks.SESSION)) {
            AssistantJsTasks.emit(application, EVENT_TAP, null)
            return
        }
        reasoning = ""
        island?.setReasoning("")
        show(AssistantState.PREPARING, Lang.tr("Um instante", "One moment"), "")
        acquireWakeLock()
        runTask(AssistantJsTasks.SESSION) {
            releaseWakeLock()
            // An error stays up for a moment, then hides by itself.
            if (state != AssistantState.ERROR) show(AssistantState.IDLE, "", "")
        }
    }

    private fun runTask(task: String, onFinish: () -> Unit) {
        try {
            AssistantJsTasks.start(application, task, onFinish)
        } catch (e: Exception) {
            Log.e(TAG, "Falha ao iniciar $task", e)
            onFinish()
            if (task == AssistantJsTasks.SESSION) {
                show(AssistantState.ERROR, Lang.tr("O Jarvis não iniciou", "Jarvis did not start"), Lang.tr("Abra o OAIJP e tente de novo.", "Open OAIJP and try again."))
            }
        }
    }

    private fun onIslandButton(name: String) {
        if (AssistantJsTasks.isRunning(application, AssistantJsTasks.SESSION)) {
            AssistantJsTasks.emit(application, EVENT_BUTTON, name)
        }
        if (name == "cancel") {
            island?.expanded = false
            show(AssistantState.IDLE, "", "")
        }
    }

    private fun acquireWakeLock() {
        val lock = wakeLock ?: (getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "PocketPalJarvis:session")
            .apply { setReferenceCounted(false) }
            .also { wakeLock = it }
        lock.acquire(WAKE_LOCK_MS)
    }

    private fun releaseWakeLock() {
        wakeLock?.takeIf { it.isHeld }?.release()
    }

    // --- Bubble ---

    @SuppressLint("ClickableViewAccessibility")
    private fun showBubble() {
        val size = dp(64)
        val saved = getSharedPreferences(PREFS, MODE_PRIVATE)
        val params = overlayParams(size, size).apply {
            gravity = Gravity.TOP or Gravity.START
            x = saved.getInt("x", screenWidth() - size)
            y = saved.getInt("y", screenHeight() / 2)
        }
        val view = OrbView(this).apply {
            contentDescription = Lang.tr("Falar com o Jarvis", "Talk to Jarvis")
            setOnClickListener {
                // Starting again while the bubble is visible renews the right
                // to use the microphone after Android restarted the service.
                try {
                    startService(this@AssistantOverlayService, ACTION_TAP)
                } catch (e: Exception) {
                    Log.w(TAG, "Toque sem renovar o serviço", e)
                    onTap()
                }
            }
        }
        val slop = ViewConfiguration.get(this).scaledTouchSlop
        var downX = 0f
        var downY = 0f
        var startX = 0
        var startY = 0
        var moved = false
        view.setOnTouchListener { touched, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    wakeBubble()
                    downX = event.rawX
                    downY = event.rawY
                    startX = params.x
                    startY = params.y
                    moved = false
                    touched.animate().scaleX(0.88f).scaleY(0.88f).setDuration(80).start()
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downX
                    val dy = event.rawY - downY
                    if (abs(dx) > slop || abs(dy) > slop) moved = true
                    if (moved) {
                        params.x = (startX + dx.toInt()).coerceIn(0, maxOf(0, screenWidth() - size))
                        params.y = (startY + dy.toInt()).coerceIn(0, maxOf(0, screenHeight() - size))
                        update(touched, params)
                    }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    touched.animate().scaleX(1f).scaleY(1f).setDuration(120).start()
                    if (moved) snapToEdge(animated = true)
                    else if (event.actionMasked == MotionEvent.ACTION_UP) touched.performClick()
                }
            }
            true
        }
        bubble = view
        bubbleParams = params
        attach(view, params)
        snapToEdge(animated = false)
        wakeBubble()
    }

    private fun wakeBubble() {
        main.removeCallbacks(fadeBubble)
        bubble?.animate()?.alpha(1f)?.setDuration(120)?.start()
        main.postDelayed(fadeBubble, 4000)
    }

    private fun snapToEdge(animated: Boolean) {
        val view = bubble ?: return
        val params = bubbleParams ?: return
        val right = maxOf(0, screenWidth() - params.width)
        val target = if (params.x + params.width / 2 < screenWidth() / 2) 0 else right
        params.y = params.y.coerceIn(0, maxOf(0, screenHeight() - params.height))
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putInt("x", target).putInt("y", params.y).apply()
        if (!animated) {
            params.x = target
            update(view, params)
            return
        }
        ValueAnimator.ofInt(params.x, target).apply {
            duration = 180
            addUpdateListener {
                params.x = it.animatedValue as Int
                update(view, params)
            }
            start()
        }
    }

    // --- Island ---

    /** Main thread. */
    private fun show(next: AssistantState, title: String, detail: String) {
        main.removeCallbacks(hideIsland)
        state = next
        bubble?.state = next
        // Someone reading the reasoning keeps it until they close it.
        val reading = island?.expanded == true
        if (next == AssistantState.IDLE && reading) {
            island?.show(AssistantState.DONE, Lang.tr("Pronto", "Done"), Lang.tr("Toque no ✕ para fechar.", "Tap ✕ to close."))
        } else if (next == AssistantState.IDLE) {
            island?.let { old ->
                island = null
                old.animateOut { detach(old) }
            }
            main.postDelayed(fadeBubble, 4000)
        } else {
            wakeBubble()
            val view = island ?: addIsland()
            view.show(next, title, detail)
            when {
                reading -> Unit
                next == AssistantState.DONE -> main.postDelayed(hideIsland, 6000)
                next == AssistantState.ERROR -> main.postDelayed(hideIsland, 5000)
                else -> Unit
            }
        }
        // Answers change word by word; the notification only by state.
        if (notified != next to title) {
            notified = next to title
            getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, buildNotification())
        }
    }

    private fun addIsland(): IslandView {
        val width = min(screenWidth() - dp(24), dp(420))
        val view = IslandView(this, width, ::onIslandButton)
        val params = overlayParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = dp(6)
        }
        attach(view, params)
        view.setReasoning(reasoning)
        view.animateIn()
        island = view
        return view
    }

    /** Main thread. Puts the bubble and the island where they can be seen now. */
    private fun place(goingDark: Boolean = false) {
        val host = AssistantAccessibilityService.current?.takeIf { goingDark || PhoneLock.isLocked(this) }
        if (host === lockHost) return
        val shown = listOfNotNull(bubble, island)
        shown.forEach(::detach)
        lockHost = host
        shown.forEach { attach(it, it.layoutParams as LayoutParams) }
    }

    private fun attach(view: View, params: LayoutParams) {
        // The token belongs to the previous host; the new one fills in its own.
        params.token = null
        params.type = windowType()
        try {
            windows.addView(view, params)
        } catch (e: WindowManager.BadTokenException) {
            if (lockHost == null) throw e
            Log.w(TAG, "Sem lugar na tela de bloqueio", e)
            lockHost = null
            attach(view, params)
        }
    }

    @Suppress("DEPRECATION")
    private fun windowType(): Int = when {
        lockHost != null -> LayoutParams.TYPE_ACCESSIBILITY_OVERLAY
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.O -> LayoutParams.TYPE_APPLICATION_OVERLAY
        else -> LayoutParams.TYPE_PHONE
    }

    private fun overlayParams(width: Int, height: Int): LayoutParams {
        // Not focusable: the app below keeps its keyboard and its focus.
        return LayoutParams(
            width, height, windowType(),
            LayoutParams.FLAG_NOT_FOCUSABLE or LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        )
    }

    private fun update(view: View, params: LayoutParams) {
        if (view.isAttachedToWindow) windows.updateViewLayout(view, params)
    }

    private fun detach(view: View) {
        try {
            windows.removeViewImmediate(view)
        } catch (_: IllegalArgumentException) {
            // Already gone.
        }
    }

    private fun covers(x: Int, y: Int): Boolean = listOfNotNull(bubble, island).any { view ->
        val at = IntArray(2).also(view::getLocationOnScreen)
        Rect(at[0], at[1], at[0] + view.width, at[1] + view.height).contains(x, y)
    }

    private fun setOverlaysVisible(visible: Boolean) {
        val value = if (visible) View.VISIBLE else View.INVISIBLE
        bubble?.visibility = value
        island?.visibility = value
    }

    private fun screenWidth(): Int = resources.displayMetrics.widthPixels
    private fun screenHeight(): Int = resources.displayMetrics.heightPixels
    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    companion object {
        private const val TAG = "Jarvis"
        private const val ACTION_TAP = "com.pocketpal.assistant.TAP"
        private const val ACTION_STOP = "com.pocketpal.assistant.STOP"
        private const val CHANNEL = "pocketpal_assistant_overlay"
        private const val PREFS = "jarvis_bubble"
        private const val NOTIFICATION_ID = 7104
        private const val WAKE_LOCK_MS = 10 * 60_000L

        // Must match AssistantBridge.ts.
        private const val EVENT_TAP = "AssistantBubbleTap"
        private const val EVENT_BUTTON = "AssistantIslandButton"
        private const val EVENT_CHANGED = "AssistantBubbleChanged"

        @Volatile
        var current: AssistantOverlayService? = null
            private set

        fun startService(context: Context, action: String? = null) {
            val intent = Intent(context, AssistantOverlayService::class.java).setAction(action)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent)
            else context.startService(intent)
        }

        fun setIsland(key: String, title: String, detail: String) {
            val service = current ?: return
            service.main.post {
                if (current === service) service.show(AssistantState.of(key), title, detail)
            }
        }

        fun setReasoning(text: String) {
            val service = current ?: return
            service.main.post {
                if (current !== service) return@post
                service.reasoning = text
                service.island?.setReasoning(text)
            }
        }

        /** The accessibility service came or went. */
        fun placeAgain() {
            val service = current ?: return
            service.main.post { if (current === service) service.place() }
        }

        fun setLevel(level: Float) {
            val service = current ?: return
            service.main.post {
                service.bubble?.setLevel(level)
                service.island?.setLevel(level)
            }
        }

        fun prepareMicrophone(done: (Boolean) -> Unit) {
            val service = current ?: return done(true)
            service.main.post { done(service.ensureMicrophone()) }
        }

        /**
         * Runs a screen gesture at a point; the bubble and the island step
         * aside when they would catch it. Not from the main thread.
         */
        fun <T> clearAt(x: Int, y: Int, gesture: () -> T): T {
            val service = current ?: return gesture()
            val hidden = service.onMain { service.covers(x, y).also { if (it) service.setOverlaysVisible(false) } }
            if (hidden != true) return gesture()
            try {
                Thread.sleep(80)
                return gesture()
            } finally {
                service.main.post { service.setOverlaysVisible(true) }
            }
        }

        private fun <T> AssistantOverlayService.onMain(block: () -> T): T? {
            var result: T? = null
            val done = CountDownLatch(1)
            main.post {
                result = block()
                done.countDown()
            }
            done.await(1, TimeUnit.SECONDS)
            return result
        }
    }
}
