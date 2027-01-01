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
    private val title = label(14f, Color.WHITE, 2).apply {
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        letterSpacing = 0.01f
    }
    private val detail = label(12.5f, Color.rgb(150, 150, 150), 3)
    private val buttons = LinearLayout(context)
    private val shell = GradientDrawable().apply {
        cornerRadius = dp(26f)
        setColor(Color.argb(248, 0, 0, 0))
        setStroke(dp(1f).toInt(), Color.argb(46, 255, 255, 255))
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
        val close = label(15f, Color.rgb(140, 140, 140), 1).apply {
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
            addView(choice("Não", filled = false) { onButton("no") })
            addView(choice("Sim", filled = true) { onButton("yes") })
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
        // A question waiting for an answer gets a brighter edge, still no colour.
        val edge = if (state == AssistantState.CONFIRM || state == AssistantState.ERROR) 110 else 46
        shell.setStroke(dp(1f).toInt(), Color.argb(edge, 255, 255, 255))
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

    /** White pill for yes, thin outline for no. */
    private fun choice(text: String, filled: Boolean, action: () -> Unit): View =
        label(14f, if (filled) Color.BLACK else Color.WHITE, 1).apply {
            this.text = text
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                cornerRadius = dp(20f)
                if (filled) {
                    setColor(Color.WHITE)
                } else {
                    setColor(Color.TRANSPARENT)
                    setStroke(dp(1f).toInt(), Color.argb(90, 255, 255, 255))
                }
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
