package com.pocketpal.assistant.bridge

import android.Manifest
import android.app.SearchManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.provider.AlarmClock
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.MediaStore
import android.provider.Settings
import android.view.KeyEvent

/** What the phone does without anyone looking at its screen. */
class PhoneCommands(private val context: Context) {
    private val audio get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    /** Names come from SYSTEM_COMMANDS in protocol.ts. */
    fun run(name: String, value: String?): Boolean {
        when (name) {
            "lanterna_ligar" -> return torch(true)
            "lanterna_desligar" -> return torch(false)
            "volume_aumentar" -> volume(AudioManager.ADJUST_RAISE, 2)
            "volume_diminuir" -> volume(AudioManager.ADJUST_LOWER, 2)
            "volume_mudo" -> volume(AudioManager.ADJUST_MUTE, 1)
            "midia_tocar" -> media(KeyEvent.KEYCODE_MEDIA_PLAY)
            "midia_pausar" -> media(KeyEvent.KEYCODE_MEDIA_PAUSE)
            "midia_proxima" -> media(KeyEvent.KEYCODE_MEDIA_NEXT)
            "midia_anterior" -> media(KeyEvent.KEYCODE_MEDIA_PREVIOUS)
            "config_wifi" -> open(Intent(Settings.ACTION_WIFI_SETTINGS))
            "config_bluetooth" -> open(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))
            "timer" -> return timer(value)
            "alarme" -> return alarm(value)
            else -> return false
        }
        return true
    }

    fun open(intent: Intent) = context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

    fun launch(packageName: String): Boolean {
        val intent = context.packageManager.getLaunchIntentForPackage(packageName) ?: return false
        open(intent.addFlags(Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED))
        return true
    }

    fun openUrl(url: String, packageName: String? = null): Boolean {
        val uri = Uri.parse(url)
        if (uri.scheme != "https" && uri.scheme != "http") return false
        return tryOpen(Intent(Intent.ACTION_VIEW, uri).setPackage(packageName))
    }

    private fun tryOpen(intent: Intent): Boolean = try {
        open(intent)
        true
    } catch (_: ActivityNotFoundException) {
        false
    }

    fun playMusic(query: String, packageName: String): Boolean = tryOpen(
        Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH)
            .putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
            .putExtra(SearchManager.QUERY, query)
            .setPackage(packageName)
    )

    private fun granted(permission: String) =
        context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    fun call(number: String): Boolean {
        if (number.none(Char::isDigit)) return false
        val action = if (granted(Manifest.permission.CALL_PHONE)) Intent.ACTION_CALL else Intent.ACTION_DIAL
        return tryOpen(Intent(action, Uri.fromParts("tel", number, null)))
    }

    /** Name to number, mobiles first. */
    fun contacts(): List<Pair<String, String>> {
        if (!granted(Manifest.permission.READ_CONTACTS)) throw SecurityException("Sem permissão para ver os contatos.")
        val found = ArrayList<Triple<String, String, Boolean>>()
        val columns = arrayOf(Phone.DISPLAY_NAME, Phone.NORMALIZED_NUMBER, Phone.NUMBER, Phone.TYPE)
        context.contentResolver.query(Phone.CONTENT_URI, columns, null, null, null)?.use { cursor ->
            while (cursor.moveToNext()) {
                val name = cursor.getString(0)?.takeIf(String::isNotBlank) ?: continue
                val number = cursor.getString(1) ?: cursor.getString(2) ?: continue
                found.add(Triple(name, number, cursor.getInt(3) == Phone.TYPE_MOBILE))
            }
        }
        return found.sortedByDescending { it.third }.map { it.first to it.second }
    }

    /** Package to label, by name. */
    fun apps(): List<Pair<String, String>> {
        val packages = context.packageManager
        return packages.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
            .map { it.activityInfo.packageName to it.loadLabel(packages).toString() }
            .distinctBy { it.first }
            .sortedBy { it.second.lowercase() }
    }

    private fun torch(on: Boolean): Boolean {
        val camera = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        val id = camera.cameraIdList.firstOrNull {
            camera.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
        } ?: return false
        camera.setTorchMode(id, on)
        return true
    }

    private fun volume(direction: Int, steps: Int) =
        repeat(steps) { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, direction, AudioManager.FLAG_SHOW_UI) }

    private fun media(key: Int) {
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, key))
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, key))
    }

    private fun timer(value: String?): Boolean {
        val seconds = value?.trim()?.toIntOrNull()?.takeIf { it in 1..86_400 } ?: return false
        open(
            Intent(AlarmClock.ACTION_SET_TIMER)
                .putExtra(AlarmClock.EXTRA_LENGTH, seconds)
                .putExtra(AlarmClock.EXTRA_MESSAGE, "Jarvis")
                .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        )
        return true
    }

    private fun alarm(value: String?): Boolean {
        val match = Regex("^(\\d{1,2}):(\\d{2})$").find(value?.trim().orEmpty()) ?: return false
        val (hour, minute) = match.destructured.toList().map(String::toInt)
        if (hour > 23 || minute > 59) return false
        open(
            Intent(AlarmClock.ACTION_SET_ALARM)
                .putExtra(AlarmClock.EXTRA_HOUR, hour)
                .putExtra(AlarmClock.EXTRA_MINUTES, minute)
                .putExtra(AlarmClock.EXTRA_MESSAGE, "Jarvis")
                .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        )
        return true
    }
}
