package com.pocketpal.assistant.accessibility

import java.text.Normalizer
import kotlin.math.max

/** Text rules without Android classes. */
object ScreenText {
    enum class Risk { FREE, CONFIRM, BLOCKED }

    // The three rules below mirror src/assistant/core/sensitive.ts. This copy
    // decides, because it sees the label of the button really being tapped.
    private val BLOCKED = Regex(
        "^(pagar?|pague|comprar?|compre|transferir|transfira|finalizar compra|fazer pix|pix|buy|purchase|" +
            "pay|transfer|checkout|place order|subscribe|assinar)\\b"
    )
    private val CONFIRM = Regex(
        "^(enviar?|envie|mandar?|publicar?|publique|postar?|compartilhar agora|apagar?|excluir|deletar|" +
            "remover|desinstalar|confirmar?|ligar para|formatar|redefinir|restaurar|sair da conta|" +
            "cancelar (conta|assinatura|pedido|plano)|send|submit|publish|post|delete|remove|uninstall|" +
            "confirm|erase|reset)\\b"
    )
    private const val MAX_BUTTON_WORDS = 6

    private val SECRET = Regex(
        "\\b(password|passcode|senha|verification code|codigo de verificacao|security code|" +
            "codigo de seguranca|card number|numero do cartao|account number|numero da conta|bank account|" +
            "chave pix|pix key|recovery code|codigo de recuperacao|secret key|api key|access token|" +
            "api token|token de acesso|cvv|cvc|pin|otp|one time code)\\b"
    )
    private val SEARCH = Regex("\\b(pesquisa|pesquisar|pesquise|busca|buscar|busque|procurar|lupa|search|find)\\b")
    private val ADDRESS = Regex("\\b(url|address|endereco|omnibox|location bar)\\b")
    private val DIACRITICS = Regex("\\p{Mn}+")
    private val SEPARATORS = Regex("[^\\p{L}\\p{N}]+")
    private val DIGITS = Regex("\\d")

    fun normalize(text: String): String =
        Normalizer.normalize(text, Normalizer.Form.NFD)
            .replace(DIACRITICS, "").lowercase().replace(SEPARATORS, " ").trim()

    fun riskOf(label: String): Risk {
        val plain = normalize(label)
        return when {
            plain.isEmpty() || plain.split(' ').size > MAX_BUTTON_WORDS -> Risk.FREE
            BLOCKED.containsMatchIn(plain) -> Risk.BLOCKED
            CONFIRM.containsMatchIn(plain) -> Risk.CONFIRM
            else -> Risk.FREE
        }
    }

    fun isSecret(label: String): Boolean = SECRET.containsMatchIn(normalize(label))
    fun isSearch(label: String): Boolean = SEARCH.containsMatchIn(normalize(label))
    fun isNavigation(label: String): Boolean = isSearch(label) || ADDRESS.containsMatchIn(normalize(label))

    /** "Seu código de verificação é 123456" keeps the words and loses the code. */
    fun redact(text: String): String = if (isSecret(text)) text.replace(DIGITS, "•") else text

    /** 0..1: how well a label on screen answers to what was asked for. */
    fun score(wanted: String, label: String): Double {
        val a = normalize(wanted)
        val b = normalize(label)
        if (a.isEmpty() || b.isEmpty()) return 0.0
        if (a == b) return 1.0
        // A short label among long ones is the likelier button.
        val share = a.length.toDouble() / max(a.length, b.length)
        if (b.startsWith("$a ")) return 0.9 + 0.08 * share
        if (" $b ".contains(" $a ")) return 0.82 + 0.08 * share
        if (b.length >= 4 && " $a ".contains(" $b ")) return 0.7 + 0.1 * (b.length.toDouble() / a.length)
        val words = b.split(' ')
        val size = a.split(' ').size
        val closest = if (words.size <= size) similarity(a, b) else
            words.windowed(size).maxOf { similarity(a, it.joinToString(" ")) } * 0.95
        return closest * 0.9
    }

    private fun similarity(a: String, b: String): Double {
        var previous = IntArray(b.length + 1) { it }
        for (i in 1..a.length) {
            val row = IntArray(b.length + 1)
            row[0] = i
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                row[j] = minOf(row[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost)
            }
            previous = row
        }
        return 1.0 - previous[b.length].toDouble() / max(a.length, b.length)
    }
}
