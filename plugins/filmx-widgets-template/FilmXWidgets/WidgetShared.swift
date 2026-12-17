// Shared helpers used by every widget in the FilmX bundle. Keeping brand
// colour, App Group constants, and the UserDefaults readers in one file
// means a widget file only owns its own layout.

import SwiftUI
import WidgetKit
import CommonCrypto

// MARK: - App Group

enum WidgetAppGroup {
    static let suite = "group.com.originmax1.app"
    static let lastWatchedKey = "lastWatched"
    static let myListKey = "myList"
    static let fallbackURL = URL(string: "filmx://home")!
}

// MARK: - Shared data models (match the JSON the RN bridge writes)

struct WidgetDrama: Codable {
    let dramaId: String
    let title: String
    let posterUrl: String?
    let episodeNumber: Int?
    let deepLink: String?

    var resolvedURL: URL {
        if let s = deepLink, let u = URL(string: s) { return u }
        return URL(string: "filmx://drama/\(dramaId)") ?? WidgetAppGroup.fallbackURL
    }
}

// MARK: - App Group readers
//
// Both keys store a `[WidgetDrama]` array ordered newest-first. Single-
// poster widgets read index 0; 4-up widgets read the first 4. Keeping both
// keys in the same shape means the LRU update logic in the RN bridge is
// uniform across Continue Watching and My List.

enum AppGroupStore {
    static func readLastWatched() -> WidgetDrama? { readList(WidgetAppGroup.lastWatchedKey).first }
    static func readLastWatchedList(limit: Int = 4) -> [WidgetDrama] {
        Array(readList(WidgetAppGroup.lastWatchedKey).prefix(limit))
    }

    static func readMyListTop() -> WidgetDrama? { readList(WidgetAppGroup.myListKey).first }
    static func readMyList(limit: Int = 4) -> [WidgetDrama] {
        Array(readList(WidgetAppGroup.myListKey).prefix(limit))
    }

    private static func readList(_ key: String) -> [WidgetDrama] {
        guard let defaults = UserDefaults(suiteName: WidgetAppGroup.suite),
              let data = defaults.data(forKey: key)
        else { return [] }
        // Prefer the new array shape; tolerate the old single-object shape
        // for keys written by an earlier app version so a user upgrading
        // mid-session doesn't lose their widget state.
        if let list = try? JSONDecoder().decode([WidgetDrama].self, from: data) {
            return list
        }
        if let single = try? JSONDecoder().decode(WidgetDrama.self, from: data) {
            return [single]
        }
        return []
    }
}

// MARK: - Poster cache + fetch
//
// Posters are cached inside the shared App Group container so both the
// extension (getSnapshot / getTimeline) and the main app (future
// use-cases) can read them. SHA-1 of the URL is the filename — mirrors
// what WidgetStoreData.kt does on Android.

enum PosterCache {
    /// Shared App Group dir for cached poster bytes. nil only if the App
    /// Group entitlement is missing (should never happen in prod).
    static var directory: URL? {
        guard let base = FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: WidgetAppGroup.suite)
        else { return nil }
        let dir = base.appendingPathComponent("widget_posters", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    static func file(for urlString: String) -> URL? {
        guard let dir = directory else { return nil }
        return dir.appendingPathComponent(sha1(urlString) + ".img")
    }

    /// Synchronous cache read — returns nil if the poster hasn't been
    /// downloaded yet. Safe to call from `getSnapshot` without blocking.
    static func cached(_ urlString: String?) -> Data? {
        guard let s = urlString, let path = file(for: s) else { return nil }
        return try? Data(contentsOf: path)
    }

    static func write(_ data: Data, for urlString: String) {
        guard let path = file(for: urlString) else { return }
        try? data.write(to: path, options: .atomic)
    }

    private static func sha1(_ s: String) -> String {
        // Insecure crypto fine — we just need a short unique filename.
        var hash: [UInt8] = Array(repeating: 0, count: Int(CC_SHA1_DIGEST_LENGTH))
        let data = s.data(using: .utf8) ?? Data()
        data.withUnsafeBytes { bytes in
            _ = CC_SHA1(bytes.baseAddress, CC_LONG(data.count), &hash)
        }
        return hash.map { String(format: "%02x", $0) }.joined()
    }
}

enum PosterFetcher {
    /// Async fetch — checks the cache first, downloads on miss, writes
    /// back to the cache so the next getSnapshot can hand Data to the
    /// view synchronously. Call from a TimelineProvider's background
    /// callback; the completion fires on an arbitrary queue.
    static func fetch(_ urlString: String?, completion: @escaping (Data?) -> Void) {
        guard let s = urlString, let url = URL(string: s) else {
            completion(nil); return
        }
        if let cached = PosterCache.cached(s) {
            completion(cached); return
        }
        URLSession.shared.dataTask(with: url) { data, _, _ in
            if let d = data { PosterCache.write(d, for: s) }
            completion(data)
        }.resume()
    }
}

// MARK: - Brand

enum FilmXBrand {
    // #F5B63A — Origin Max signature gold (matches notification tint in app.json).
    static let gold = Color(red: 0.96, green: 0.71, blue: 0.23)
}
