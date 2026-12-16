// RN ↔ WidgetKit bridge. Writes to the shared App Group that
// FilmXWidgets reads so Continue Watching / My List tiles can light up
// with real posters. Also kicks WidgetCenter to force an immediate
// timeline reload rather than waiting for the next 30-min refresh.
//
// Exposed to JS via WidgetStore.m — see `services/sharedWidgetStore.ts`
// for the typed JS surface.

import Foundation
import WidgetKit

@objc(WidgetStore)
class WidgetStore: NSObject {

    // Must match WidgetAppGroup.suite / lastWatchedKey / myListKey in
    // ios/FilmXWidgets/WidgetShared.swift. Keep in lockstep.
    private let suite = "group.com.originmax1.app"
    private let lastWatchedKey = "lastWatched"
    private let myListKey = "myList"

    @objc static func requiresMainQueueSetup() -> Bool { false }

    // MARK: - setLastWatched

    @objc(setLastWatched:resolver:rejecter:)
    func setLastWatched(_ payload: NSDictionary,
                        resolver resolve: @escaping RCTPromiseResolveBlock,
                        rejecter reject: @escaping RCTPromiseRejectBlock) {
        writeJSON(payload, key: lastWatchedKey, resolve: resolve, reject: reject)
    }

    // MARK: - setMyListTop
    //
    // Widget reads myList as an array (newest first) and displays `[0]`. For
    // v1 we only ever write the single most-recently-added drama; the array
    // shape keeps room for a horizontal-carousel widget later without a
    // schema migration.

    @objc(setMyListTop:resolver:rejecter:)
    func setMyListTop(_ payload: NSDictionary,
                      resolver resolve: @escaping RCTPromiseResolveBlock,
                      rejecter reject: @escaping RCTPromiseRejectBlock) {
        writeJSON([payload], key: myListKey, resolve: resolve, reject: reject)
    }

    // MARK: - clearMyList
    //
    // Called when the user removes the current top entry from favourites.
    // Widget falls back to its branded placeholder.

    @objc(clearMyList:rejecter:)
    func clearMyList(_ resolve: @escaping RCTPromiseResolveBlock,
                     rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let defaults = UserDefaults(suiteName: suite) else {
            reject("no_app_group", "App Group \(suite) unavailable", nil); return
        }
        defaults.removeObject(forKey: myListKey)
        reloadTimelines()
        resolve(nil)
    }

    // MARK: - clearAll
    //
    // Sign-out hook. Removes both keys so the next user doesn't see the
    // previous one's watch state on the home-screen tile.

    @objc(clearAll:rejecter:)
    func clearAll(_ resolve: @escaping RCTPromiseResolveBlock,
                  rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let defaults = UserDefaults(suiteName: suite) else {
            reject("no_app_group", "App Group \(suite) unavailable", nil); return
        }
        defaults.removeObject(forKey: lastWatchedKey)
        defaults.removeObject(forKey: myListKey)
        reloadTimelines()
        resolve(nil)
    }

    // MARK: - helpers

    private func writeJSON(_ obj: Any,
                           key: String,
                           resolve: @escaping RCTPromiseResolveBlock,
                           reject: @escaping RCTPromiseRejectBlock) {
        guard let defaults = UserDefaults(suiteName: suite) else {
            reject("no_app_group", "App Group \(suite) unavailable", nil); return
        }
        do {
            let data = try JSONSerialization.data(withJSONObject: obj, options: [])
            defaults.set(data, forKey: key)
            reloadTimelines()
            resolve(nil)
        } catch {
            reject("encode_failed", error.localizedDescription, error)
        }
    }

    private func reloadTimelines() {
        if #available(iOS 14.0, *) {
            WidgetCenter.shared.reloadAllTimelines()
        }
    }
}
