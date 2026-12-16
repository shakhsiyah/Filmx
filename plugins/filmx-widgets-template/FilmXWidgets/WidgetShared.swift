// Shared helpers used by every widget in the FilmX bundle. Keeping brand
// colour, App Group constants, and the UserDefaults readers in one file
// means a widget file only owns its own layout.

import SwiftUI
import WidgetKit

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

enum AppGroupStore {
    static func readLastWatched() -> WidgetDrama? {
        decode(key: WidgetAppGroup.lastWatchedKey)
    }

    /// Returns the most-recently saved My List drama (bridge writes the
    /// list ordered newest-first; we take the head).
    static func readMyListTop() -> WidgetDrama? {
        guard let defaults = UserDefaults(suiteName: WidgetAppGroup.suite),
              let data = defaults.data(forKey: WidgetAppGroup.myListKey),
              let list = try? JSONDecoder().decode([WidgetDrama].self, from: data)
        else { return nil }
        return list.first
    }

    private static func decode(key: String) -> WidgetDrama? {
        guard let defaults = UserDefaults(suiteName: WidgetAppGroup.suite),
              let data = defaults.data(forKey: key)
        else { return nil }
        return try? JSONDecoder().decode(WidgetDrama.self, from: data)
    }
}

// MARK: - Poster fetch

enum PosterFetcher {
    /// Blocking fetch — call only inside a TimelineProvider's background
    /// callback, never from a view. Nil on any failure so the view falls
    /// back to the brand placeholder.
    static func fetch(_ urlString: String?, completion: @escaping (Data?) -> Void) {
        guard let s = urlString, let url = URL(string: s) else {
            completion(nil); return
        }
        URLSession.shared.dataTask(with: url) { data, _, _ in
            completion(data)
        }.resume()
    }
}

// MARK: - Brand

enum FilmXBrand {
    // #F5B63A — Origin Max signature gold (matches notification tint in app.json).
    static let gold = Color(red: 0.96, green: 0.71, blue: 0.23)
}
