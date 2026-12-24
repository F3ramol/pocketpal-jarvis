package com.pocketpal.assistant.accessibility

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityEvent

/** On-device UI access. Password and payment-secret fields are never exposed. */
class AssistantAccessibilityService : AccessibilityService() {
    companion object {
        @Volatile var current: AssistantAccessibilityService? = null
            private set
        fun isConnected(): Boolean = current != null
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        current = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit
    override fun onInterrupt() = Unit

    override fun onDestroy() {
        if (current === this) current = null
        super.onDestroy()
    }

    fun readActiveWindow(maxNodes: Int = 140): String {
        val root = rootInActiveWindow ?: return "Nenhuma janela acessível no momento."
        val rows = ArrayList<String>()
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        var visited = 0

        while (queue.isNotEmpty() && visited < maxNodes) {
            val node = queue.removeFirst()
            visited++
            val visible = node.isVisibleToUser
            val sensitive = isSensitiveEntry(node)
            if (visible && !sensitive) {
                val text = node.text?.toString()?.trim().orEmpty()
                val desc = node.contentDescription?.toString()?.trim().orEmpty()
                val hint = node.hintText?.toString()?.trim().orEmpty()
                val id = node.viewIdResourceName.orEmpty()
                if (text.isNotEmpty() || desc.isNotEmpty() || hint.isNotEmpty() ||
                    node.isClickable || node.isEditable || node.isScrollable) {
                    val bounds = Rect().also(node::getBoundsInScreen)
                    rows.add(
                        "text=${text.take(120)} | desc=${desc.take(100)} | hint=${hint.take(100)} | " +
                            "id=${id.take(120)} | clickable=${node.isClickable} | editable=${node.isEditable} | " +
                            "scrollable=${node.isScrollable} | focused=${node.isFocused} | " +
                            "class=${node.className} | bounds=${bounds.flattenToString()}"
                    )
                }
            }
            // Do not descend into a sensitive field/container.
            if (!sensitive) {
                for (i in 0 until node.childCount) node.getChild(i)?.let(queue::add)
            }
        }
        return "package=${root.packageName}\nvisited=$visited\n" + rows.joinToString("\n")
    }

    fun tapText(query: String): Boolean {
        if (query.isBlank() || isSensitiveActionLabel(query)) return false
        val node = findNode(query) ?: return false
        if (isSensitiveEntry(node) || isSensitiveActionNode(node)) return false
        val target = clickableAncestor(node) ?: return false
        if (isSensitiveActionNode(target)) return false
        return target.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    }

    fun setText(query: String, value: String): Boolean {
        if (query.isBlank()) return false
        val node = findNode(query) ?: return false
        val target = if (node.isEditable && !isSensitiveEntry(node)) node else editableAncestor(node) ?: return false
        if (isSensitiveEntry(target)) return false
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value)
        }
        return target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    /** Only sends IME_ENTER to an explicitly identified address/search field. */
    fun pressNavigationEnter(query: String): Boolean {
        if (query.isBlank() || !isSafeNavigationField(query)) return false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return false
        val node = findNode(query) ?: return false
        val target = if (node.isEditable) node else editableAncestor(node) ?: return false
        if (isSensitiveEntry(target) || !isSafeNavigationField(nodeLabel(target))) return false
        return target.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
    }

    fun scroll(direction: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val action = if (direction.equals("backward", true)) AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
                     else AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
        return findScrollable(root)?.performAction(action) ?: false
    }

    fun globalBack(): Boolean = performGlobalAction(GLOBAL_ACTION_BACK)

    fun launchPackage(packageOrLabel: String): Boolean {
        val launchIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val match = packageManager.queryIntentActivities(launchIntent, 0).firstOrNull {
            it.activityInfo.packageName.equals(packageOrLabel, true) ||
                it.loadLabel(packageManager).toString().equals(packageOrLabel, true)
        } ?: return false
        val intent = packageManager.getLaunchIntentForPackage(match.activityInfo.packageName) ?: return false
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        startActivity(intent)
        return true
    }

