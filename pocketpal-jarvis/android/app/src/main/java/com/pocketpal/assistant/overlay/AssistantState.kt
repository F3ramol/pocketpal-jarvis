package com.pocketpal.assistant.overlay

import android.graphics.Color

/** What Jarvis is doing. `key` matches IslandState in AssistantBridge.ts. */
/**
 * Black and white only: `color` is the orb's ring and `accent` its glow. The
 * state shows in the motion inside the orb, never in a colour.
 */
enum class AssistantState(val key: String, val color: Int, val accent: Int) {
    IDLE("idle", Color.rgb(170, 170, 170), Color.rgb(120, 120, 120)),
    PREPARING("preparing", Color.rgb(120, 120, 120), Color.rgb(90, 90, 90)),
    LISTENING("listening", Color.WHITE, Color.WHITE),
    PROCESSING("processing", Color.rgb(220, 220, 220), Color.rgb(160, 160, 160)),
    THINKING("thinking", Color.rgb(220, 220, 220), Color.rgb(160, 160, 160)),
    ACTING("acting", Color.WHITE, Color.rgb(200, 200, 200)),
    SPEAKING("speaking", Color.WHITE, Color.rgb(200, 200, 200)),
    CONFIRM("confirm", Color.WHITE, Color.WHITE),
    DONE("done", Color.rgb(200, 200, 200), Color.rgb(140, 140, 140)),
    ERROR("error", Color.WHITE, Color.rgb(140, 140, 140));

    companion object {
        fun of(key: String): AssistantState = entries.firstOrNull { it.key == key } ?: IDLE
    }
}
