// Demo content shown in the widget gallery picker and as a home-screen
// fallback when the App Group has no real data yet. The provider branches
// on `context.isPreview` for gallery; getTimeline falls back to this when
// drama == nil or no poster is cached.
//
// Images live in Assets.xcassets inside the widget extension. UIImage(named:)
// loads from the compiled Assets.car — the most reliable path in widget
// extension sandboxes across iOS / iPadOS 16+.

import Foundation
import UIKit

enum WidgetDemoData {

    /// Four stand-in dramas with titles + bundled poster bitmaps. Order
    /// matches the index each cell renders in the 4-up strip.
    static let dramas: [(title: String, image: String, episode: Int?)] = [
        (title: "The Romano Mafia",      image: "demo_01", episode: 5),
        (title: "A Promise in Seoul",    image: "demo_04", episode: 3),
        (title: "The Perfect Revenge",   image: "demo_08", episode: 7),
        (title: "Dragon Kung Fu",        image: "demo_12", episode: 2),
    ]

    /// Load a demo poster's bytes from the extension bundle.
    ///
    /// Primary path: NSDataAsset — loads the JPEG bytes directly from the
    /// compiled Assets.car without going through UIImage decoding. More
    /// reliable than UIImage(named:) in widget-extension sandboxes.
    /// Falls back to loose-file loading and UIImage(named:) for resilience.
    static func posterData(_ name: String) -> Data? {
        // NSDataAsset reads raw bytes from Assets.car (.dataset entries).
        if let asset = NSDataAsset(name: name) {
            return asset.data
        }
        // UIImage(named:) fallback for .imageset entries.
        let img = UIImage(named: name) ?? UIImage(named: name, in: .main, compatibleWith: nil)
        if let img {
            return img.jpegData(compressionQuality: 0.95)
        }
        // Loose-file fallbacks.
        if let url = Bundle.main.url(forResource: name, withExtension: "jpg") {
            if let data = try? Data(contentsOf: url) { return data }
        }
        if let url = Bundle.main.url(forResource: name, withExtension: "jpg", subdirectory: "DemoPosters") {
            if let data = try? Data(contentsOf: url) { return data }
        }
        let fm = FileManager.default
        let rootURL = Bundle.main.bundleURL.appendingPathComponent("\(name).jpg")
        if fm.fileExists(atPath: rootURL.path) {
            if let data = try? Data(contentsOf: rootURL) { return data }
        }
        let subURL = Bundle.main.bundleURL
            .appendingPathComponent("DemoPosters", isDirectory: true)
            .appendingPathComponent("\(name).jpg")
        if fm.fileExists(atPath: subURL.path) {
            return try? Data(contentsOf: subURL)
        }
        return nil
    }

    // MARK: - Convenience builders

    /// Build 4 WidgetDrama entries + their poster Data for the 4-up tile.
    static func fourUp() -> (dramas: [WidgetDrama], posters: [Data?]) {
        let list = dramas.map {
            WidgetDrama(
                dramaId: "demo-\($0.image)",
                title: $0.title,
                posterUrl: nil,
                episodeNumber: $0.episode,
                deepLink: "filmx://home",
            )
        }
        let imgs = dramas.map { posterData($0.image) }
        return (list, imgs)
    }

    /// Single-poster builder — Continue Watching / My List 1-up gallery.
    static func single() -> (drama: WidgetDrama, poster: Data?) {
        let d = dramas[0]
        let drama = WidgetDrama(
            dramaId: "demo-\(d.image)",
            title: d.title,
            posterUrl: nil,
            episodeNumber: d.episode,
            deepLink: "filmx://home",
        )
        return (drama, posterData(d.image))
    }
}
