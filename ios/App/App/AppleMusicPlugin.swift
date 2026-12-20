import Foundation
import UIKit
import MediaPlayer
import AVFoundation
import Capacitor

/// The iPhone's own music library — the songs synced to it from a Mac — as a
/// source for the Jukebox, the way Marvis and every other third-party player
/// reads it (James, 2026-09-10: "I always transfer my music from my Mac to
/// iPhone").
///
/// ⚠️ WHY THIS IS NOT JUST ANOTHER FOLDER. Synced songs live in the Music app's
/// library, not in Files: no folder picker and no `readdir` can see them. The
/// only door is `MediaPlayer` — `MPMediaLibrary` for permission, `MPMediaQuery`
/// for the songs — and it hands over METADATA, not files. So the library is
/// built from the tags iOS already holds (no file is read to index it), and
/// artwork comes from `MPMediaItemArtwork`.
///
/// ⚠️ AND PLAYBACK NEEDS A COPY. A song's `assetURL` is an `ipod-library://`
/// URL, which only AVFoundation can open — WKWebView's `<audio>` cannot. So
/// `prepare` exports the song once, on first play, into a size-capped cache in
/// Library/Caches, and the web player streams that file through Capacitor's
/// local server exactly like any other track, range reads included. The export
/// is a PASSTHROUGH remux wherever the container allows (no re-encode, a
/// fraction of a second); only a source that cannot be remuxed is re-encoded
/// to AAC, as a fallback.
///
/// ⚠️ WHAT CAN NEVER WORK, AND IS SAID RATHER THAN HIDDEN. An Apple Music
/// subscription download is DRM-protected (`hasProtectedAsset`), and a
/// cloud-only song has no local file (`isCloudItem`); iOS gives neither an
/// `assetURL`, to this app or any other third-party player. They are counted
/// and reported by `songs`, never silently dropped.
@objc(AppleMusicPlugin)
public class AppleMusicPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppleMusicPlugin"
    public let jsName = "JukeboxAppleMusic"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "songs", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "modified", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "artwork", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "prepare", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "lyrics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "lyricsKinds", returnType: CAPPluginReturnPromise)
    ]

    /// The cache's ceiling. Played songs are copies, and a whole library played
    /// through would otherwise duplicate itself onto the phone. Least recently
    /// played goes first; iOS may also purge Caches under storage pressure,
    /// which costs nothing but a re-export.
    private static let cacheLimit: Int64 = 2 * 1024 * 1024 * 1024

    /// Serialises the cache and the waiting list. A song asked for twice while
    /// its export runs — the player and the next-track prefetch — is exported ONCE.
    private let exportQueue = DispatchQueue(label: "uk.co.unisim.jukebox.appleMusic")
    private var waiting: [String: [CAPPluginCall]] = [:]

    // MARK: - Permission

    @objc func status(_ call: CAPPluginCall) {
        call.resolve(["status": Self.name(of: MPMediaLibrary.authorizationStatus())])
    }

    /// Shows the system prompt the first time; after that iOS answers from the
    /// stored choice without asking again (a refusal is changed in Settings).
    @objc func requestAccess(_ call: CAPPluginCall) {
        MPMediaLibrary.requestAuthorization { status in
            call.resolve(["status": Self.name(of: status)])
        }
    }

    /// When the Music library last changed (a sync from the Mac, an album
    /// downloaded or removed), in milliseconds. Jukebox compares it with when
    /// it last read the library and reads it again if it is newer (James,
    /// 2026-12-20: refresh by itself whenever the iPhone's Music library
    /// changes; a re-synced album had new persistent IDs and would not play).
    /// No access, no answer: nothing to compare.
    @objc func modified(_ call: CAPPluginCall) {
        guard MPMediaLibrary.authorizationStatus() == .authorized else {
            call.resolve([:])
            return
        }
        let at = MPMediaLibrary.default().lastModifiedDate
        call.resolve(["at": Int64(at.timeIntervalSince1970 * 1000)])
    }

    private static func name(of status: MPMediaLibraryAuthorizationStatus) -> String {
        switch status {
        case .authorized: return "authorized"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "notDetermined"
        @unknown default: return "denied"
        }
    }

    // MARK: - The songs

    /// Every song this app can actually play, with its tags, plus how many were
    /// left out and why.
    @objc func songs(_ call: CAPPluginCall) {
        guard MPMediaLibrary.authorizationStatus() == .authorized else {
            call.reject("Universal Jukebox has not been allowed to read the Music library.", "NOT_AUTHORIZED")
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            let items = MPMediaQuery.songs().items ?? []
            var songs: [[String: Any]] = []
            var cloudOnly = 0
            var protected = 0
            for item in items {
                if item.isCloudItem { cloudOnly += 1; continue }
                guard let url = item.assetURL, !item.hasProtectedAsset else { protected += 1; continue }
                var song: [String: Any] = [
                    // ⚠️ Strings, not numbers: a persistent ID is a UInt64 and
                    // JavaScript's numbers lose precision above 2^53.
                    "id": String(item.persistentID),
                    "albumId": String(item.albumPersistentID),
                    "title": item.title ?? "",
                    "duration": item.playbackDuration,
                    "ext": url.pathExtension.lowercased(),
                    // Stable across launches, and part of the track's key.
                    "added": Int64(item.dateAdded.timeIntervalSince1970 * 1000)
                ]
                if let v = item.artist, !v.isEmpty { song["artist"] = v }
                if let v = item.albumArtist, !v.isEmpty { song["albumArtist"] = v }
                if let v = item.albumTitle, !v.isEmpty { song["album"] = v }
                if let v = item.genre, !v.isEmpty { song["genre"] = v }
                if item.albumTrackNumber > 0 { song["trackNo"] = item.albumTrackNumber }
                if item.discNumber > 0 { song["discNo"] = item.discNumber }
                if let year = Self.year(of: item) { song["year"] = year }
                songs.append(song)
            }
            call.resolve([
                "songs": songs,
                "total": items.count,
                "cloudOnly": cloudOnly,
                "protected": protected
            ])
        }
    }

    /// `releaseDate` where iOS has one; a file synced from a Mac usually carries
    /// only the plain year, under a key the SDK does not name but does answer.
    private static func year(of item: MPMediaItem) -> Int? {
        if let date = item.releaseDate {
            let year = Calendar(identifier: .gregorian).component(.year, from: date)
            if year > 0 { return year }
        }
        if let n = item.value(forProperty: "year") as? NSNumber, n.intValue > 0 { return n.intValue }
        return nil
    }

    /// One album's cover as a JPEG, or `{}` when it has none.
    @objc func artwork(_ call: CAPPluginCall) {
        guard let idString = call.getString("albumId"), let id = UInt64(idString) else {
            call.reject("No album was named.", "NO_ALBUM")
            return
        }
        let side = CGFloat(call.getInt("size") ?? 512)
        DispatchQueue.global(qos: .utility).async {
            let query = MPMediaQuery.songs()
            query.addFilterPredicate(MPMediaPropertyPredicate(
                value: NSNumber(value: id), forProperty: MPMediaItemPropertyAlbumPersistentID))
            let artwork = query.items?.lazy.compactMap { $0.artwork }.first
            guard let image = artwork?.image(at: CGSize(width: side, height: side)),
                  let data = image.jpegData(compressionQuality: 0.85) else {
                call.resolve([:])
                return
            }
            call.resolve(["mime": "image/jpeg", "data": data.base64EncodedString()])
        }
    }

    // MARK: - Playback: export on first play

    /// A playable copy of one song: `{ uri, size }`, where `uri` is a `file://`
    /// URL `Capacitor.convertFileSrc` can serve with range reads.
    @objc func prepare(_ call: CAPPluginCall) {
        guard let key = call.getString("id"), let id = UInt64(key) else {
            call.reject("No song was named.", "NO_SONG")
            return
        }
        exportQueue.async {
            if self.waiting[key] != nil {
                self.waiting[key]?.append(call)
                return
            }
            if let hit = Self.cached(key) {
                Self.touch(hit)
                call.resolve(Self.answer(hit))
                return
            }
            self.waiting[key] = [call]
            let began = Date()
            CommandLog.note("music copy \(key) start")
            self.export(id: id, key: key) { result in
                let ms = Int(Date().timeIntervalSince(began) * 1000)
                switch result {
                case .success: CommandLog.note("music copy \(key) done \(ms)ms")
                case .failure(let error): CommandLog.note("music copy \(key) FAILED \(ms)ms \(error.localizedDescription)")
                }
                self.exportQueue.async {
                    let calls = self.waiting.removeValue(forKey: key) ?? []
                    for waiting in calls {
                        switch result {
                        case .success(let url): waiting.resolve(Self.answer(url))
                        case .failure(let error): waiting.reject(error.localizedDescription, "UNPLAYABLE", error)
                        }
                    }
                }
            }
        }
    }

    /// The song's lyrics as the Music library holds them — the text Apple
    /// Music shows. ⚠️ Read HERE, not from the copy `prepare` makes: an MP3 is
    /// remuxed into QuickTime and comes out with no tags at all (checked on
    /// iPhone JPM, 2026-10-12: no udta, not even the title), so its embedded
    /// lyrics never reached the page. Resolves `{}` when it has none.
    @objc func lyrics(_ call: CAPPluginCall) {
        guard let key = call.getString("id"), let id = UInt64(key) else {
            call.reject("No song was named.", "NO_SONG")
            return
        }
        // The background pass over every song (`lib/lyricsPresence.ts`) asks
        // quietly: a line per song filled the playback log so fast it wiped
        // itself every few minutes (2026-12-12). Only a song being played logs.
        let quiet = call.getBool("quiet") ?? false
        DispatchQueue.global(qos: quiet ? .utility : .userInitiated).async {
            let began = Date()
            defer {
                let ms = Int(Date().timeIntervalSince(began) * 1000)
                if ms > 400 { CommandLog.note("music lyrics \(key) slow \(ms)ms") }
            }
            let query = MPMediaQuery.songs()
            query.addFilterPredicate(MPMediaPropertyPredicate(
                value: NSNumber(value: id), forProperty: MPMediaItemPropertyPersistentID))
            guard let item = query.items?.first else {
                NSLog("[jukebox:native] lyrics id=%@ not in the library", key)
                if !quiet { CommandLog.note("music lyrics \(key) not in the library") }
                call.resolve(["from": "missing"])
                return
            }
            // ⚠️ EVERY PLACE, AND THE TIMED SHEET WINS. `MPMediaItem.lyrics` is
            // often empty for a song that has them (a long-standing iOS quirk),
            // so the song's own file in the library is read too: `AVAsset.lyrics`,
            // then every metadata format it carries, for an ID3 USLT frame (MP3),
            // an iTunes ©lyr atom (M4A) or a TXXX "SYNCEDLYRICS" / "LYRICS" /
            // "UNSYNCEDLYRICS" frame. A tagger that fetches timed lyrics often
            // leaves the plain sheet beside them, and the first one found was
            // returned, so the words never followed the song and the lyrics round
            // the record (timed only) never showed (James, 2026-12-12: "My lyrics
            // don't seem to be showing since I resynced my music library"). The
            // web reader has always kept the timed one (`preferLyrics`, tags.ts).
            let (candidates, seen, ext, hasAsset) = Self.lyricCandidates(item)
            if !hasAsset && candidates.isEmpty {
                NSLog("[jukebox:native] lyrics id=%@ none (no asset URL; protected=%d)", key, item.hasProtectedAsset ? 1 : 0)
                if !quiet { CommandLog.note("music lyrics \(key) none (no asset URL)") }
                call.resolve(["from": "no-asset"])
                return
            }
            if let best = candidates.first(where: { Self.looksTimed($0.text) }) ?? candidates.first {
                NSLog("[jukebox:native] lyrics id=%@ from=%@ chars=%d timed=%d of=%d", key, best.from, best.text.count, Self.looksTimed(best.text) ? 1 : 0, candidates.count)
                // Into the playback log too, which can be read off a locked phone
                // (2026-12-12, lyrics missing after a library resync): every sheet
                // found, whether it is timed, and how it starts.
                let all = candidates.map { "\($0.from)[\($0.text.count)\(Self.looksTimed($0.text) ? " timed" : "")]" }.joined(separator: " ")
                let start = String(best.text.prefix(48)).replacingOccurrences(of: "\n", with: "⏎")
                if !quiet { CommandLog.note("music lyrics \(key) picked \(best.from) \(all) “\(start)”") }
                call.resolve(["text": best.text, "from": best.from])
                return
            }
            NSLog("[jukebox:native] lyrics id=%@ none (ext=%@ formats=%@)", key, ext, seen.joined(separator: ","))
            if !quiet { CommandLog.note("music lyrics \(key) none ext=\(ext) formats=\(seen.joined(separator: ","))") }
            call.resolve(["from": "none", "formats": seen.joined(separator: ",")])
        }
    }

    /// Every lyric sheet the library holds for a song: the item's, the asset's,
    /// and each metadata format's (USLT, SYLT as LRC, ©lyr, TXXX). Shared by
    /// `lyrics` (one song, the text) and `lyricsKinds` (many songs, timed or not).
    private static func lyricCandidates(_ item: MPMediaItem) -> (candidates: [(text: String, from: String)], seen: [String], ext: String, hasAsset: Bool) {
        var candidates: [(text: String, from: String)] = []
        if let text = Self.nonEmpty(item.lyrics) { candidates.append((text, "item")) }
        var seen: [String] = []
        var ext = ""
        let hasAsset = item.assetURL != nil
        if let url = item.assetURL {
            ext = url.pathExtension
            let asset = AVURLAsset(url: url)
            if let text = Self.nonEmpty(asset.lyrics) { candidates.append((text, "asset")) }
            let lyricIds: Set<AVMetadataIdentifier> = [.id3MetadataUnsynchronizedLyric, .iTunesMetadataLyrics]
            for format in asset.availableMetadataFormats {
                let items = asset.metadata(forFormat: format)
                seen.append("\(format.rawValue):\(items.count)")
                for meta in items {
                    // ⚠️ SYLT IS BINARY: no string value, its timed lines are in
                    // `dataValue`. LRCGET writes the timed sheet there and an
                    // untimed copy in USLT; reading USLT alone showed James's
                    // songs untimed (2026-12-12: 2,068 of his 3,845 MP3s carry
                    // SYLT, "I'm almost certain they were [timed] before").
                    if meta.identifier == .id3MetadataSynchronizedLyric {
                        if let data = meta.dataValue, let lrc = Self.lrcFromSYLT(data) {
                            candidates.append((lrc, "\(format.rawValue):SYLT"))
                        }
                        continue
                    }
                    guard let text = Self.nonEmpty(meta.stringValue) else { continue }
                    if meta.identifier.map(lyricIds.contains) == true {
                        candidates.append((text, format.rawValue))
                    } else if meta.identifier == .id3MetadataUserText, Self.isLyricKey(Self.userTextDescription(meta)) {
                        candidates.append((text, "\(format.rawValue):TXXX"))
                    }
                }
            }
        }
        return (candidates, seen, ext, hasAsset)
    }

    /// Timed or plain or none for many songs at once, for the lyric marks on the
    /// lists (James, 2026-12-12: "an icon difference for lyrics untimed and
    /// lyrics timed in the song list"). One bridge call per batch: asking one
    /// song at a time from the page, 16 a second, made a swipe lag behind
    /// (2026-12-12), and slowed down it would take hours for a big library.
    /// Resolves `{ kinds: { id: "timed" | "plain" | "none" | "missing" } }`.
    @objc func lyricsKinds(_ call: CAPPluginCall) {
        let ids = (call.getArray("ids") as? [String]) ?? []
        DispatchQueue.global(qos: .utility).async {
            var wanted = Set<UInt64>()
            for key in ids { if let id = UInt64(key) { wanted.insert(id) } }
            var byId: [UInt64: MPMediaItem] = [:]
            for item in MPMediaQuery.songs().items ?? [] where wanted.contains(item.persistentID) {
                byId[item.persistentID] = item
            }
            var kinds: [String: String] = [:]
            for key in ids {
                guard let id = UInt64(key), let item = byId[id] else { kinds[key] = "missing"; continue }
                let (candidates, _, _, _) = Self.lyricCandidates(item)
                if candidates.contains(where: { Self.isTimedSheet($0.text) }) { kinds[key] = "timed" }
                else if !candidates.isEmpty { kinds[key] = "plain" }
                else { kinds[key] = "none" }
            }
            call.resolve(["kinds": kinds])
        }
    }

    /// Timed enough to follow: two or more timed lines, and most of the lines —
    /// the rules `parseLyrics` in src/lib/lyrics.ts uses for `synced`.
    private static func isTimedSheet(_ text: String) -> Bool {
        var timed = 0
        var content = 0
        for raw in text.split(omittingEmptySubsequences: true, whereSeparator: { $0 == "\n" || $0 == "\r" }) {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.isEmpty { continue }
            if line.range(of: #"^\[\d{1,3}:\d{2}"#, options: .regularExpression) != nil { timed += 1; content += 1 }
            else if line.range(of: #"^\[[A-Za-z]{1,8}:[^\]]*\]$"#, options: .regularExpression) == nil { content += 1 }
        }
        return timed >= 2 && Double(timed) >= Double(content) * 0.5
    }

    /// An ID3 SYLT frame's body as LRC text, "[mm:ss.xx]line" per entry; nil when
    /// it holds no millisecond-timed lines. The body: encoding (0 Latin-1, 1 UTF-16
    /// with BOM, 2 UTF-16BE, 3 UTF-8), language (3), timestamp format (2 = ms),
    /// content type, a descriptor, then text + a 4-byte big-endian time, repeated.
    /// `syltToLrc` in src/lib/tags.ts reads the same frame from a file.
    static func lrcFromSYLT(_ d: Data) -> String? {
        let b = [UInt8](d)
        guard b.count > 6, b[4] == 2 else { return nil }
        let enc = b[0]
        let wide = enc == 1 || enc == 2
        var i = 6
        func readText() -> String? {
            let start = i
            if wide {
                while i + 1 < b.count && !(b[i] == 0 && b[i + 1] == 0 && (i - start) % 2 == 0) { i += 1 }
                guard i + 1 < b.count else { return nil }
                let raw = Data(b[start..<i]); i += 2
                if raw.isEmpty { return "" }
                return String(data: raw, encoding: enc == 1 ? .utf16 : .utf16BigEndian)
            }
            while i < b.count && b[i] != 0 { i += 1 }
            guard i < b.count else { return nil }
            let raw = Data(b[start..<i]); i += 1
            return String(data: raw, encoding: enc == 3 ? .utf8 : .isoLatin1)
        }
        guard readText() != nil else { return nil }
        var lines: [String] = []
        while i < b.count {
            guard let text = readText(), i + 4 <= b.count else { break }
            let ms = (Int(b[i]) << 24) | (Int(b[i + 1]) << 16) | (Int(b[i + 2]) << 8) | Int(b[i + 3])
            i += 4
            let clean = text.trimmingCharacters(in: CharacterSet(charactersIn: "\r\n"))
            lines.append(String(format: "[%02d:%02d.%02d]", ms / 60000, (ms / 1000) % 60, (ms % 1000) / 10) + clean)
        }
        return lines.isEmpty ? nil : lines.joined(separator: "\n")
    }

    /// A `[mm:ss` at the start of any line: an LRC sheet, timed. The same test as
    /// `LOOKS_SYNCED` in src/lib/tags.ts.
    private static func looksTimed(_ text: String) -> Bool {
        text.range(of: #"(?m)^\s*\[\d{1,3}:\d{2}"#, options: .regularExpression) != nil
    }

    /// The description of an ID3 TXXX frame ("SYNCEDLYRICS", …), wherever this
    /// iOS keeps it on the item.
    private static func userTextDescription(_ meta: AVMetadataItem) -> String {
        if let info = meta.extraAttributes?[.info] as? String { return info }
        if let key = meta.key as? String { return key }
        return ""
    }

    /// LYRICS, UNSYNCEDLYRICS, SYNCEDLYRICS, any case or spacing; never LYRICIST
    /// (a songwriter's name). `LYRIC_KEYS` in src/lib/tags.ts.
    private static func isLyricKey(_ key: String) -> Bool {
        let k = key.uppercased().replacingOccurrences(of: #"[\s_-]+"#, with: "", options: .regularExpression)
        return k == "LYRICS" || k == "UNSYNCEDLYRICS" || k == "SYNCEDLYRICS"
    }

    private static func nonEmpty(_ text: String?) -> String? {
        guard let text = text, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        return text
    }

    private func export(id: UInt64, key: String, done: @escaping (Result<URL, Error>) -> Void) {
        let query = MPMediaQuery.songs()
        query.addFilterPredicate(MPMediaPropertyPredicate(
            value: NSNumber(value: id), forProperty: MPMediaItemPropertyPersistentID))
        guard let item = query.items?.first, let source = item.assetURL, !item.hasProtectedAsset else {
            done(.failure(Self.failure(
                "That song is no longer in the Music library on this iPhone, or it is protected and cannot be played by other apps.")))
            return
        }
        let asset = AVURLAsset(url: source)
        let sourceExt = source.pathExtension.lowercased()
        attempt(asset: asset, preset: AVAssetExportPresetPassthrough, sourceExt: sourceExt, key: key) { first in
            if case .success = first { done(first); return }
            // Only a source no container here can take as-is gets re-encoded.
            self.attempt(asset: asset, preset: AVAssetExportPresetAppleM4A, sourceExt: "m4a", key: key, done: done)
        }
    }

    private func attempt(asset: AVURLAsset, preset: String, sourceExt: String, key: String,
                         done: @escaping (Result<URL, Error>) -> Void) {
        guard let session = AVAssetExportSession(asset: asset, presetName: preset) else {
            done(.failure(Self.failure("That song could not be prepared for playback.")))
            return
        }
        guard let type = Self.preferredTypes(for: sourceExt).first(where: { session.supportedFileTypes.contains($0) }) else {
            done(.failure(Self.failure("That song's format cannot be copied for playback.")))
            return
        }
        let fm = FileManager.default
        let finalURL = Self.cacheDir().appendingPathComponent(key).appendingPathExtension(Self.ext(for: type))
        // ⚠️ Exported into a scratch folder and MOVED into place, so an export
        // interrupted halfway (the app suspended, the phone full) can never
        // leave a truncated file in the cache under the name `cached` trusts.
        let scratch = Self.cacheDir().appendingPathComponent("partial", isDirectory: true)
        try? fm.createDirectory(at: scratch, withIntermediateDirectories: true)
        let partial = scratch.appendingPathComponent(finalURL.lastPathComponent)
        try? fm.removeItem(at: partial)

        session.outputURL = partial
        session.outputFileType = type
        session.metadata = asset.metadata
        session.exportAsynchronously {
            guard session.status == .completed else {
                NSLog("[jukebox:native] export failed key=%@ preset=%@ type=%@ status=%d error=%@",
                      key, preset, type.rawValue, session.status.rawValue, Self.describe(session.error))
                try? fm.removeItem(at: partial)
                done(.failure(session.error ?? Self.failure("That song could not be prepared for playback.")))
                return
            }
            do {
                try? fm.removeItem(at: finalURL)
                try fm.moveItem(at: partial, to: finalURL)
                Self.evict(keeping: finalURL)
                done(.success(finalURL))
            } catch {
                done(.failure(error))
            }
        }
    }

    /// Containers to try, best first, for a source of this kind. The first one
    /// the export session says it can write is used.
    private static func preferredTypes(for ext: String) -> [AVFileType] {
        switch ext {
        case "wav", "wave": return [.wav, .aiff, .m4a]
        case "aif", "aiff": return [.aiff, .wav, .m4a]
        case "caf": return [.caf, .m4a]
        // MP3 cannot be remuxed into M4A; QuickTime takes its packets as-is,
        // and WebKit plays the result.
        case "mp3": return [.mov, .m4a]
        default: return [.m4a, .mp4, .mov]
        }
    }

    private static func ext(for type: AVFileType) -> String {
        switch type {
        case .wav: return "wav"
        case .aiff: return "aiff"
        case .caf: return "caf"
        case .mov: return "mov"
        case .mp4: return "mp4"
        default: return "m4a"
        }
    }

    // MARK: - The cache

    private static func cacheDir() -> URL {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        let dir = base.appendingPathComponent("jukebox-music-library", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private static let cachedExts = ["m4a", "mov", "mp4", "wav", "aiff", "caf"]

    private static func cached(_ key: String) -> URL? {
        let dir = cacheDir()
        for ext in cachedExts {
            let url = dir.appendingPathComponent(key).appendingPathExtension(ext)
            if FileManager.default.fileExists(atPath: url.path) { return url }
        }
        return nil
    }

    /// Marks a cached song as just played, so eviction takes older ones first.
    private static func touch(_ url: URL) {
        try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: url.path)
    }

    private static func answer(_ url: URL) -> [String: Any] {
        let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        return ["uri": url.absoluteString, "size": size]
    }

    /// Least recently played first, until the cache is under its ceiling. The
    /// file just exported is never the one removed — it is about to be played.
    private static func evict(keeping: URL) {
        let fm = FileManager.default
        let keys: [URLResourceKey] = [.fileSizeKey, .contentModificationDateKey, .isDirectoryKey]
        guard let files = try? fm.contentsOfDirectory(at: cacheDir(), includingPropertiesForKeys: keys) else { return }
        var entries: [(url: URL, size: Int64, date: Date)] = files.compactMap { url in
            guard let v = try? url.resourceValues(forKeys: Set(keys)), v.isDirectory != true else { return nil }
            return (url, Int64(v.fileSize ?? 0), v.contentModificationDate ?? .distantPast)
        }
        var total = entries.reduce(Int64(0)) { $0 + $1.size }
        guard total > cacheLimit else { return }
        entries.sort { $0.date < $1.date }
        for entry in entries {
            if total <= cacheLimit { break }
            if entry.url == keeping { continue }
            if (try? fm.removeItem(at: entry.url)) != nil { total -= entry.size }
        }
    }

    /// An error with its whole underlying chain — AVFoundation's own message is
    /// only ever "The operation could not be completed".
    private static func describe(_ error: Error?) -> String {
        var parts: [String] = []
        var next = error as NSError?
        while let e = next {
            parts.append("\(e.domain) \(e.code) \(e.localizedDescription) \(e.localizedFailureReason ?? "")")
            next = e.userInfo[NSUnderlyingErrorKey] as? NSError
        }
        return parts.isEmpty ? "none" : parts.joined(separator: " <- ")
    }

    private static func failure(_ message: String) -> NSError {
        NSError(domain: "JukeboxAppleMusic", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
    }
}
