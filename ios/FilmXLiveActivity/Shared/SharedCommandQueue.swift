//
//  SharedCommandQueue.swift
//  FilmX
//
//  Durable command queue in the App Group UserDefaults suite. The flow:
//
//    1. User taps "Pause" in the Dynamic Island.
//    2. iOS fires our PauseIntent.perform() in a background process that has
//       no access to the running React Native JavaScript.
//    3. The intent appends a command to this queue (survives app suspension).
//    4. When FilmX is next brought to the foreground, our Expo module reads
//       the queue, delivers the commands to JS, and clears them.
//
//  Also used synchronously when the app IS running — the intent writes, the
//  foreground app polls on every applicationDidBecomeActive / timer tick, and
//  commands flow through within <100 ms.
//
//  Must be included in BOTH targets' Compile Sources (main app + widget).
//

import Foundation
import CryptoKit

public enum LiveActivityCommandKind: String, Codable {
    case pause
    case resume
    case next
    case previous
}

public struct LiveActivityCommand: Codable {
    public let kind: LiveActivityCommandKind
    public let at: Double  // epoch ms when the user tapped

    public init(kind: LiveActivityCommandKind, at: Double = Date().timeIntervalSince1970 * 1000) {
        self.kind = kind
        self.at = at
    }
}

public enum SharedCommandQueue {

    // Set from BOTH the main app entitlements and the Widget Extension
    // entitlements (see FilmXLiveActivity.entitlements). Changing this
    // requires rotating both plist files plus the Apple Developer portal
    // entry — don't do it lightly.
    public static let appGroupId = "group.com.originmax1.app"

    private static let storageKey = "filmx.liveActivity.pendingCommands"

    private static var defaults: UserDefaults? {
        UserDefaults(suiteName: appGroupId)
    }

    /// Append a command. Called from the App Intent process, which has no
    /// React Native runtime available.
    public static func enqueue(_ cmd: LiveActivityCommand) {
        guard let defaults else { return }
        var queue = read()
        queue.append(cmd)
        if let data = try? JSONEncoder().encode(queue) {
            defaults.set(data, forKey: storageKey)
        }
    }

    /// Atomically drain the queue. The main-app module calls this after
    /// delivering commands to JS so we don't replay them forever.
    public static func drain() -> [LiveActivityCommand] {
        guard let defaults else { return [] }
        let items = read()
        defaults.removeObject(forKey: storageKey)
        return items
    }

    /// Non-destructive peek.
    public static func peek() -> [LiveActivityCommand] { read() }

    private static func read() -> [LiveActivityCommand] {
        guard let defaults, let data = defaults.data(forKey: storageKey) else { return [] }
        return (try? JSONDecoder().decode([LiveActivityCommand].self, from: data)) ?? []
    }
}

/// Shared location of the App Group poster cache. The main app writes
/// posters here (no network access inside the Widget Extension); the widget
/// reads them back by the same filename.
public enum SharedPosterCache {

    public static var directoryURL: URL? {
        FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: SharedCommandQueue.appGroupId
        )?.appendingPathComponent("posters")
    }

    /// Deterministic filename for a remote URL. Must match on both sides so
    /// the widget can locate what the main app wrote. Swift's built-in
    /// `hashValue` is NOT stable across processes; SHA-256 is.
    public static func filename(for url: String) -> String {
        let bytes = Data(url.utf8)
        let digest = SHA256.hash(data: bytes)
        let hex = digest.map { String(format: "%02x", $0) }.joined()
        // "_v2": files are now small thumbnails. Earlier builds cached the
        // full-size poster under "poster_<hash>.jpg", which is too large for
        // a Live Activity to render; the new name skips those old files.
        return "poster_v2_\(hex).jpg"
    }

    public static func fileURL(for url: String) -> URL? {
        guard let dir = directoryURL else { return nil }
        return dir.appendingPathComponent(filename(for: url))
    }
}
