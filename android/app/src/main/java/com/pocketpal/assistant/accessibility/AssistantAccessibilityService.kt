package com.pocketpal.assistant.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ClipData
import android.content.ClipboardManager
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
import android.view.accessibility.AccessibilityWindowInfo
import com.pocketpal.assistant.accessibility.ScreenText.Risk
import com.pocketpal.assistant.overlay.AssistantOverlayService
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** `status` matches ActionResult in AssistantBridge.ts. */
data class ActionResult(val status: String, val label: String? = null) {
    companion object {
        fun of(ok: Boolean, label: String? = null) = ActionResult(if (ok) "ok" else "failed", label)
    }
}

/**
 * Reads and operates the screen, on the phone only. Every method blocks and is
 * called from the bridge's own thread, never from the main one.
 */
class AssistantAccessibilityService : AccessibilityService() {
    private enum class Kind(val shown: String) { BUTTON("botão"), FIELD("campo"), SECRET("campo secreto"), TEXT("texto") }

    private class Item(val node: AccessibilityNodeInfo, val kind: Kind, val label: String, val extra: String = "")

    @Volatile private var lastChangeAt = 0L
    /** What the last reading numbered; a number always refers to it. */
    private var listed: List<Item> = emptyList()

    override fun onServiceConnected() {
        super.onServiceConnected()
        current = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // The bubble and the island animate; that is not the screen changing.
        if (event != null && event.packageName != packageName) lastChangeAt = SystemClock.uptimeMillis()
    }

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        if (current === this) current = null
        super.onDestroy()
    }

    // --- Reading ---

    fun readScreen(): String {
        val root = targetRoot()
        if (root == null) {
            listed = emptyList()
            return "O Android não mostra o conteúdo desta tela."
        }
        val all = itemsOf(root)
        val controls = all.count { it.kind != Kind.TEXT }
        var texts = (MAX_ITEMS - controls).coerceAtLeast(MIN_TEXTS)
        val shown = all.filter { it.kind != Kind.TEXT || texts-- > 0 }.take(MAX_ITEMS)
        listed = shown

        val out = StringBuilder("App: ").append(appLabel(root.packageName?.toString().orEmpty()))
        shown.forEachIndexed { index, item ->
            out.append('\n').append(index + 1).append(" [").append(item.kind.shown).append("] ")
                .append(item.label).append(item.extra)
        }
        if (shown.isEmpty()) out.append("\nNenhum item legível.")
        if (shown.size < all.size || findScrollable(root, true) != null) out.append("\nHá mais ao rolar.")
        return out.toString()
    }

    /**
     * The sentences of a page over several screens, without menus and buttons,
     * so that reading an article or the headlines takes one step.
     */
    fun readPage(): String {
        val lines = LinkedHashSet<String>()
        var app = ""
        var size = 0
        val start = SystemClock.uptimeMillis()
        var screens = 0
        while (screens < PAGE_SCREENS && size < PAGE_CHARS) {
            val root = targetRoot() ?: break
            app = appLabel(root.packageName?.toString().orEmpty())
            val before = lines.size
            for (item in itemsOf(root, PAGE_LINE)) {
                val sentence = item.kind == Kind.TEXT || item.kind == Kind.BUTTON
                if (sentence && item.label.length >= MIN_SENTENCE && lines.add(item.label)) size += item.label.length
            }
            if (lines.isEmpty() && SystemClock.uptimeMillis() - start < PAGE_LOAD_MS) {
                // Still loading: there is nothing to scroll past yet.
                Thread.sleep(300)
                continue
            }
            screens++
            if (lines.size == before && screens > 1) break
            if (screens < PAGE_SCREENS && (scroll(true).status != "ok" || !waitForScreen(null, 900) && lines.isEmpty())) break
        }
        if (lines.isEmpty()) return ""
        return "App: $app\n" + lines.joinToString("\n").take(PAGE_CHARS)
    }

    private fun appLabel(pkg: String): String = try {
        val info = packageManager.getApplicationInfo(pkg, 0)
        packageManager.getApplicationLabel(info).toString()
    } catch (_: Exception) {
        pkg.ifEmpty { "desconhecido" }
    }

    /**
     * The window the person is using. The bubble and the island never take the
     * focus, but a touch on them makes them the "active" window, so
     * rootInActiveWindow alone can return the wrong one.
     */
    private fun targetRoot(): AccessibilityNodeInfo? {
        val all = windows
        val usable = all.filter { it.type != AccessibilityWindowInfo.TYPE_INPUT_METHOD }
        usable.firstOrNull { it.isFocused }?.root?.let { return it }
        usable.filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
            .sortedByDescending { it.layer }
            .forEach { window -> window.root?.let { return it } }
        return rootInActiveWindow
    }

    private fun itemsOf(root: AccessibilityNodeInfo, limit: Int = MAX_LABEL): List<Item> {
        val items = ArrayList<Item>()
        var visited = 0
        fun walk(node: AccessibilityNodeInfo, covered: Boolean) {
            if (visited++ > MAX_NODES || !node.isVisibleToUser) return
            var inside = covered
            if (node.isPassword || node.isEditable) {
                items.add(fieldItem(node))
                return
            }
            if (node.isClickable || node.isCheckable) {
                val merged = mergedText(node)
                val label = merged.ifEmpty { idLabel(node) }
                if (label.isNotEmpty()) items.add(Item(node, Kind.BUTTON, clean(label, limit), stateOf(node)))
                // The texts of a whole clickable page are worth listing apart.
                inside = merged.length <= limit
            } else if (!covered) {
                val text = ownText(node)
                if (text.isNotEmpty()) items.add(Item(node, Kind.TEXT, clean(text, limit)))
            }
            for (i in 0 until node.childCount) node.getChild(i)?.let { walk(it, inside) }
        }
        walk(root, false)
        return items
    }

    private fun fieldItem(node: AccessibilityNodeInfo): Item {
        val name = fieldName(node)
        if (isSecretField(node)) return Item(node, Kind.SECRET, clean(name.ifEmpty { "senha" }))
        val value = node.text?.toString().orEmpty()
        val hint = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && node.isShowingHintText
        val filled = if (value.isNotBlank() && !hint && value != name) " = \"${clean(value)}\"" else ""
        return Item(node, Kind.FIELD, clean(name.ifEmpty { "sem nome" }), filled)
    }

    private fun fieldName(node: AccessibilityNodeInfo): String {
        val hint = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) node.hintText?.toString() else null
        return listOf(hint, node.contentDescription?.toString()).firstOrNull { !it.isNullOrBlank() }
            ?: idLabel(node)
    }

    private fun isSecretField(node: AccessibilityNodeInfo): Boolean =
        node.isPassword || ScreenText.isSecret("${fieldName(node)} ${idLabel(node)}")

    private fun stateOf(node: AccessibilityNodeInfo): String = buildString {
        @Suppress("DEPRECATION")
        if (node.isCheckable) append(if (node.isChecked) " (ligado)" else " (desligado)")
        if (node.isSelected) append(" (selecionado)")
        if (!node.isEnabled) append(" (inativo)")
    }

    private fun ownText(node: AccessibilityNodeInfo): String {
        val text = node.text?.toString()?.trim().orEmpty()
        return text.ifEmpty { node.contentDescription?.toString()?.trim().orEmpty() }
    }

    /** A button's words are often in children that cannot be tapped. */
    private fun mergedText(node: AccessibilityNodeInfo): String {
        val own = ownText(node)
        if (own.isNotEmpty()) return own
        val parts = LinkedHashSet<String>()
        var budget = 40
        fun collect(at: AccessibilityNodeInfo) {
            for (i in 0 until at.childCount) {
                if (budget-- <= 0) return
                val child = at.getChild(i) ?: continue
                if (!child.isVisibleToUser || child.isEditable || child.isPassword || child.isClickable) continue
                val text = ownText(child)
                if (text.isNotEmpty()) parts.add(text) else collect(child)
            }
        }
        collect(node)
        return parts.joinToString(", ")
    }

    /** "com.app:id/search_button" → "search button": icons often have no text. */
    private fun idLabel(node: AccessibilityNodeInfo): String =
        node.viewIdResourceName?.substringAfterLast('/')?.replace('_', ' ')?.trim().orEmpty()

    private fun clean(text: String, limit: Int = MAX_LABEL): String {
        val line = ScreenText.redact(text.replace(Regex("\\s+"), " ").trim())
        return if (line.length > limit) line.take(limit) + "…" else line
    }

    // --- Finding ---

    private fun numbered(target: String): Item? =
        target.trim().toIntOrNull()?.let { listed.getOrNull(it - 1) }

    private fun stillThere(item: Item, root: AccessibilityNodeInfo): Boolean {
        val node = item.node
        if (node.windowId != root.windowId || !node.refresh() || !node.isVisibleToUser) return false
        val label = when (item.kind) {
            Kind.FIELD, Kind.SECRET -> fieldItem(node).label
            Kind.BUTTON -> clean(mergedText(node).ifEmpty { idLabel(node) })
            Kind.TEXT -> clean(ownText(node))
        }
        return label == item.label
    }

    private fun find(target: String, root: AccessibilityNodeInfo, only: (Item) -> Boolean = { true }): Item? {
        val listedItem = numbered(target)
        // Checking the one item spares walking the whole screen again.
        if (listedItem != null && only(listedItem) && stillThere(listedItem, root)) return listedItem
        val items = itemsOf(root).filter(only)
        if (listedItem != null) {
            // Lists reuse their rows: the same node may now be another item.
            items.firstOrNull { it.node == listedItem.node && it.label == listedItem.label }?.let { return it }
            return items.firstOrNull { it.label == listedItem.label && it.kind == listedItem.kind }
        }
        return items
            .map { it to ScreenText.score(target, it.label) + if (it.kind == Kind.TEXT) 0.0 else 0.03 }
            .maxByOrNull { it.second }
            ?.takeIf { it.second >= MIN_SCORE }
            ?.first
    }

    // --- Acting ---

    fun tap(target: String, confirmed: Boolean): ActionResult {
        val root = targetRoot() ?: return ActionResult("not_found")
        val item = find(target, root) ?: return ActionResult("not_found")
        val button = clickableFrom(item.node)
        val risks = listOf(item.label, idLabel(item.node), button?.let(::mergedText).orEmpty()).map(ScreenText::riskOf)
        if (Risk.BLOCKED in risks) return ActionResult("blocked", item.label)
        if (Risk.CONFIRM in risks && !confirmed) return ActionResult("sensitive", item.label)
        return ActionResult.of(click(item.node, button), item.label)
    }

    private fun clickableFrom(start: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        var node: AccessibilityNodeInfo? = start
        repeat(8) {
            val at = node ?: return null
            if (at.isClickable && at.isEnabled) return at
            node = at.parent
        }
        return null
    }

    /** Some apps draw buttons that Android does not list as clickable. */
    private fun click(node: AccessibilityNodeInfo, button: AccessibilityNodeInfo?): Boolean {
        if (button?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true) return true
        val bounds = Rect().also(node::getBoundsInScreen)
        return !bounds.isEmpty && gesture(bounds.centerX(), bounds.centerY(), bounds.centerX(), bounds.centerY(), 60)
    }

    private fun gesture(fromX: Int, fromY: Int, toX: Int, toY: Int, durationMs: Long): Boolean =
        AssistantOverlayService.clearAt(fromX, fromY) {
            val path = Path().apply {
                moveTo(fromX.toFloat(), fromY.toFloat())
                if (fromX != toX || fromY != toY) lineTo(toX.toFloat(), toY.toFloat())
            }
            val description = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(path, 0, durationMs)).build()
            val done = CountDownLatch(1)
            var completed = false
            val accepted = dispatchGesture(description, object : GestureResultCallback() {
                override fun onCompleted(gestureDescription: GestureDescription?) {
                    completed = true
                    done.countDown()
                }

                override fun onCancelled(gestureDescription: GestureDescription?) = done.countDown()
            }, null)
            accepted && done.await(durationMs + 1500, TimeUnit.MILLISECONDS) && completed
        }

    fun typeText(target: String?, value: String): ActionResult {
        val field = fieldFor(target) ?: return ActionResult("not_found")
        if (isSecretField(field)) return ActionResult("blocked", fieldName(field))
        val label = clean(fieldName(field))
        if (!field.isFocused) {
            field.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
            field.performAction(AccessibilityNodeInfo.ACTION_CLICK)
        }
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value)
        }
        if (field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) return ActionResult("ok", label)
        val clipboard = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("Jarvis", value))
        return ActionResult.of(field.performAction(AccessibilityNodeInfo.ACTION_PASTE), label)
    }

    private fun fieldFor(target: String?): AccessibilityNodeInfo? {
        val root = targetRoot() ?: return null
        val isField = { item: Item -> item.kind == Kind.FIELD || item.kind == Kind.SECRET }
        if (!target.isNullOrBlank()) {
            find(target, root, isField)?.let { return it.node }
            // What looks like a field is often a button that opens the real one.
            val opener = find(target, root) { it.kind == Kind.BUTTON }
            if (opener != null && ScreenText.riskOf(opener.label) == Risk.FREE) return openField(opener)
        }
        currentField(root)?.let { return it }
        return itemsOf(root).firstOrNull { it.kind == Kind.BUTTON && ScreenText.isSearch(it.label) }?.let(::openField)
    }

    private fun currentField(root: AccessibilityNodeInfo): AccessibilityNodeInfo? =
        root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.takeIf { it.isEditable || it.isPassword }
            ?: itemsOf(root).firstOrNull { it.kind == Kind.FIELD || it.kind == Kind.SECRET }?.node

    private fun openField(opener: Item): AccessibilityNodeInfo? {
        if (!click(opener.node, clickableFrom(opener.node))) return null
        waitForScreen(null, 2000)
        return targetRoot()?.let(::currentField)
    }

    fun pressEnter(confirmed: Boolean): ActionResult {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return ActionResult("failed")
        val field = targetRoot()?.let(::currentField) ?: return ActionResult("not_found")
        if (isSecretField(field)) return ActionResult("blocked")
        // In a chat Enter sends; in a search or address box it only looks up.
        val harmless = ScreenText.isNavigation("${fieldName(field)} ${idLabel(field)}")
        if (!harmless && !confirmed) return ActionResult("sensitive")
        return ActionResult.of(field.performAction(AccessibilityAction.ACTION_IME_ENTER.id))
    }

    fun scroll(forward: Boolean): ActionResult {
        val root = targetRoot() ?: return ActionResult("failed")
        val node = findScrollable(root, forward)
        if (node != null) {
            val action =
                if (forward) AccessibilityNodeInfo.ACTION_SCROLL_FORWARD else AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
            if (node.performAction(action)) return ActionResult("ok")
        }
        val bounds = Rect().also((node ?: root)::getBoundsInScreen)
        if (bounds.isEmpty) return ActionResult("failed")
        val low = bounds.top + bounds.height() * 3 / 4
        val high = bounds.top + bounds.height() / 4
        val x = bounds.centerX()
        return ActionResult.of(if (forward) gesture(x, low, x, high, 300) else gesture(x, high, x, low, 300))
    }

    /** The largest vertical list that can still move in that direction. */
    private fun findScrollable(root: AccessibilityNodeInfo, forward: Boolean): AccessibilityNodeInfo? {
        val action = if (forward) AccessibilityAction.ACTION_SCROLL_FORWARD else AccessibilityAction.ACTION_SCROLL_BACKWARD
        var best: AccessibilityNodeInfo? = null
        var bestArea = 0L
        var visited = 0
        fun walk(node: AccessibilityNodeInfo) {
            if (visited++ > MAX_NODES || !node.isVisibleToUser) return
            if (node.isScrollable && !isHorizontal(node) && action in node.actionList) {
                val bounds = Rect().also(node::getBoundsInScreen)
                val area = bounds.width().toLong() * bounds.height()
                if (area > bestArea) {
                    best = node
                    bestArea = area
                }
            }
            for (i in 0 until node.childCount) node.getChild(i)?.let(::walk)
        }
        walk(root)
        return best
    }

    private fun isHorizontal(node: AccessibilityNodeInfo): Boolean {
        val name = node.className?.toString().orEmpty()
        val grid = node.collectionInfo
        return name.contains("ViewPager") || name.contains("Horizontal") ||
            (grid != null && grid.rowCount == 1 && grid.columnCount > 1)
    }

    fun globalAction(name: String): ActionResult {
        val pie = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
        val action = when (name) {
            "back" -> GLOBAL_ACTION_BACK
            "home" -> GLOBAL_ACTION_HOME
            "recents" -> GLOBAL_ACTION_RECENTS
            "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
            "lock" -> if (pie) GLOBAL_ACTION_LOCK_SCREEN else return ActionResult("failed")
            "screenshot" -> if (pie) GLOBAL_ACTION_TAKE_SCREENSHOT else return ActionResult("failed")
            else -> return ActionResult("failed")
        }
        return ActionResult.of(performGlobalAction(action))
    }

    /** True when the screen (of that app, if given) has stopped changing. */
    fun waitForScreen(pkg: String?, timeoutMs: Long): Boolean {
        val start = SystemClock.uptimeMillis()
        // The first change takes a moment to begin.
        Thread.sleep(120)
        while (SystemClock.uptimeMillis() - start < timeoutMs) {
            val quiet = SystemClock.uptimeMillis() - lastChangeAt >= QUIET_MS
            if (quiet && (pkg == null || targetRoot()?.packageName == pkg)) return true
            Thread.sleep(30)
        }
        return false
    }

    companion object {
        private const val MAX_ITEMS = 45
        private const val MIN_TEXTS = 12
        private const val MAX_LABEL = 90
        private const val MAX_NODES = 1500
        private const val PAGE_SCREENS = 4
        private const val PAGE_CHARS = 3600
        private const val PAGE_LINE = 260
        private const val PAGE_LOAD_MS = 6000L
        /** Shorter lines on a page are menus, dates and ads. */
        private const val MIN_SENTENCE = 28
        private const val MIN_SCORE = 0.7
        private const val QUIET_MS = 200L

        @Volatile
        var current: AssistantAccessibilityService? = null
            private set
    }
}
