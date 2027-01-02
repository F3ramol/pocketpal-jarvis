package com.pocketpal.assistant.i18n

import android.content.Context

/**
 * The language the person picked in the app (Portuguese or English), kept so
 * that the island and the notification follow it even before JavaScript runs.
 */
object Lang {
    private const val PREFS = "jarvis_language"
    private const val KEY = "language"

    @Volatile
    private var english: Boolean? = null

    fun load(context: Context) {
        if (english == null) {
            english = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(KEY, "pt") == "en"
        }
    }

    fun set(context: Context, language: String) {
        english = language == "en"
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY, if (language == "en") "en" else "pt").apply()
    }

    /** The text in the person's language; both are written side by side. */
    fun tr(pt: String, en: String): String = if (english == true) en else pt
}
