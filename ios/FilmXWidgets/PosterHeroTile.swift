// Shared single-drama layout for Continue Watching and My List widgets.
// Matches PosterStripTile's compact card style:
//   top:    Origin Max brand mark + section title with chevron (identical header)
//   bottom: portrait poster on the left, title + subtitle + CTA on the right.

import SwiftUI
import UIKit

struct PosterHeroTile: View {
    let posterData: Data?
    let topBadgeIcon: String    // kept for API compatibility, not rendered
    let topBadgeText: String    // e.g. "Continue Watching", "MY LIST"
    let title: String
    let subtitle: String
    /// Call-to-action label on the gold button (e.g. "Continue", "Watch Now").
    let ctaLabel: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            header

            HStack(alignment: .top, spacing: 10) {
                posterImage
                    .frame(width: 72, height: 128)
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .strokeBorder(FilmXBrand.gold.opacity(0.15), lineWidth: 1)
                    )

                infoColumn
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
            .frame(maxHeight: .infinity)
        }
        .padding(10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(Color.black)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .padding(8)
    }

    // MARK: - Header (identical to PosterStripTile)

    private var header: some View {
        HStack(spacing: 6) {
            Image("LogoOriginMax")
                .resizable()
                .scaledToFit()
                .frame(height: 13)
            Spacer()
            Text(topBadgeText)
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(.white)
            Image(systemName: "chevron.right")
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(.white.opacity(0.75))
        }
    }

    // MARK: - Poster

    @ViewBuilder private var posterImage: some View {
        if let data = posterData, let img = Self.downsample(data, maxPixels: 400) {
            Image(uiImage: img)
                .resizable()
                .aspectRatio(contentMode: .fill)
        } else {
            placeholderPoster
        }
    }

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

    private var placeholderPoster: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color(red: 0.14, green: 0.04, blue: 0.09),
                    .black,
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            Image(systemName: "play.fill")
                .font(.system(size: 18, weight: .bold))
                .foregroundStyle(FilmXBrand.gold.opacity(0.7))
        }
    }

    // MARK: - Info column

    private var infoColumn: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title)
                .font(.system(size: 14, weight: .bold))
                .foregroundStyle(.white)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
                .minimumScaleFactor(0.85)

            Text(subtitle)
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(.white.opacity(0.65))
                .lineLimit(1)
                .padding(.top, 4)

            Spacer(minLength: 6)

            continueButton
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var continueButton: some View {
        HStack(spacing: 5) {
            Image(systemName: "play.fill")
                .font(.system(size: 9, weight: .bold))
            Text(ctaLabel)
                .font(.system(size: 11, weight: .bold))
                .lineLimit(1)
        }
        .foregroundStyle(.black)
        .padding(.vertical, 7)
        .padding(.horizontal, 10)
        .frame(maxWidth: .infinity)
        .background(FilmXBrand.gold)
        .clipShape(Capsule())
    }
}
