package com.originmax1.app.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.net.Uri
import android.widget.RemoteViews
import com.originmax1.app.R
import java.util.concurrent.Executors

/**
 * Continue Watching · 4-up — horizontal strip of the four most recently
 * watched dramas. Matches the DramaWave large tile. Reads from the
 * LRU list in [WidgetStoreData.readLastWatchedList]. Whole widget tap
 * opens the newest drama; blank cells render the brand placeholder.
 */
class ContinueWatchingLargeWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) updateOne(context, mgr, id)
    }

    private fun updateOne(context: Context, mgr: AppWidgetManager, id: Int) {
        val list = WidgetStoreData.readLastWatchedList(context)
        val views = RemoteViews(context.packageName, R.layout.widget_continue_watching_large)

        views.setTextViewText(R.id.widget_header_title, "Continue")

        // Populate each cell (4 fixed slots). Blank slots keep the brand
        // placeholder drawable set in XML so the grid shape is stable.
        for (i in 0 until 4) {
            val d = list.getOrNull(i)
            val posterId = cellIds[i]
            if (d != null) {
                views.setImageViewResource(posterId, R.drawable.widget_poster_placeholder)
            }
        }

        // Per-cell click intents so each poster deep-links to its own
        // drama. Empty cells fall back to filmx://home. Setting a root
        // click intent would override the per-cell ones, so skip it.
        val fallback = Uri.parse("filmx://home")
        for (i in 0 until 4) {
            val uri = list.getOrNull(i)?.resolvedDeepLink() ?: fallback
            views.setOnClickPendingIntent(
                cellIds[i],
                ContinueWatchingWidget.openAppIntent(context, uri),
            )
        }

        mgr.updateAppWidget(id, views)

        // Download posters in parallel for every cell with a URL.
        list.forEachIndexed { i, d ->
            if (!d.posterUrl.isNullOrEmpty()) {
                IO.execute {
                    val bmp = WidgetStoreData.loadPoster(context, d.posterUrl)
                    if (bmp != null) {
                        views.setImageViewBitmap(cellIds[i], bmp)
                        mgr.updateAppWidget(id, views)
                    }
                }
            }
        }
    }

    companion object {
        private val IO = Executors.newFixedThreadPool(4)
        private val cellIds = intArrayOf(
            R.id.widget_poster_0,
            R.id.widget_poster_1,
            R.id.widget_poster_2,
            R.id.widget_poster_3,
        )
    }
}
