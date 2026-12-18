// Shared 4-up poster-strip layout for the "large" Continue Watching + My
// List widgets. Mirrors the DramaWave / ReelShort large tile:
//   top:    small brand mark + section title with chevron
//   bottom: horizontal row of up to 4 poster thumbnails
// If fewer than 4 dramas are present we pad the row with placeholders so
// the grid shape stays stable and the widget never looks "half empty".

import SwiftUI
import UIKit

struct PosterStripTile: View {
    let topBadgeText: String   // e.g. "Continue", "My List"
    let dramas: [WidgetDrama]
    /// Pre-downloaded bitmap bytes for each drama, matched by index.
    /// A nil entry falls back to the branded placeholder cell.
    let posters: [Data?]

    /// Fallback URL for empty cells and the header. Set per-widget —
    /// Continue Watching uses filmx://home, My List uses filmx://mylist.
    let fallbackURL: URL

    /// When non-nil every poster cell navigates here instead of the
    /// drama's own deep link. Used by My List so all cells open the
    /// My List screen rather than individual drama pages.
    var cellURL: URL? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            // Header tap → fallback (opens the list section).
            Link(destination: fallbackURL) { header }

            HStack(spacing: 6) {
                ForEach(0..<4, id: \.self) { i in
                    let drama: WidgetDrama? = i < dramas.count ? dramas[i] : nil
                    let data: Data? = i < posters.count ? posters[i] : nil
                    // Per-cell Link — widgetURL only accepts ONE URL for the
                    // whole widget, so with .widgetURL on the root every cell
                    // routed to the first drama. Link views on each cell give
                    // WidgetKit the per-zone tap targets it needs.
                    // cellURL overrides per-drama routing (used for My List).
                    Link(destination: cellURL ?? drama?.resolvedURL ?? fallbackURL) {
                        PosterCell(data: data, drama: drama)
                    }
                }
            }
            .frame(maxHeight: .infinity)
        }
        .padding(10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(Color.black)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .padding(8)
    }

    private var header: some View {
        HStack(spacing: 6) {
            // Brand pill — small Origin Max mark.
            Image(systemName: "play.rectangle.fill")
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(FilmXBrand.gold)
            Text("Origin Max")
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(.white.opacity(0.85))
                .lineLimit(1)
            Spacer()
            Text(topBadgeText)
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(.white)
            Image(systemName: "chevron.right")
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(.white.opacity(0.75))
        }
    }
}

// MARK: - Cell

private struct PosterCell: View {
    let data: Data?
    let drama: WidgetDrama?

    var body: some View {
        ZStack {
            if let bytes = data, let img = Self.downsample(bytes, maxPixels: 400) {
                Image(uiImage: img)
                    .resizable()
                    .aspectRatio(contentMode: .fill)
            } else {
                // Branded placeholder — subtle to keep focus on the real
                // poster cells. Burgundy → black diagonal with a gold spark.
                ZStack {
                    LinearGradient(
                        colors: [
                            Color(red: 0.14, green: 0.04, blue: 0.09),
                            .black,
                        ],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                    if drama == nil {
                        // Truly empty cell (fewer than 4 dramas available) —
                        // render a dimmer background so filled cells pop.
                        Color.black.opacity(0.35)
                    }
                    Image(systemName: "play.fill")
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(FilmXBrand.gold.opacity(drama == nil ? 0.25 : 0.7))
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .overlay(
            // Subtle 1px gold outline on populated cells to nudge the eye.
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .strokeBorder(FilmXBrand.gold.opacity(drama != nil ? 0.15 : 0), lineWidth: 1)
        )
    }

    /// Decode a poster JPEG at reduced resolution — same approach as
    /// PosterHeroTile.downsample. Caps the uncompressed bitmap at ~500 KB
    /// for small strip cells, well within widget-extension memory budget.
    private static func downsample(_ data: Data, maxPixels: Int) -> UIImage? {
        let options = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, options) else { return nil }
        let thumbOptions: [CFString: Any] = [
            kCGImageSourceThumbnailMaxPixelSize: maxPixels,
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
        ]
        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbOptions as CFDictionary)
        else { return nil }
        return UIImage(cgImage: cgImage)
    }
}
