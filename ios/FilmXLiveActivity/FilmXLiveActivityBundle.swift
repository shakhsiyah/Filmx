//
//  FilmXLiveActivityBundle.swift
//  FilmXLiveActivity
//
//  Entry point for the Widget Extension. iOS discovers the @main bundle and
//  renders every widget it lists. We only ship the playback Live Activity;
//  the Xcode wizard scaffolds extra control/home-screen widgets which we've
//  removed because FilmX doesn't use them.
//

import WidgetKit
import SwiftUI

@main
struct FilmXLiveActivityBundle: WidgetBundle {
    var body: some Widget {
        FilmXPlaybackLiveActivity()
    }
}
