// Demo content shown only in the widget gallery picker (when the user is
// browsing widgets to add). The provider branches on `context.isPreview` —
// gallery renders this fake data, home-screen renders the real LRU.
//
// Four JPEGs are bundled as loose files in the widget extension (see
// ios/FilmXWidgets/DemoPosters/). Loaded via Bundle.main because the
// widget extension owns its own bundle.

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

    /// Load a demo poster's bytes from the extension bundle. Nil on miss
    /// (which triggers the branded placeholder fallback — benign).
    static func posterData(_ name: String) -> Data? {
        guard let url = Bundle.main.url(forResource: name, withExtension: "jpg") else {
            return nil
        }
        return try? Data(contentsOf: url)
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
