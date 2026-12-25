package com.pocketpal.assistant.overlay

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.animation.DecelerateInterpolator
import android.view.animation.OvershootInterpolator
import android.widget.LinearLayout
import android.widget.TextView

/** The pill at the top of the screen that says what Jarvis is doing. */
@SuppressLint("ViewConstructor", "SetTextI18n")
class IslandView(
    context: Context,
    maxWidthPx: Int,
    private val onButton: (String) -> Unit,
) : LinearLayout(context) {
    private val density = resources.displayMetrics.density
    private val orb = OrbView(context)
    private val title = label(14f, Color.WHITE, 2).apply { typeface = Typeface.DEFAULT_BOLD }
    private val detail = label(12.5f, Color.argb(200, 255, 255, 255), 3)
    private val buttons = LinearLayout(context)
    private val shell = GradientDrawable().apply {
        cornerRadius = dp(26f)
        setColor(Color.argb(242, 12, 12, 18))
    }

    init {
        orientation = VERTICAL
        background = shell
        setPadding(dp(8f).toInt(), dp(7f).toInt(), dp(6f).toInt(), dp(7f).toInt())
        elevation = dp(8f)
        accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE

        val orbSize = dp(38f).toInt()
        val textWidth = maxWidthPx - orbSize - dp(74f).toInt()
        title.maxWidth = textWidth
        detail.maxWidth = textWidth
        val texts = LinearLayout(context).apply {
            orientation = VERTICAL
            addView(title)
            addView(detail)
        }
        val close = label(17f, Color.argb(190, 255, 255, 255), 1).apply {
            text = "✕"
            gravity = Gravity.CENTER
            contentDescription = "Cancelar"
            setOnClickListener { onButton("cancel") }
        }
        addView(LinearLayout(context).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(orb, LayoutParams(orbSize, orbSize))
            addView(texts, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply {
                marginStart = dp(8f).toInt()
            })
            addView(close, LayoutParams(dp(42f).toInt(), dp(42f).toInt()))
        })
        buttons.apply {
            gravity = Gravity.CENTER
            addView(choice("Não", Color.argb(60, 255, 255, 255)) { onButton("no") })
            addView(choice("Sim", AssistantState.DONE.color) { onButton("yes") })
        }
        addView(buttons)
    }

    fun show(state: AssistantState, titleText: String, detailText: String) {
        orb.state = state
        title.text = titleText
        // While an answer is written the newest words matter, not the first.
        detail.ellipsize =
            if (state == AssistantState.SPEAKING || state == AssistantState.THINKING) TextUtils.TruncateAt.START
            else TextUtils.TruncateAt.END
        detail.maxLines = if (detail.ellipsize == TextUtils.TruncateAt.START) 1 else 3
        detail.isSingleLine = detail.ellipsize == TextUtils.TruncateAt.START
        detail.text = detailText.replace('\n', ' ')
        detail.visibility = if (detailText.isBlank()) View.GONE else View.VISIBLE
        buttons.visibility = if (state == AssistantState.CONFIRM) View.VISIBLE else View.GONE
        shell.setStroke(dp(1.5f).toInt(), (state.color and 0x00FFFFFF) or (0xB0 shl 24))
    }

    fun setLevel(level: Float) = orb.setLevel(level)

    fun animateIn() {
        animate().cancel()
        scaleX = 0.4f
        scaleY = 0.6f
        alpha = 0f
        translationY = -dp(24f)
        animate().scaleX(1f).scaleY(1f).alpha(1f).translationY(0f)
            .setDuration(320).setInterpolator(OvershootInterpolator(1.1f)).start()
    }

    fun animateOut(end: () -> Unit) {
        animate().cancel()
        animate().scaleX(0.5f).scaleY(0.6f).alpha(0f).translationY(-dp(20f))
            .setDuration(200).setInterpolator(DecelerateInterpolator()).withEndAction(end).start()
    }

    private fun choice(text: String, color: Int, action: () -> Unit): View =
        label(14f, Color.WHITE, 1).apply {
            this.text = text
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                cornerRadius = dp(20f)
                setColor(color)
            }
            layoutParams = LayoutParams(dp(110f).toInt(), dp(42f).toInt()).apply {
                val margin = dp(6f).toInt()
                setMargins(margin, margin, margin, margin)
            }
            setOnClickListener { action() }
        }

    private fun label(size: Float, color: Int, lines: Int) = TextView(context).apply {
        textSize = size
        setTextColor(color)
        maxLines = lines
        ellipsize = TextUtils.TruncateAt.END
    }

    private fun dp(value: Float): Float = value * density
}
