// JukeboxMusicLibrary — the Mac's Music app library, for the desktop app.
//
// James, 2026-12-10: "do the music app support, I will then switch from folder
// library to music library so it always matches what is on my iPhone". The
// iPhone reads its library through MediaPlayer (`ios/App/App/AppleMusicPlugin.swift`);
// macOS has no MediaPlayer library, and its door is Apple's iTunesLibrary
// framework, which only native code can open. So this small program does that
// one job for `electron/musicLibrary.cjs`, which starts it once and keeps it.
//
// Talks JSON, one line each way: `{"id":1,"op":"songs"}` in,
// `{"id":1,"ok":true,"result":…}` out. Two operations:
//
//   songs    every song the Music app lists, with its file's path. Nothing is
//            filtered here: what plays and what does not is decided by
//            `musicLibrary.cjs`, which can look at the files.
//   artwork  one song's picture, as base64, at most `size` pixels on a side.
//
// ⚠️ Reads only. Nothing here can change the Music library.

import AppKit
import Foundation
import iTunesLibrary

var library: ITLibrary?
var itemsById: [String: ITLibMediaItem] = [:]

/// Persistent IDs are UInt64. Sent as DECIMAL STRINGS: JavaScript numbers stop
/// at 2^53, and `songIdOf` in `appleMusic.ts` expects digits.
func idString(_ number: NSNumber) -> String { String(number.uint64Value) }

func open() throws -> ITLibrary {
  // A fresh read every time: "refresh" means what the Music app holds NOW.
  let lib = try ITLibrary(apiVersion: "1.0")
  library = lib
  return lib
}

func songs() throws -> [String: Any] {
  let lib = try open()
  var list: [[String: Any]] = []
  var byId: [String: ITLibMediaItem] = [:]
  for item in lib.allMediaItems where item.mediaKind == .kindSong {
    let id = idString(item.persistentID)
    byId[id] = item
    var song: [String: Any] = [
      "id": id,
      "albumId": idString(item.album.persistentID),
      "title": item.title,
      "duration": Double(item.totalTime) / 1000,
      "added": (item.addedDate?.timeIntervalSince1970 ?? 0) * 1000,
      "cloud": item.isCloud,
      "protected": item.isDRMProtected,
      "kind": item.kind ?? "",
    ]
    if let path = item.location?.path { song["path"] = path }
    if let artist = item.artist?.name, !artist.isEmpty { song["artist"] = artist }
    if let albumArtist = item.album.albumArtist, !albumArtist.isEmpty { song["albumArtist"] = albumArtist }
    if let album = item.album.title, !album.isEmpty { song["album"] = album }
    if !item.genre.isEmpty { song["genre"] = item.genre }
    if item.trackNumber > 0 { song["trackNo"] = item.trackNumber }
    if item.album.discNumber > 0 { song["discNo"] = item.album.discNumber }
    if item.year > 0 { song["year"] = item.year }
    if item.hasArtworkAvailable { song["art"] = true }
    list.append(song)
  }
  itemsById = byId
  return ["songs": list]
}

/// The picture, scaled down to `size` on its longer side and sent as JPEG; a
/// small picture is sent as it is.
func artwork(_ id: String, _ size: Int) -> [String: Any] {
  guard let item = itemsById[id], let art = item.artwork, let data = art.imageData else { return [:] }
  guard let image = NSImage(data: data), let rep = image.representations.first else { return [:] }
  let width = rep.pixelsWide, height = rep.pixelsHigh
  let longest = max(width, height)
  if longest > 0 && longest <= size {
    let mime = art.imageDataFormat == .PNG ? "image/png" : "image/jpeg"
    return ["mime": mime, "data": data.base64EncodedString()]
  }
  let scale = longest > 0 ? Double(size) / Double(longest) : 1
  let w = max(1, Int(Double(width) * scale)), h = max(1, Int(Double(height) * scale))
  guard let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4,
    hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)
  else { return [:] }
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
  image.draw(in: NSRect(x: 0, y: 0, width: w, height: h))
  NSGraphicsContext.restoreGraphicsState()
  guard let jpeg = bitmap.representation(using: .jpeg, properties: [.compressionFactor: 0.85]) else { return [:] }
  return ["mime": "image/jpeg", "data": jpeg.base64EncodedString()]
}

func reply(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object), var line = String(data: data, encoding: .utf8)
  else { return }
  line += "\n"
  FileHandle.standardOutput.write(line.data(using: .utf8)!)
}

while let line = readLine() {
  guard let data = line.data(using: .utf8),
    let request = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
    let id = request["id"]
  else { continue }
  let op = request["op"] as? String ?? ""
  do {
    switch op {
    case "songs":
      reply(["id": id, "ok": true, "result": try songs()])
    case "artwork":
      let songId = request["songId"] as? String ?? ""
      let size = request["size"] as? Int ?? 600
      reply(["id": id, "ok": true, "result": autoreleasepool { artwork(songId, size) }])
    default:
      reply(["id": id, "ok": false, "error": "unknown op \(op)"])
    }
  } catch {
    reply(["id": id, "ok": false, "error": "\(error.localizedDescription)", "denied": true])
  }
}
