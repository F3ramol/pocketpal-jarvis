package com.pocketpal.assistant.wiki

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Log
import com.pocketpal.assistant.i18n.Lang
import java.io.File
import org.kiwix.libkiwix.JNIKiwix
import org.kiwix.libzim.Archive
import org.kiwix.libzim.Query
import org.kiwix.libzim.Searcher
import org.kiwix.libzim.SuggestionSearcher

/**
 * A Wikipedia the person downloaded as one .zim file (Kiwix), read on the
 * phone: no internet, nothing leaves it.
 *
 * The Kiwix reader opens the file again by its path, even when handed an open
 * file, and Android lets an app open by path only what is in its own folders
 * (scoped storage). So the file goes in the Jarvis folder,
 * Android/media/<package>: any .zim there is found on its own. A file chosen
 * elsewhere is tried too, and when Android refuses, the person is told where to
 * move it.
 */
object OfflineWiki {
    private const val TAG = "JarvisWiki"
    private const val PREFS = "jarvis_wiki"
    /** A content:// link the person chose, or the path of a file in the folder. */
    private const val KEY_URI = "uri"
    /** Set by "stop using": then the folder is not looked into on its own. */
    private const val KEY_OFF = "off"
    /** The Android download under way, and the file it will become. */
    private const val KEY_DOWNLOAD = "download"
    private const val KEY_DOWNLOAD_NAME = "download_name"
    private const val PART = ".part"
    /** Longer articles are cut; the best parts are chosen in JavaScript. */
    private const val MAX_ARTICLE_CHARS = 60_000

    class Hit(val title: String, val path: String, val snippet: String)

    /** state: none, running, paused, failed or done; reason is Android's code. */
    class Progress(val state: String, val done: Long, val total: Long, val reason: Int, val name: String)

    class Status(
        val ready: Boolean,
        val name: String,
        val articles: Int,
        val fullText: Boolean,
        val problem: String?,
        /** Where to put the file, as the person sees it in a file manager. */
        val folder: String,
    )

    private var libraries: JNIKiwix? = null
    private var file: ParcelFileDescriptor? = null
    private var archive: Archive? = null
    private var searcher: Searcher? = null
    private var titles: SuggestionSearcher? = null
    private var openedUri: String? = null
    private var problem: String? = null

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun chosen(context: Context): String? = prefs(context).getString(KEY_URI, null)

    /** The Jarvis folder, made if missing; the app may always read in it. */
    private fun folder(context: Context): File? =
        @Suppress("DEPRECATION")
        context.externalMediaDirs.firstOrNull { it != null }?.also { it.mkdirs() }

    private fun folderName(context: Context) = "Android/media/${context.packageName}"

    /** Where the app's own downloads go; also read without any permission. */
    private fun downloads(context: Context): File? = context.getExternalFilesDir(null)

    /**
     * The biggest .zim in the Jarvis folders: the whole Wikipedia beats a piece
     * of it. A download still going has another name, so it is never taken.
     */
    private fun inFolder(context: Context): File? =
        listOfNotNull(folder(context), downloads(context))
            .flatMap { dir ->
                dir.listFiles { f -> f.isFile && f.name.endsWith(".zim", ignoreCase = true) }?.toList().orEmpty()
            }
            .maxByOrNull { it.length() }

    private fun manager(context: Context) =
        context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager

    /**
     * Downloads a .zim with Android's own downloader: it goes on with the
     * screen off, resumes after a fall of the internet and shows its progress
     * in a notification. It is written under another name until it ends.
     */
    @Synchronized
    fun download(context: Context, url: String, fileName: String, wifiOnly: Boolean) {
        val name = fileName.substringAfterLast('/')
        require(name.endsWith(".zim") && url.startsWith("https://")) { Lang.tr("Endereço inválido.", "Invalid address.") }
        cancelDownload(context)
        File(downloads(context), name + PART).delete()
        val request = DownloadManager.Request(Uri.parse(url))
            .setTitle(Lang.tr("Wikipédia offline", "Offline Wikipedia"))
            .setDescription(name)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalFilesDir(context, null, name + PART)
            .setAllowedOverMetered(!wifiOnly)
            .setAllowedOverRoaming(false)
        val id = manager(context).enqueue(request)
        prefs(context).edit().putLong(KEY_DOWNLOAD, id).putString(KEY_DOWNLOAD_NAME, name)
            .putBoolean(KEY_OFF, false).apply()
    }

