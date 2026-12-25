package com.pocketpal.assistant.overlay

import android.graphics.Color

/** What Jarvis is doing. `key` matches IslandState in AssistantBridge.ts. */
enum class AssistantState(val key: String, val color: Int, val accent: Int) {
    IDLE("idle", Color.rgb(108, 123, 255), Color.rgb(61, 214, 208)),
    PREPARING("preparing", Color.rgb(120, 130, 160), Color.rgb(170, 180, 210)),
    LISTENING("listening", Color.rgb(35, 206, 165), Color.rgb(90, 240, 220)),
    PROCESSING("processing", Color.rgb(80, 150, 255), Color.rgb(120, 210, 255)),
    THINKING("thinking", Color.rgb(150, 100, 255), Color.rgb(220, 130, 255)),
    ACTING("acting", Color.rgb(255, 140, 50), Color.rgb(255, 200, 90)),
    SPEAKING("speaking", Color.rgb(70, 130, 255), Color.rgb(80, 220, 255)),
    CONFIRM("confirm", Color.rgb(255, 190, 40), Color.rgb(255, 225, 120)),
    DONE("done", Color.rgb(50, 200, 110), Color.rgb(130, 240, 160)),
    ERROR("error", Color.rgb(240, 80, 90), Color.rgb(255, 150, 140));

    companion object {
        fun of(key: String): AssistantState = entries.firstOrNull { it.key == key } ?: IDLE
    }
}
