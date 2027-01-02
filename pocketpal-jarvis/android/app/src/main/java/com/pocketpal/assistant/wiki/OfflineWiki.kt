package com.pocketpal.assistant.wiki

import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Log
import org.kiwix.libkiwix.JNIKiwix
import org.kiwix.libzim.Archive
import org.kiwix.libzim.Query
import org.kiwix.libzim.Searcher
import org.kiwix.libzim.SuggestionSearcher

/**
 * A Wikipedia the person downloaded as one .zim file (Kiwix), read on the
 * phone: no internet, nothing leaves it. The file stays where the person put
 * it; only the right to read it is kept.
 */
object OfflineWiki {
    private const val TAG = "JarvisWiki"
    private const val PREFS = "jarvis_wiki"
    private const val KEY_URI = "uri"
    /** Longer articles are cut; the best parts are chosen in JavaScript. */
    private const val MAX_ARTICLE_CHARS = 60_000

    class Hit(val title: String, val path: String, val snippet: String)

    class Status(
        val ready: Boolean,
        val name: String,
        val articles: Int,
        val fullText: Boolean,
        val problem: String?,
    )

    private var libraries: JNIKiwix? = null
    private var file: ParcelFileDescriptor? = null
    private var archive: Archive? = null
    private var searcher: Searcher? = null
    private var titles: SuggestionSearcher? = null
    private var openedUri: String? = null
    private var problem: String? = null

