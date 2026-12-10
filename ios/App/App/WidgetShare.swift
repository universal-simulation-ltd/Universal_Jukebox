import Foundation
import UIKit
import Security
import WidgetKit

/// What the "Resume listening" widget shows (`ios/App/JukeboxWidget/`): the
/// last song this app put on the lock screen, its album, and the record on
/// the machine that played it — the same picture as the lock screen's
/// (`src/lib/lockArt.ts`).
///
/// Written from `NowPlayingPlugin.show`, which the page calls once per track
/// change, so nothing on the web side knows the widget exists.
///
/// ⚠️ THROUGH THE KEYCHAIN, NOT AN APP GROUP. The widget runs in its own
/// process, and an App Group is the usual way to hand it data — but a NEW App
/// Group cannot be registered from the command line: `xcodebuild
/// -allowProvisioningUpdates` with the ASC API key answers "Authentication
/// failed: … bearer token" (handover 2026-09-29, again 2026-11-01). A keychain
/// access group under the team prefix needs no portal change at all, because
/// every team profile already allows `ZH9C5TS86A.*`. So one keychain item holds
/// the song and a small JPEG, readable by both targets
/// (`keychain-access-groups` in `App.entitlements` + `JukeboxWidget.entitlements`).
///
/// ⚠️ THE GROUP, SERVICE AND ACCOUNT ARE SHARED with `JukeboxWidget.swift`'s
/// `ResumeStore`, and so are the two JSON shapes (`resume`, `playback`).
/// Change one, change both.
enum WidgetShare {
    /// ⚠️ SECOND in `App.entitlements`' list, never first: the first group is
    /// where the SDK's keychain writes land when they name no group.
    static let accessGroup = "ZH9C5TS86A.uk.co.unisim.jukebox.widget"
    static let service = "uk.co.unisim.jukebox.widget"
    static let account = "resume"

    private static var last: String?

    /// Main thread. The image work and the write go to a background queue.
    /// `tonearm`: the picture is a record (LP or single), so the widget lays
    /// its arm across it while the song plays and lifts it off when paused.
    static func save(title: String, artist: String, album: String, still: UIImage, tonearm: Bool) {
        lastMusic = (title, artist, album, still, tonearm)
        // ⚠️ A podcast on the lock screen keeps the widget too (2026-12-10:
        // the widget went back to the song while an episode played). The page
        // draws a song's picture whenever it loads or redraws one, playing or
        // not, so the song is only remembered here, for `restoreMusic`.
        if JukeboxEngine.shared.podcastMode { return }
        write(title: title, artist: artist, album: album, still: still, tonearm: tonearm, podcast: false)
    }

    // ── Podcasts ────────────────────────────────────────────────────────────
    // (James, 2026-12-05: "The widget needs to be updated for now playing
    // podcasts".) The engine's podcast player reports its episode here, the
    // way the page reports a song: the episode, its show, and its picture once
    // fetched (nil until then: the widget draws its own record). `kind` tells
    // the widget a tap on "Resume listening" means the podcast, not the music.
    // When music takes over again, `restoreMusic` puts the last song back, as
    // the page sends a song only when it changes.

    private static var lastMusic: (String, String, String, UIImage, Bool)?

    /// Main thread.
    static func savePodcast(title: String, show: String, still: UIImage?) {
        write(title: title, artist: show, album: "", still: still, tonearm: false, podcast: true)
    }

    /// Main thread. The music is back on the lock screen: so is it on the widget.
    static func restoreMusic() {
        guard let (title, artist, album, still, tonearm) = lastMusic else { return }
        write(title: title, artist: artist, album: album, still: still, tonearm: tonearm, podcast: false)
    }

    private static func write(title: String, artist: String, album: String, still: UIImage?, tonearm: Bool, podcast: Bool) {
        let key = "\(title)|\(artist)|\(album)|\(tonearm)|\(podcast)|\(still != nil)"
        // A track that is shown twice (the page re-sends on a change-over)
        // would spend a widget reload for nothing.
        if key == last { return }
        last = key
        DispatchQueue.global(qos: .utility).async {
            // The widget draws it at most ~150 pt, and the item is read on
            // every reload: 360 px keeps it to a few tens of KB.
            let sleeve = still.flatMap { scaled($0, to: 360).jpegData(compressionQuality: 0.8)?.base64EncodedString() }
            let saved: [String: Any] = [
                "title": title, "artist": artist, "album": album,
                "at": Date().timeIntervalSince1970,
                "sleeve": sleeve ?? "",
                "tonearm": tonearm,
                "kind": podcast ? "podcast" : "music",
            ]
            guard store(saved, as: account) else { return }
            WidgetCenter.shared.reloadAllTimelines()
        }
    }

    // ── Playing or not ──────────────────────────────────────────────────────
    // While a song plays the widget says "Now playing" with the song's own
    // progress bar (James, 2026-11-02: "when playing could it show that?").
    // `NowPlayingPlugin.update` (the page's player) and
    // `JukeboxEngine.publishNowPlaying` (the native engine) both report here.
    //
    // ⚠️ RELOADS ONLY ON A CHANGE: play ↔ pause, a new length (a new song), or
    // a jump of more than 3 s (a seek). Both callers fire far more often than
    // that, and the widget draws the bar moving on its own from `start` and
    // `duration` (`ProgressView(timerInterval:)`). The widget also stops
    // saying "Now playing" once the song should have ended, so an app that
    // was closed mid-song doesn't leave it claiming to play forever.

    static let playbackAccount = "playback"
    private static var sentPlaying: Bool?
    private static var sentStart: Double = 0
    private static var sentDuration: Double = -1

    /// Main thread.
    static func playback(playing: Bool, elapsed: Double, duration: Double) {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { playback(playing: playing, elapsed: elapsed, duration: duration) }
            return
        }
        let length = duration.isFinite && duration > 0 ? duration : 0
        let start = Date().timeIntervalSince1970 - (elapsed.isFinite ? elapsed : 0)
        if playing == sentPlaying, length == sentDuration, !playing || abs(start - sentStart) <= 3 { return }
        sentPlaying = playing
        sentStart = start
        sentDuration = length
        let item: [String: Any] = ["playing": playing, "start": start, "duration": length]
        DispatchQueue.global(qos: .utility).async {
            if store(item, as: playbackAccount) { WidgetCenter.shared.reloadAllTimelines() }
        }
    }

    /// One JSON item in the shared group, replaced in place.
    private static func store(_ object: [String: Any], as itemAccount: String) -> Bool {
        guard let data = try? JSONSerialization.data(withJSONObject: object) else { return false }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: itemAccount,
            kSecAttrAccessGroup as String: accessGroup,
        ]
        var status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var add = query
            add[kSecValueData as String] = data
            // The Lock Screen widget reloads while the phone is locked.
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(add as CFDictionary, nil)
        }
        if status != errSecSuccess {
            print("[jukebox:native] widget: keychain write (\(itemAccount)) failed, OSStatus \(status)")
            return false
        }
        return true
    }

    private static func scaled(_ image: UIImage, to side: CGFloat) -> UIImage {
        let longest = max(image.size.width, image.size.height)
        guard longest > side else { return image }
        let factor = side / longest
        let size = CGSize(width: image.size.width * factor, height: image.size.height * factor)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
    }
}
