package com.originmax1.app.widgets

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import org.json.JSONObject

/**
 * RN ↔ Android widget bridge. Mirrors the iOS WidgetStore surface in
 * ios/OriginMax/WidgetStore.swift. Writes drama metadata to
 * SharedPreferences then kicks AppWidgetManager so the home-screen tiles
 * repaint within a second.
 */
class WidgetStoreModule(private val ctx: ReactApplicationContext) :
    ReactContextBaseJavaModule(ctx) {

    override fun getName(): String = "WidgetStore"

    @ReactMethod
    fun setLastWatched(payload: ReadableMap, promise: Promise) {
        try {
            WidgetStoreData.prependLastWatched(ctx, mapToJson(payload).toString())
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("encode_failed", e.localizedMessage, e)
        }
    }

    @ReactMethod
    fun setMyListTop(payload: ReadableMap, promise: Promise) {
        try {
            WidgetStoreData.prependMyList(ctx, mapToJson(payload).toString())
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("encode_failed", e.localizedMessage, e)
        }
    }

    @ReactMethod
    fun removeFromMyList(dramaId: String, promise: Promise) {
        WidgetStoreData.removeFromMyList(ctx, dramaId)
        promise.resolve(null)
    }

    @ReactMethod
    fun clearMyList(promise: Promise) {
        WidgetStoreData.clearMyList(ctx)
        promise.resolve(null)
    }

    @ReactMethod
    fun clearAll(promise: Promise) {
        WidgetStoreData.clearAll(ctx)
        promise.resolve(null)
    }

    // ReadableMap → JSONObject. Only handles the primitives we actually
    // send from services/sharedWidgetStore.ts (strings + number +
    // null/undefined omitted by the JS compact() helper).
    private fun mapToJson(map: ReadableMap): JSONObject {
        val obj = JSONObject()
        val it = map.keySetIterator()
        while (it.hasNextKey()) {
            val key = it.nextKey()
            when (map.getType(key)) {
                com.facebook.react.bridge.ReadableType.String ->
                    obj.put(key, map.getString(key))
                com.facebook.react.bridge.ReadableType.Number ->
                    obj.put(key, map.getDouble(key).toInt())
                com.facebook.react.bridge.ReadableType.Boolean ->
                    obj.put(key, map.getBoolean(key))
                com.facebook.react.bridge.ReadableType.Null ->
                    obj.put(key, JSONObject.NULL)
                else -> Unit // skip arrays / nested maps — not used
            }
        }
        return obj
    }
}