    @Synchronized
    fun progress(context: Context): Progress {
        val id = prefs(context).getLong(KEY_DOWNLOAD, -1L)
        val name = prefs(context).getString(KEY_DOWNLOAD_NAME, null) ?: ""
        if (id < 0) return Progress(if (name.isNotEmpty() && File(downloads(context), name).isFile) "done" else "none", 0, 0, 0, name)
        manager(context).query(DownloadManager.Query().setFilterById(id)).use { row ->
            if (row == null || !row.moveToFirst()) {
                forgetDownload(context)
                return Progress("none", 0, 0, 0, name)
            }
            val status = row.getInt(row.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
            val done = row.getLong(row.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
            val total = row.getLong(row.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
            val reason = row.getInt(row.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON))
            return when (status) {
                DownloadManager.STATUS_SUCCESSFUL -> {
                    finishDownload(context)
                    Progress("done", total, total, 0, name)
                }
                DownloadManager.STATUS_FAILED -> Progress("failed", done, total, reason, name)
                DownloadManager.STATUS_PAUSED -> Progress("paused", done, total, reason, name)
                else -> Progress("running", done, total, 0, name)
            }
        }
    }

    @Synchronized
    fun cancelDownload(context: Context) {
        val id = prefs(context).getLong(KEY_DOWNLOAD, -1L)
        if (id >= 0) {
            try {
                manager(context).remove(id)
            } catch (e: Exception) {
                Log.w(TAG, "Download não cancelou", e)
            }
        }
        forgetDownload(context)
    }

    private fun forgetDownload(context: Context) {
        prefs(context).edit().remove(KEY_DOWNLOAD).apply()
    }

    /** When Android says the download ended, it gets its real name. */
    private fun finishDownload(context: Context) {
        val id = prefs(context).getLong(KEY_DOWNLOAD, -1L)
        val name = prefs(context).getString(KEY_DOWNLOAD_NAME, null) ?: return
        if (id < 0) return
        val ended = try {
            manager(context).query(DownloadManager.Query().setFilterById(id)).use { row ->
                row != null && row.moveToFirst() &&
                    row.getInt(row.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL
            }
        } catch (e: Exception) {
            Log.w(TAG, "Download não consultado", e)
            false
        }
        if (!ended) return
        val part = File(downloads(context), name + PART)
        val whole = File(downloads(context), name)
        if (part.isFile) {
            // The same file downloaded again: the new copy takes its place.
            if (whole.exists()) {
                if (openedUri == whole.absolutePath) close()
                whole.delete()
            }
            if (!part.renameTo(whole)) {
                Log.w(TAG, "Não renomeei o download")
                return
            }
        }
        forgetDownload(context)
        // The language just downloaded is the one wanted, not the biggest file.
        if (whole.isFile) {
            prefs(context).edit().putString(KEY_URI, whole.absolutePath).putBoolean(KEY_OFF, false).apply()
        }
    }

    /** Keeps the right to read the file after a restart, and opens it. */
    @Synchronized
    fun choose(context: Context, uri: Uri): Status {
        try {
            context.contentResolver.takePersistableUriPermission(uri, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (e: SecurityException) {
            Log.w(TAG, "Sem permissão duradoura", e)
        }
        release(context)
        prefs(context).edit().putString(KEY_URI, uri.toString()).putBoolean(KEY_OFF, false).apply()
        close()
        open(context)
        return status(context)
    }

    /** Looks for a .zim in the Jarvis folder again, after "stop using". */
    @Synchronized
    fun useFolder(context: Context): Status {
        release(context)
        prefs(context).edit().remove(KEY_URI).putBoolean(KEY_OFF, false).apply()
        close()
        return status(context)
    }

    @Synchronized
    fun forget(context: Context) {
        release(context)
        prefs(context).edit().remove(KEY_URI).putBoolean(KEY_OFF, true).apply()
        close()
        problem = null
    }

    private fun release(context: Context) {
        val old = chosen(context)?.takeIf { it.startsWith("content:") } ?: return
        try {
            context.contentResolver.releasePersistableUriPermission(
                Uri.parse(old), android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION
            )
        } catch (_: Exception) {
            // Already gone.
        }
    }

    @Synchronized
    fun status(context: Context): Status {
        val where = folderName(context)
        val zim = open(context)
        val source = chosen(context)
        val name = when {
            source == null -> ""
            source.startsWith("content:") -> Uri.parse(source).lastPathSegment?.substringAfterLast('/') ?: "arquivo .zim"
            else -> File(source).name
        }
        return if (zim == null) Status(false, name, 0, false, problem, where)
        else Status(true, name, zim.articleCount, zim.hasFulltextIndex(), null, where)
    }

    /** The articles whose text has these words, the best first. */
    @Synchronized
    fun search(context: Context, words: String, max: Int): List<Hit> {
        val zim = open(context) ?: throw IllegalStateException(problem ?: noWiki())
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
        val zim = open(context) ?: throw IllegalStateException(problem ?: noWiki())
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
        val zim = open(context) ?: throw IllegalStateException(problem ?: noWiki())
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

    private fun noWiki() = Lang.tr(
        "Baixe ou escolha a Wikipédia nas configurações.",
        "Download or choose the Wikipedia in the settings.",
    )

    private fun open(context: Context): Archive? {
        // A download that ended with the app closed is taken up here.
        finishDownload(context)
        archive?.let { if (openedUri == chosen(context)) return it }
        close()
        try {
            libraries ?: JNIKiwix(context.applicationContext).also { libraries = it }
        } catch (e: Throwable) {
            Log.w(TAG, "Leitor não carregou", e)
            problem = Lang.tr(
                "O leitor de Wikipédia não carregou neste celular.",
                "The Wikipedia reader did not load on this phone.",
            )
            return null
        }
        val source = chosen(context)
        // What the person chose, first; failing that, what is in the folder.
        if (source != null && source.startsWith("content:")) {
            openLink(context, source)?.let { return it }
        } else if (source != null && File(source).isFile) {
            openPath(context, File(source))?.let { return it }
        }
        val refused = problem
        if (prefs(context).getBoolean(KEY_OFF, false)) return null
        val found = inFolder(context)
        if (found == null) {
            problem = refused?.let {
                Lang.tr(
                    "O Android não deixa o app abrir arquivos fora da pasta dele. " +
                        "Com um gerenciador de arquivos (como o ZArchiver), mova o .zim para a pasta " +
                        "${folderName(context)} e volte aqui.",
                    "Android does not let the app open files outside its own folder. " +
                        "With a file manager (such as ZArchiver), move the .zim to the folder " +
                        "${folderName(context)} and come back.",
                )
            } ?: source?.let {
                Lang.tr(
                    "O arquivo escolhido sumiu. Coloque o .zim na pasta ${folderName(context)}.",
                    "The chosen file is gone. Put the .zim in the folder ${folderName(context)}.",
                )
            }
            return null
        }
        return openPath(context, found)?.also {
            prefs(context).edit().putString(KEY_URI, found.absolutePath).apply()
            openedUri = found.absolutePath
        }
    }

    private fun openLink(context: Context, uri: String): Archive? = try {
        val descriptor = context.contentResolver.openFileDescriptor(Uri.parse(uri), "r")
            ?: throw IllegalStateException(Lang.tr("O Android não abriu o arquivo.", "Android did not open the file."))
        file = descriptor
        Archive(descriptor.fileDescriptor).also {
            archive = it
            openedUri = uri
            problem = null
        }
    } catch (e: Throwable) {
        Log.w(TAG, "Wikipédia escolhida não abriu", e)
        close()
        problem = if (e is SecurityException) {
            Lang.tr("O Android não deixa mais ler o arquivo.", "Android no longer lets the app read the file.")
        } else {
            "refused"
        }
        null
    }

    private fun openPath(context: Context, zim: File): Archive? = try {
        Archive(zim.absolutePath).also {
            archive = it
            openedUri = chosen(context)
            problem = null
        }
    } catch (e: Throwable) {
        Log.w(TAG, "Wikipédia da pasta não abriu", e)
        close()
        problem = Lang.tr(
            "O arquivo ${zim.name} não abriu: ${e.message ?: e.javaClass.simpleName}. " +
                "Confira se ele terminou de baixar (não pode começar com .pending).",
            "The file ${zim.name} did not open: ${e.message ?: e.javaClass.simpleName}. " +
                "Check that it finished downloading (it cannot start with .pending).",
        )
        null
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
