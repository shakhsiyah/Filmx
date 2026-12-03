# FilmX Live Activity — Xcode wiring (one-time, ~10 min)

All Swift source and plist files are already on disk. The only thing missing is
the **Widget Extension target in Xcode** — which requires GUI clicks that can't
be scripted safely. Do this once, commit the resulting `project.pbxproj`, and
every future `eas build` picks it up automatically.

## 1. Open the workspace (not the project)

```bash
open ios/OriginMax.xcworkspace
```

## 2. Add a Widget Extension target

1. In Xcode: **File → New → Target…**
2. Select **Widget Extension** (iOS section). Click **Next**.
3. Fill in:
   - **Product Name**: `FilmXLiveActivity`
   - **Team**: your existing team (Shamsul Islam — D5HQW35AHV)
   - **Include Live Activity**: ✅ **CHECKED**
   - **Include Configuration App Intent**: UNCHECKED
   - **Language**: Swift
4. Click **Finish**. When prompted "Activate FilmXLiveActivity scheme?", click **Activate**.

Xcode creates a new `FilmXLiveActivity` folder with boilerplate.

## 3. Delete the boilerplate, point to our files

1. In the Project Navigator, expand the new **FilmXLiveActivity** group.
2. **Delete** every file Xcode generated: `FilmXLiveActivityBundle.swift`,
   `FilmXLiveActivityLiveActivity.swift`, `FilmXLiveActivity.swift`,
   `AppIntent.swift`, `FilmXLiveActivityControl.swift`, `Assets.xcassets`.
   When asked, choose **Move to Trash** (NOT remove reference).
3. The `Info.plist` Xcode created can also be deleted — we have our own.

## 4. Add OUR source files to the extension target

Right-click the empty `FilmXLiveActivity` group → **Add Files to "OriginMax"…**
and add these (from `ios/FilmXLiveActivity/`):

- `FilmXLiveActivityBundle.swift`
- `FilmXPlaybackLiveActivity.swift`
- `Info.plist`
- `FilmXLiveActivity.entitlements`
- The entire `AppIntents/` folder
- The entire `Shared/` folder

In the dialog:
- ✅ **Copy items if needed** — UNCHECK (files are already in place)
- ✅ **Create groups**
- **Add to targets**: ONLY check **FilmXLiveActivity**

## 5. Share the two files between both targets

The `Shared/` folder contains code the main app and the extension BOTH use.
Select each shared file in turn, open the **File Inspector** (⌥⌘1), and in the
**Target Membership** section tick **BOTH**:

- `Shared/PlaybackAttributes.swift` → ✅ OriginMax ✅ FilmXLiveActivity
- `Shared/SharedCommandQueue.swift` → ✅ OriginMax ✅ FilmXLiveActivity

## 6. Point the extension at our Info.plist and entitlements

1. Select the project → **FilmXLiveActivity** target → **Build Settings**.
2. Search `INFOPLIST_FILE` — set it to `FilmXLiveActivity/Info.plist`.
3. Search `CODE_SIGN_ENTITLEMENTS` — set it to
   `FilmXLiveActivity/FilmXLiveActivity.entitlements`.
4. Search `IPHONEOS_DEPLOYMENT_TARGET` — set to **16.1** (minimum for ActivityKit).
5. Search `SWIFT_VERSION` — confirm **5.0** or later.

## 7. Add the App Group capability to BOTH targets

For each of these two targets — **OriginMax** AND **FilmXLiveActivity**:

1. Open target → **Signing & Capabilities** tab.
2. Click **+ Capability** → **App Groups**.
3. Click the **+** at the bottom of the App Groups list.
4. Enter `group.com.originmax1.app` and press return.
5. The checkbox next to the group should auto-tick.

> If Xcode warns about provisioning, click **Try Again** — it needs to register
> the App Group with the developer portal. This takes a few seconds and happens
> automatically with Automatic Signing.

## 8. Embed the extension in the main app

1. Select the project → **OriginMax** target → **General** tab.
2. Scroll to **Frameworks, Libraries, and Embedded Content**.
3. If `FilmXLiveActivity.appex` isn't listed, click **+**, choose it, and set
   **Embed** to **Embed & Sign**.

## 9. Add the local Expo module

In `Podfile`, after the `use_expo_modules!` line, Expo already auto-discovers
local modules in `modules/` — nothing to add here. Confirm the module compiles:

```bash
cd ios && pod install && cd ..
```

Look for `ExpoLiveActivityModule` in the install output.

## 10. Build + verify

```bash
# Local dev build to confirm everything wires up
npx expo run:ios --device

# When ready for TestFlight:
eas build --profile production --platform ios --auto-submit
```

On a physical device (ActivityKit does not run in the simulator reliably), open
the player — the Live Activity should appear in the Dynamic Island. Lock the
phone and it appears on the lock screen too.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "No such module 'ActivityKit'" | Deployment target < 16.1 on the extension — bump it in Build Settings |
| `ExpoLiveActivityModule` not found at runtime | `cd ios && pod install`, then clean build (Shift⌘K) |
| Widget shows "placeholder" squares | App Group mismatched between the two entitlements files, or Shared files not added to both targets |
| Activity starts but buttons do nothing | Deployment target < 17.0 on the extension (LiveActivityIntent is 17+) — the fallback opens the app via deep link instead |
| Build fails on EAS with code-signing error | New App Group needs to be registered: `eas credentials` → iOS → App Groups → Sync |

## What this gives you after step 10

- Dynamic Island compact (poster + remaining time)
- Dynamic Island minimal (poster circle)
- Dynamic Island expanded (full poster + title + episode + progress + controls)
- Lock-screen banner (DramaBox-style layout, gold accent, pause/next buttons)
- Pause/resume + next-episode controls that drive the real player (via the App Group command queue)
- Automatic pause when phone locks + app backgrounds (requirement #11)
- Activity persists while paused (requirement #12)
- Activity ends when player closes or episode finishes (requirement #14)
