// RN ↔ WidgetKit bridge. Maintains two LRU lists in the shared App Group:
//   - lastWatched: most-recently watched dramas, newest first, cap 4
//   - myList:      user's saved favourites, newest first, cap 4
// Single-poster widgets read index 0; 4-up widgets read the first 4.
//
// Exposed to JS via WidgetStore.m — see `services/sharedWidgetStore.ts`
// for the typed JS surface.

import Foundation
import WidgetKit
import CommonCrypto

@objc(WidgetStore)
class WidgetStore: NSObject {

    // Must match WidgetAppGroup in ios/FilmXWidgets/WidgetShared.swift.
    private let suite = "group.com.originmax1.app"
    private let lastWatchedKey = "lastWatched"
    private let myListKey = "myList"
    private let maxEntries = 4

    @objc static func requiresMainQueueSetup() -> Bool { false }

    // MARK: - Continue Watching

    @objc(setLastWatched:resolver:rejecter:)
    func setLastWatched(_ payload: NSDictionary,
                        resolver resolve: @escaping RCTPromiseResolveBlock,
                        rejecter reject: @escaping RCTPromiseRejectBlock) {
        prepend(key: lastWatchedKey, item: payload, resolve: resolve, reject: reject)
    }

    // MARK: - My List

    @objc(setMyListTop:resolver:rejecter:)
    func setMyListTop(_ payload: NSDictionary,
                      resolver resolve: @escaping RCTPromiseResolveBlock,
                      rejecter reject: @escaping RCTPromiseRejectBlock) {
        prepend(key: myListKey, item: payload, resolve: resolve, reject: reject)
    }

    /// Remove a single entry from the My List array (called when the user
    /// un-favourites a drama). Leaves other entries intact so the widget
    /// keeps showing the next saved drama rather than falling back to the
    /// branded placeholder.
    @objc(removeFromMyList:resolver:rejecter:)
    func removeFromMyList(_ dramaId: NSString,
                          resolver resolve: @escaping RCTPromiseResolveBlock,
                          rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let defaults = UserDefaults(suiteName: suite) else {
            reject("no_app_group", "App Group \(suite) unavailable", nil); return
        }
        var list = readArray(defaults: defaults, key: myListKey)
        list.removeAll { ($0["dramaId"] as? String) == dramaId as String }
        writeArray(defaults: defaults, key: myListKey, list: list)
        reloadTimelines()
        resolve(nil)
    }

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

    // MARK: - LRU helper

    private func prepend(key: String,
                         item: NSDictionary,
                         resolve: @escaping RCTPromiseResolveBlock,
                         reject: @escaping RCTPromiseRejectBlock) {
        guard let defaults = UserDefaults(suiteName: suite) else {
            reject("no_app_group", "App Group \(suite) unavailable", nil); return
        }
        guard let dramaId = item["dramaId"] as? String else {
            reject("missing_drama_id", "payload must include dramaId", nil); return
        }

        var list = readArray(defaults: defaults, key: key)
        // Drop any prior entry for the same drama so the fresh one lands at
        // index 0 and the list stays unique by dramaId.
        list.removeAll { ($0["dramaId"] as? String) == dramaId }
        // Convert NSDictionary → [String: Any] once so JSONSerialization
        // doesn't choke on CF types.
        if let normalised = item as? [String: Any] {
            list.insert(normalised, at: 0)
        }
        if list.count > maxEntries { list = Array(list.prefix(maxEntries)) }

        writeArray(defaults: defaults, key: key, list: list)

        // Warm the poster cache so the gallery snapshot (which runs
        // synchronously with no network budget) can hand real bytes to the
        // view on the very next peek — not wait for getTimeline.
        if let urlString = item["posterUrl"] as? String,
           let url = URL(string: urlString) {
            URLSession.shared.dataTask(with: url) { data, _, _ in
                if let d = data { Self.writePosterCache(d, for: urlString) }
                // Trigger a second reload once the poster is on disk so any
                // live widget updates from placeholder → real image.
                DispatchQueue.main.async { self.reloadTimelines() }
            }.resume()
        }

        reloadTimelines()
        resolve(nil)
    }

    // MARK: - Poster cache helpers
    //
    // Mirror of PosterCache in ios/FilmXWidgets/WidgetShared.swift. Can't
    // share the type across targets without introducing a framework, so we
    // duplicate the ~15 lines. Both sides write the same files (SHA-1 of
    // URL under the App Group's widget_posters dir) so the extension's
    // getSnapshot reads bytes written by this main-app bridge.

    private static func posterDirectory() -> URL? {
        guard let base = FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: "group.com.originmax1.app")
        else { return nil }
        let dir = base.appendingPathComponent("widget_posters", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private static func writePosterCache(_ data: Data, for urlString: String) {
        guard let dir = posterDirectory() else { return }
        let path = dir.appendingPathComponent(sha1(urlString) + ".img")
        try? data.write(to: path, options: .atomic)
    }

    private static func sha1(_ s: String) -> String {
        var hash: [UInt8] = Array(repeating: 0, count: Int(CC_SHA1_DIGEST_LENGTH))
        let data = s.data(using: .utf8) ?? Data()
        data.withUnsafeBytes { bytes in
            _ = CC_SHA1(bytes.baseAddress, CC_LONG(data.count), &hash)
        }
        return hash.map { String(format: "%02x", $0) }.joined()
    }

    private func readArray(defaults: UserDefaults, key: String) -> [[String: Any]] {
        guard let data = defaults.data(forKey: key) else { return [] }
        // Tolerate the pre-array single-object shape written by earlier
        // builds so an upgrade mid-session doesn't drop state.
        if let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
            return arr
        }
        if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            return [obj]
        }
        return []
    }

    private func writeArray(defaults: UserDefaults, key: String, list: [[String: Any]]) {
        if let data = try? JSONSerialization.data(withJSONObject: list) {
            defaults.set(data, forKey: key)
        }
    }

    private func reloadTimelines() {
        if #available(iOS 14.0, *) {
            WidgetCenter.shared.reloadAllTimelines()
        }
    }
}