    fun listLaunchableApps(limit: Int = 120): List<Pair<String, String>> {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        return packageManager.queryIntentActivities(intent, 0)
            .asSequence()
            .map { it.activityInfo.packageName to it.loadLabel(packageManager).toString() }
            .distinctBy { it.first }
            .sortedBy { it.second.lowercase() }
            .take(limit)
            .toList()
    }

    private fun nodeLabel(node: AccessibilityNodeInfo): String =
        listOfNotNull(
            node.text?.toString(), node.contentDescription?.toString(),
            node.hintText?.toString(), node.viewIdResourceName
        ).joinToString(" ")

    private fun isSensitiveEntry(node: AccessibilityNodeInfo): Boolean {
        if (node.isPassword) return true
        val hints = nodeLabel(node).lowercase()
        val secretWords = listOf(
            "password", "passcode", "senha", "verification code", "código de verificação",
            "security code", "card number", "número do cartão", "account number", "número da conta",
            "bank account", "chave pix", "pix key", "recovery code", "código de recuperação",
            "secret key", "api key", "access token", "api token", "token de acesso", "cvv", "cvc"
        )
        return secretWords.any { hints.contains(it) } ||
            Regex("\\b(pin|otp|one.time.code)\\b", RegexOption.IGNORE_CASE).containsMatchIn(hints)
    }

    private fun isSensitiveActionLabel(label: String): Boolean {
        val blocked = Regex(
            "\\b(send|submit|delete|remove|buy|purchase|pay|transfer|publish|post|confirm|cancel|" +
                "enviar|mandar|publicar|apagar|excluir|remover|comprar|pagar|transferir|confirmar|" +
                "cancelar|assinar)\\b|cancelar conta",
            RegexOption.IGNORE_CASE
        )
        return blocked.containsMatchIn(label)
    }

    private fun isSensitiveActionNode(node: AccessibilityNodeInfo): Boolean =
        isSensitiveActionLabel(nodeLabel(node))

    private fun isSafeNavigationField(label: String): Boolean {
        val safe = Regex(
            "address|url|search|pesquisar|endereço|barra de pesquisa|enter address|search or enter",
            RegexOption.IGNORE_CASE
        )
        return safe.containsMatchIn(label)
    }

    private fun findNode(query: String): AccessibilityNodeInfo? {
        val root = rootInActiveWindow ?: return null
        val wanted = query.trim().lowercase()
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        var visited = 0
        while (queue.isNotEmpty() && visited < 500) {
            val node = queue.removeFirst()
            visited++
            if (!isSensitiveEntry(node) && node.isVisibleToUser) {
                val candidates = listOfNotNull(
                    node.text?.toString(), node.contentDescription?.toString(),
                    node.hintText?.toString(), node.viewIdResourceName
                ).map { it.trim().lowercase() }
                if (candidates.any { it == wanted || it.contains(wanted) || wanted.contains(it) && it.length >= 4 }) {
                    return node
                }
            }
            if (!isSensitiveEntry(node)) {
                for (i in 0 until node.childCount) node.getChild(i)?.let(queue::add)
            }
        }
        return null
    }

    private fun clickableAncestor(start: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        var node: AccessibilityNodeInfo? = start
        repeat(8) {
            if (node == null) return null
            if (node!!.isClickable) return node
            node = node!!.parent
        }
        return null
    }

    private fun editableAncestor(start: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        var node: AccessibilityNodeInfo? = start
        repeat(8) {
            if (node == null) return null
            if (node!!.isEditable && !isSensitiveEntry(node!!)) return node
            node = node!!.parent
        }
        return null
    }

    private fun findScrollable(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (node.isScrollable && node.isVisibleToUser) return node
            for (i in 0 until node.childCount) node.getChild(i)?.let(queue::add)
        }
        return null
    }
}
