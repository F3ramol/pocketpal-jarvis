package com.pocketpal.assistant.bridge

import android.app.KeyguardManager
import android.content.Context

/** Asked every time and never kept: an old answer would outlive the unlock. */
object PhoneLock {
    fun isLocked(context: Context): Boolean =
        (context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked
}
