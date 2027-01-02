package com.pocketpal.assistant.overlay

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.Shader
import android.graphics.RectF
import android.view.View
import android.view.animation.LinearInterpolator
import kotlin.math.PI
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/** The animated circle used by both the bubble and the island: black, with a thin ring. */
class OrbView(context: Context) : View(context) {
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(8, 8, 8) }
    /** A soft light from the upper left: the circle reads as a sphere. */
    private val shine = Paint(Paint.ANTI_ALIAS_FLAG)
    private var shaded = -1f
    private val halo = Paint(Paint.ANTI_ALIAS_FLAG)
    private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        color = Color.WHITE
    }
    private val oval = RectF()
    private val path = Path()
    private var phase = 0f
    private var level = 0f
    private var targetLevel = 0f

    private val clock = ValueAnimator.ofFloat(0f, 1f).apply {
        duration = 1400
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener {
            phase = it.animatedFraction
            level += (targetLevel - level) * 0.25f
            invalidate()
        }
    }

    var state: AssistantState = AssistantState.IDLE
        set(value) {
            if (field == value) return
            field = value
            targetLevel = 0f
            syncClock()
            invalidate()
        }

    fun setLevel(value: Float) {
        targetLevel = value.coerceIn(0f, 1f)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        syncClock()
    }

    override fun onDetachedFromWindow() {
        clock.cancel()
        super.onDetachedFromWindow()
    }

    /** Still states cost no frames: the idle bubble is on screen all day. */
    private fun syncClock() {
        val still = state == AssistantState.IDLE || state == AssistantState.DONE || state == AssistantState.ERROR
        if (still || !isAttachedToWindow) clock.cancel() else if (!clock.isStarted) clock.start()
    }

    override fun onDraw(canvas: Canvas) {
        val cx = width / 2f
        val cy = height / 2f
        val radius = min(cx, cy) * 0.76f
        drawHalo(canvas, cx, cy, radius)
        if (shaded != radius) {
            shaded = radius
            fill.shader = RadialGradient(
                cx - radius * 0.35f, cy - radius * 0.4f, radius * 1.5f,
                intArrayOf(Color.rgb(58, 58, 62), Color.rgb(14, 14, 16), Color.rgb(0, 0, 0)),
                floatArrayOf(0f, 0.55f, 1f), Shader.TileMode.CLAMP,
            )
            shine.shader = RadialGradient(
                cx - radius * 0.32f, cy - radius * 0.45f, radius * 0.55f,
                intArrayOf(Color.argb(70, 255, 255, 255), Color.argb(0, 255, 255, 255)),
                null, Shader.TileMode.CLAMP,
            )
        }
        canvas.drawCircle(cx, cy, radius, fill)
        canvas.drawCircle(cx, cy, radius, shine)
        ring.color = state.color
        ring.strokeWidth = max(1.5f, radius * 0.06f)
        canvas.drawCircle(cx, cy, radius - ring.strokeWidth / 2, ring)
        line.strokeWidth = radius * 0.11f
        when (state) {
            AssistantState.PREPARING, AssistantState.PROCESSING, AssistantState.THINKING ->
                drawSpinner(canvas, cx, cy, radius * 0.5f)
            AssistantState.ACTING -> drawTap(canvas, cx, cy, radius)
            AssistantState.DONE -> drawCheck(canvas, cx, cy, radius)
            AssistantState.ERROR, AssistantState.CONFIRM -> drawMark(canvas, cx, cy, radius)
            else -> drawBars(canvas, cx, cy, radius)
        }
    }

    private fun drawHalo(canvas: Canvas, cx: Float, cy: Float, radius: Float) {
        val room = min(cx, cy) - radius
        val spread = when (state) {
            AssistantState.LISTENING -> 0.25f + 0.75f * level
            AssistantState.IDLE, AssistantState.DONE, AssistantState.ERROR -> 0.35f
            else -> 0.4f + 0.4f * wave(phase)
        }
        val outer = radius + room * spread
        if (outer <= radius) return
        val accent = state.accent
        // A glow that fades outwards, brightest at the edge of the circle.
        halo.shader = RadialGradient(
            cx, cy, outer,
            intArrayOf(Color.argb(90, Color.red(accent), Color.green(accent), Color.blue(accent)),
                Color.argb(90, Color.red(accent), Color.green(accent), Color.blue(accent)),
                Color.argb(0, Color.red(accent), Color.green(accent), Color.blue(accent))),
            floatArrayOf(0f, radius / outer, 1f), Shader.TileMode.CLAMP,
        )
        canvas.drawCircle(cx, cy, outer, halo)
    }

    private fun wave(at: Float): Float = (1f + sin(at * 2 * PI).toFloat()) / 2f

    private fun drawBars(canvas: Canvas, cx: Float, cy: Float, radius: Float) {
        val gap = radius * 0.3f
        for (i in -2..2) {
            val shape = 1f - kotlin.math.abs(i) * 0.28f
            val moving = when (state) {
                AssistantState.LISTENING -> 0.2f + level * (0.6f + 0.4f * wave(phase * 2 + i * 0.2f))
                AssistantState.SPEAKING -> 0.25f + 0.75f * wave(phase * 2 + i * 0.27f)
                else -> 0.62f
            }
            val half = max(line.strokeWidth * 0.1f, radius * 0.5f * shape * moving)
            canvas.drawLine(cx + i * gap, cy - half, cx + i * gap, cy + half, line)
        }
    }

    private fun drawSpinner(canvas: Canvas, cx: Float, cy: Float, radius: Float) {
        oval.set(cx - radius, cy - radius, cx + radius, cy + radius)
        canvas.drawArc(oval, phase * 360f, 100f + 120f * wave(phase), false, line)
    }

    private fun drawTap(canvas: Canvas, cx: Float, cy: Float, radius: Float) {
        line.alpha = ((1f - phase) * 255).toInt()
        canvas.drawCircle(cx, cy, radius * (0.2f + 0.55f * phase), line)
        line.alpha = 255
        canvas.drawCircle(cx, cy, radius * 0.1f, line)
    }

    private fun drawCheck(canvas: Canvas, cx: Float, cy: Float, radius: Float) {
        path.rewind()
        path.moveTo(cx - radius * 0.38f, cy + radius * 0.02f)
        path.lineTo(cx - radius * 0.1f, cy + radius * 0.3f)
        path.lineTo(cx + radius * 0.4f, cy - radius * 0.28f)
        canvas.drawPath(path, line)
    }

    private fun drawMark(canvas: Canvas, cx: Float, cy: Float, radius: Float) {
        canvas.drawLine(cx, cy - radius * 0.42f, cx, cy + radius * 0.08f, line)
        canvas.drawPoint(cx, cy + radius * 0.4f, line)
    }
}