    fun chosen(context: Context): String? =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_URI, null)

    /** Keeps the right to read the file after a restart, and opens it. */
    @Synchronized
    fun choose(context: Context, uri: Uri): Status {
        context.contentResolver.takePersistableUriPermission(uri, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_URI, uri.toString()).apply()
        close()
        open(context)
        return status(context)
    }

    @Synchronized
    fun forget(context: Context) {
        val old = chosen(context)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_URI).apply()
        if (old != null) {
            try {
                context.contentResolver.releasePersistableUriPermission(
                    Uri.parse(old), android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION
                )
            } catch (_: Exception) {
                // Already gone.
            }
        }
        close()
        problem = null
    }

    @Synchronized
    fun status(context: Context): Status {
        val uri = chosen(context) ?: return Status(false, "", 0, false, null)
        val zim = open(context)
        val name = Uri.parse(uri).lastPathSegment?.substringAfterLast('/') ?: "arquivo .zim"
        return if (zim == null) Status(false, name, 0, false, problem)
        else Status(true, name, zim.articleCount, zim.hasFulltextIndex(), null)
    }

    /** The articles whose text has these words, the best first. */
    @Synchronized
    fun search(context: Context, words: String, max: Int): List<Hit> {
        val zim = open(context) ?: throw IllegalStateException(problem ?: "Escolha a Wikipédia nas configurações do Jarvis.")
        val found = mutableListOf<Hit>()
        if (zim.hasFulltextIndex()) {
            val engine = searcher ?: Searcher(zim).also { searcher = it }
            val query = Query(words)
            val results = engine.search(query).getResults(0, max)
            while (results.hasNext()) {
                results.next()
                found += Hit(results.title, results.path, plain(results.snippet ?: ""))
            }
            results.dispose()
            query.dispose()
        }
        return found
    }

    /** Articles whose title starts with or looks like these words. */
    @Synchronized
    fun suggest(context: Context, words: String, max: Int): List<Hit> {
        val zim = open(context) ?: throw IllegalStateException(problem ?: "Escolha a Wikipédia nas configurações do Jarvis.")
        val engine = titles ?: SuggestionSearcher(zim).also { titles = it }
        val found = mutableListOf<Hit>()
        val results = engine.suggest(words).getResults(0, max)
        while (results.hasNext()) {
            val item = results.next()
            found += Hit(item.title, item.path, if (item.hasSnippet()) plain(item.snippet) else "")
        }
        results.dispose()
        return found
    }

    /**
     * The text of one article, by its path or its exact title, following
     * redirects. Null when there is none.
     */
    @Synchronized
    fun read(context: Context, pathOrTitle: String): Pair<String, String>? {
        val zim = open(context) ?: throw IllegalStateException(problem ?: "Escolha a Wikipédia nas configurações do Jarvis.")
        val entry = when {
            zim.hasEntryByPath(pathOrTitle) -> zim.getEntryByPath(pathOrTitle)
            zim.hasEntryByPath("A/$pathOrTitle") -> zim.getEntryByPath("A/$pathOrTitle")
            zim.hasEntryByTitle(pathOrTitle) -> zim.getEntryByTitle(pathOrTitle)
            else -> return null
        }
        val item = entry.getItem(true)
        if (!item.mimetype.startsWith("text/html")) return null
        val html = String(item.data.data, Charsets.UTF_8)
        return item.title to plain(html).take(MAX_ARTICLE_CHARS)
    }

    private fun open(context: Context): Archive? {
        archive?.let { if (openedUri == chosen(context)) return it }
        close()
        val uri = chosen(context) ?: return null
        return try {
            libraries ?: JNIKiwix(context.applicationContext).also { libraries = it }
            val descriptor = context.contentResolver.openFileDescriptor(Uri.parse(uri), "r")
                ?: throw IllegalStateException("O Android não abriu o arquivo.")
            file = descriptor
            Archive(descriptor.fileDescriptor).also {
                archive = it
                openedUri = uri
                problem = null
            }
        } catch (e: Throwable) {
            Log.w(TAG, "Wikipédia não abriu", e)
            problem = when (e) {
                is SecurityException -> "O Android não deixa mais ler o arquivo. Escolha de novo nas configurações."
                is UnsatisfiedLinkError -> "O leitor de Wikipédia não carregou neste celular."
                else -> "O arquivo não abriu: ${e.message ?: e.javaClass.simpleName}. Confira se é um .zim inteiro."
            }
            close()
            null
        }
    }

    private fun close() {
        try {
            titles?.dispose()
            searcher?.dispose()
            archive?.dispose()
        } catch (e: Throwable) {
            Log.w(TAG, "Wikipédia não fechou direito", e)
        }
        titles = null
        searcher = null
        archive = null
        openedUri = null
        try {
            file?.close()
        } catch (_: Exception) {
            // Already closed.
        }
        file = null
    }

    private val DROPPED = Regex(
        "<(script|style|sup|figure|figcaption|math|nav|footer)\\b[\\s\\S]*?</\\1>|<!--[\\s\\S]*?-->",
        RegexOption.IGNORE_CASE,
    )
    private val BLOCK = Regex("</?(p|div|h[1-6]|li|ul|ol|br|tr|table|caption|section|dd|dt|blockquote)\\b[^>]*>", RegexOption.IGNORE_CASE)
    /** Infobox cells: "Nascimento: 1879" reads better than a run of words. */
    private val CELL = Regex("</t[hd]>\\s*<t[hd]\\b[^>]*>", RegexOption.IGNORE_CASE)
    private val SPACES = Regex("[ \\t\\u00A0]+")
    private val HEADING = Regex("<h[1-6]\\b[^>]*>", RegexOption.IGNORE_CASE)
    private val TAG_ANY = Regex("<[^>]+>")
    private val CITATION = Regex("\\[(\\d+|nota \\d+|carece de fontes\\?|editar[^\\]]*)]", RegexOption.IGNORE_CASE)

    /** Readable text, one paragraph per line; headings start with "## ". */
    fun plain(html: String): String =
        html.replace(DROPPED, " ")
            .replace(HEADING, "\n## ")
            .replace(CELL, ": ")
            .replace(BLOCK, "\n")
            .replace(TAG_ANY, "")
            .let(::entities)
            .replace(CITATION, "")
            .lines()
            .map { it.replace(SPACES, " ").trim() }
            .filter { it.isNotEmpty() && it != "##" }
            .joinToString("\n")

    /** The named ones Portuguese pages use; the rest go by number. */
    private val NAMED = mapOf(
        "nbsp" to " ", "amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'",
        "ndash" to "–", "mdash" to "—", "hellip" to "…", "laquo" to "«", "raquo" to "»",
        "ordm" to "º", "ordf" to "ª", "deg" to "°", "middot" to "·", "times" to "×",
        "aacute" to "á", "eacute" to "é", "iacute" to "í", "oacute" to "ó", "uacute" to "ú",
        "Aacute" to "Á", "Eacute" to "É", "Iacute" to "Í", "Oacute" to "Ó", "Uacute" to "Ú",
        "atilde" to "ã", "otilde" to "õ", "Atilde" to "Ã", "Otilde" to "Õ",
        "acirc" to "â", "ecirc" to "ê", "ocirc" to "ô", "Acirc" to "Â", "Ecirc" to "Ê", "Ocirc" to "Ô",
        "agrave" to "à", "Agrave" to "À", "ccedil" to "ç", "Ccedil" to "Ç", "uuml" to "ü",
    )
    private val ENTITY = Regex("&(#x[0-9a-fA-F]+|#\\d+|[a-zA-Z]+);")

    private fun entities(text: String): String = text.replace(ENTITY) { m ->
        val name = m.groupValues[1]
        val code = when {
            name.startsWith("#x") -> name.drop(2).toIntOrNull(16)
            name.startsWith("#") -> name.drop(1).toIntOrNull()
            else -> null
        }
        when {
            code != null && Character.isValidCodePoint(code) -> String(Character.toChars(code))
            else -> NAMED[name] ?: m.value
        }
    }
}
