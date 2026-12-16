package com.originmax1.app.widgets

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Shared storage for the FilmX home-screen widgets. Mirrors the iOS
 * `AppGroupStore` + `PosterFetcher` + `WidgetConfig`. Writes drama metadata
 * to SharedPreferences (no App Group needed on Android — SharedPreferences
 * are already scoped to the app and accessible by its widget providers)
 * and caches downloaded posters to the app's files dir.
 *
 * Keys live in a single prefs file so provider classes don't need to know
 * which key belongs to which widget — they just ask for the model.
 */
object WidgetStoreData {

    private const val PREFS = "filmx_widget_store"
    private const val KEY_LAST_WATCHED = "lastWatched"
    private const val KEY_MY_LIST = "myList"
    private const val POSTER_CACHE_DIR = "widget_posters"

    // --- Model ---------------------------------------------------------------

    /** Matches the JS payload shape in services/sharedWidgetStore.ts. */
    data class WidgetDrama(
        val dramaId: String,
        val title: String,
        val posterUrl: String?,
        val episodeNumber: Int?,
        val deepLink: String?,
    ) {
        fun resolvedDeepLink(): Uri {
            deepLink?.let { return Uri.parse(it) }
            return Uri.parse("filmx://drama/$dramaId")
        }

        companion object {
            fun fromJson(json: JSONObject): WidgetDrama = WidgetDrama(
                dramaId = json.optString("dramaId"),
                title = json.optString("title"),
                posterUrl = json.optString("posterUrl").takeIf { it.isNotEmpty() },
                episodeNumber = if (json.has("episodeNumber") && !json.isNull("episodeNumber"))
                    json.optInt("episodeNumber") else null,
                deepLink = json.optString("deepLink").takeIf { it.isNotEmpty() },
            )
        }
    }

    // --- Readers -------------------------------------------------------------

    fun readLastWatched(context: Context): WidgetDrama? {
        val raw = prefs(context).getString(KEY_LAST_WATCHED, null) ?: return null
        return try {
            WidgetDrama.fromJson(JSONObject(raw))
        } catch (_: Exception) {
            null
        }
    }

    /** Returns the top (most-recently-saved) entry from the My List array. */
    fun readMyListTop(context: Context): WidgetDrama? {
        val raw = prefs(context).getString(KEY_MY_LIST, null) ?: return null
        return try {
            val arr = JSONArray(raw)
            if (arr.length() == 0) null
            else WidgetDrama.fromJson(arr.getJSONObject(0))
        } catch (_: Exception) {
            null
        }
    }

    // --- Writers (used by the RN bridge) ------------------------------------

    fun writeLastWatched(context: Context, json: String) {
        prefs(context).edit().putString(KEY_LAST_WATCHED, json).apply()
        reloadAllWidgets(context)
    }

    /** RN passes a single drama object; we wrap it in a 1-element array so
     *  the storage shape matches a future horizontal-carousel widget. */
    fun writeMyListTop(context: Context, drama: String) {
        val arr = JSONArray().apply { put(JSONObject(drama)) }
        prefs(context).edit().putString(KEY_MY_LIST, arr.toString()).apply()
        reloadAllWidgets(context)
    }

    fun clearMyList(context: Context) {
        prefs(context).edit().remove(KEY_MY_LIST).apply()
        reloadAllWidgets(context)
    }

    fun clearAll(context: Context) {
        prefs(context).edit().remove(KEY_LAST_WATCHED).remove(KEY_MY_LIST).apply()
        reloadAllWidgets(context)
    }

    // --- Poster cache -------------------------------------------------------

    /**
     * Returns a Bitmap for the given URL, downloading to disk cache on miss.
     * Call from a background thread — this blocks on the network.
     */
    fun loadPoster(context: Context, url: String?): Bitmap? {
        if (url.isNullOrEmpty()) return null
        val file = cacheFile(context, url)
        if (!file.exists()) {
            runCatching { download(url, file) }.getOrElse { return null }
        }
        return runCatching { BitmapFactory.decodeFile(file.absolutePath) }.getOrNull()
    }

    private fun download(url: String, dest: File) {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 10_000
            readTimeout = 10_000
            requestMethod = "GET"
        }
        try {
            conn.inputStream.use { input ->
                FileOutputStream(dest).use { out -> input.copyTo(out) }
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun cacheFile(context: Context, url: String): File {
        val dir = File(context.filesDir, POSTER_CACHE_DIR).apply { mkdirs() }
        return File(dir, url.sha1() + ".img")
    }

    private fun String.sha1(): String =
        MessageDigest.getInstance("SHA-1")
            .digest(toByteArray())
            .joinToString("") { "%02x".format(it) }

    // --- Widget refresh -----------------------------------------------------

    /**
     * Nudge every FilmX widget provider to rebuild its RemoteViews. Called
     * after any data write so the home-screen tile updates within seconds.
     */
    fun reloadAllWidgets(context: Context) {
        val mgr = AppWidgetManager.getInstance(context)
        listOf(
            ContinueWatchingWidget::class.java,
            MyListWidget::class.java,
            QuickAccessWidget::class.java,
        ).forEach { cls ->
            val ids = mgr.getAppWidgetIds(ComponentName(context, cls))
            if (ids.isNotEmpty()) {
                val intent = android.content.Intent(context, cls).apply {
                    action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
                }
                context.sendBroadcast(intent)
            }
        }
    }

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
