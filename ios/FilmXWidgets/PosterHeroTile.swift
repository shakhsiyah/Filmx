// Shared poster-hero layout for Continue Watching and My List.
// Split layout: portrait poster on the left (~42% width), content column
// on the right with badge + title + subtitle + gold Continue button.
// Matches DramaWave / DramaBox's Continue Watching tile, and keeps
// portrait drama covers from being stretched into a landscape hole.

import SwiftUI
import UIKit

struct PosterHeroTile: View {
    let posterData: Data?
    let topBadgeIcon: String
    let topBadgeText: String
    let title: String
    let subtitle: String
    /// Call-to-action label on the gold button (e.g. "Continue", "Watch Now").
    let ctaLabel: String

    var body: some View {
        // Poster column is capped at 140pt so it stays at ~37% of iPhone
        // systemMedium (364pt wide) — matching the After the Bell reference
        // layout. On wider iPad tiles the content column absorbs the extra
        // space; on smaller iPhones the HStack naturally caps the poster at
        // whatever half-width it gets (which is already < 140pt).
        // No GeometryReader (unreliable in widget contexts on iPadOS 26).
        HStack(spacing: 0) {
            posterImage
                .frame(maxWidth: 140, maxHeight: .infinity)
                .clipped()
            contentColumn
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.black)
        // Clip inner content to a rounded rect, then 8pt padding so the white
        // containerBackground shows as a card border matching the 4-up tile.
        // inner 12 + border 8 = 20pt effective outer radius ≈ system widget radius.
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .padding(8)
    }

    @ViewBuilder private var posterImage: some View {
        if let data = posterData, let img = Self.downsample(data, maxPixels: 600) {
            Image(uiImage: img)
                .resizable()
                .aspectRatio(contentMode: .fill)
        } else {
            placeholderPoster
        }
    }

    /// Decode a JPEG/PNG at reduced resolution using CGImageSource thumbnail
    /// mode — this caps the uncompressed bitmap at ~1 MB regardless of
    /// source size, preventing OOM in widget-extension memory budget when
    /// the poster URL resolves to a 2–4 MB high-res image.
    private static func downsample(_ data: Data, maxPixels: Int) -> UIImage? {
        let options = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, options) else { return nil }
        let thumbOptions: [CFString: Any] = [
            kCGImageSourceThumbnailMaxPixelSize: maxPixels,
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
        ]
        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbOptions as CFDictionary) else { return nil }
        return UIImage(cgImage: cgImage)
    }

    private var placeholderPoster: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color(red: 0.14, green: 0.04, blue: 0.09),
                    Color(red: 0.06, green: 0.02, blue: 0.04),
                    .black,
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            RadialGradient(
                colors: [FilmXBrand.gold.opacity(0.42), .clear],
                center: UnitPoint(x: 0.7, y: 0.2),
                startRadius: 6,
                endRadius: 140
            )
            RadialGradient(
                colors: [Color(red: 0.58, green: 0.09, blue: 0.22).opacity(0.55), .clear],
                center: UnitPoint(x: 0.2, y: 0.9),
                startRadius: 8,
                endRadius: 160
            )
            // Centered play glyph so the placeholder reads as "video".
            Image(systemName: "play.rectangle.fill")
                .font(.system(size: 34, weight: .bold))
                .foregroundStyle(FilmXBrand.gold.opacity(0.9))
                .shadow(color: .black.opacity(0.4), radius: 4, y: 2)
        }
    }

    // MARK: - Right: content column

    @ViewBuilder private var contentColumn: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Top badge — gold uppercase label.
            HStack(spacing: 5) {
                Image(systemName: topBadgeIcon)
                    .font(.system(size: 10, weight: .bold))
                Text(topBadgeText)
                    .font(.system(size: 10, weight: .heavy))
                    .tracking(0.7)
                    .lineLimit(1)
            }
            .foregroundStyle(FilmXBrand.gold)

            Spacer(minLength: 4)

            // Title — max 2 lines; shrinks if long.
            Text(title)
                .font(.system(size: 16, weight: .bold))
                .foregroundStyle(.white)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
                .minimumScaleFactor(0.85)

            // Subtitle — episode marker / helper text.
            Text(subtitle)
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(.white.opacity(0.75))
                .lineLimit(1)
                .padding(.top, 2)

            Spacer(minLength: 6)

            continueButton
        }
        .padding(.vertical, 12)
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(
            // Subtle dark overlay so even if the poster leaks a pixel
            // under this column, the text stays readable.
            LinearGradient(
                colors: [.black.opacity(0.75), .black.opacity(0.95)],
                startPoint: .leading,
                endPoint: .trailing
            )
        )
        .layoutPriority(0.55)
    }

    private var continueButton: some View {
        HStack(spacing: 6) {
            Image(systemName: "play.fill")
                .font(.system(size: 10, weight: .bold))
            Text(ctaLabel)
                .font(.system(size: 12, weight: .bold))
                .lineLimit(1)
        }
        .foregroundStyle(.black)
        .padding(.vertical, 7)
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity)
        .background(FilmXBrand.gold)
        .clipShape(Capsule())
    }
}
