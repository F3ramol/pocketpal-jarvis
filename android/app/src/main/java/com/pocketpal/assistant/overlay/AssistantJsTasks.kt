package com.pocketpal.assistant.overlay

import android.app.Application
import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.jstasks.HeadlessJsTaskEventListener

/**
 * Runs Jarvis' JavaScript without a screen, starting React Native if Android
 * had closed it. Main thread only. Names must match register.ts.
 */
object AssistantJsTasks {
    const val SESSION = "JarvisSession"
    const val WARM_UP = "JarvisWarmUp"

    private val ids = HashMap<String, Int>()
    private val starting = HashSet<String>()

    fun context(app: Application): ReactContext? =
        (app as ReactApplication).reactHost?.currentReactContext

    fun isRunning(app: Application, task: String): Boolean {
        if (task in starting) return true
        val id = ids[task] ?: return false
        val context = context(app) ?: return false
        return HeadlessJsTaskContext.getInstance(context).isTaskRunning(id)
    }

    /** `onFinish` runs on the main thread when the task's promise settles. */
    fun start(app: Application, task: String, onFinish: () -> Unit) {
        if (isRunning(app, task)) return
        val context = context(app)
        if (context != null) {
            launch(context, task, onFinish)
            return
        }
        val host = checkNotNull((app as ReactApplication).reactHost) { "ReactHost ausente" }
        starting.add(task)
        host.addReactInstanceEventListener(object : ReactInstanceEventListener {
            override fun onReactContextInitialized(context: ReactContext) {
                host.removeReactInstanceEventListener(this)
                context.runOnUiQueueThread {
                    starting.remove(task)
                    launch(context, task, onFinish)
                }
            }
        })
        host.start()
    }

    fun emit(app: Application, event: String, value: Any?) {
        context(app)?.takeIf { it.hasActiveReactInstance() }?.emitDeviceEvent(event, value)
    }

    private fun launch(context: ReactContext, task: String, onFinish: () -> Unit) {
        val tasks = HeadlessJsTaskContext.getInstance(context)
        val id = tasks.startTask(HeadlessJsTaskConfig(task, Arguments.createMap(), 0, true))
        ids[task] = id
        tasks.addTaskEventListener(object : HeadlessJsTaskEventListener {
            override fun onHeadlessJsTaskStart(taskId: Int) = Unit
            override fun onHeadlessJsTaskFinish(taskId: Int) {
                if (taskId != id) return
                tasks.removeTaskEventListener(this)
                context.runOnUiQueueThread(onFinish)
            }
        })
    }
}
