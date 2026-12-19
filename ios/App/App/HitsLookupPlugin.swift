import UIKit
import Capacitor
import BackgroundTasks
import UserNotifications

/// The Hits shelf's plays lookup, carried on by the app itself while it is in
/// the background (James, 2026-12-19: "is there a way to get the hits lookup
/// to continue in the background when app is minimised?").
///
/// ⚠️ WHY HERE. The lookup is the page's (`src/stores/hitsStore.ts`), and the
/// page's JavaScript stops within a second of the app leaving the screen,
/// music playing or not (probe 3, `JukeboxEngine.swift`). Native code goes on
/// while the native player keeps the app running. So on iPhone the page hands
/// this the plays pass, batch by batch, and reads what came back.
///
/// ⚠️ THIN ON PURPOSE. The page builds every request (`playsGroups`,
/// `playsRows` in `src/lib/hits.ts`) and reads every answer (`playsRecords`);
/// this only POSTs the two requests ListenBrainz needs per batch, takes the
/// MBIDs out of the first answer for the second, and keeps both answers as
/// they came, so the web, Android and here give the same records. Nothing is
/// sent but the batch's artist and title pairs, then the MBIDs ListenBrainz
/// gave back; no cookies, no cache, no referrer (`request()`'s rules).
///
/// How long it goes on:
///   • Music playing: as long as the app runs, so the whole pass.
///   • No music: the ~30 s iOS gives any app that asks (`beginBackgroundTask`),
///     then it stops with the queue kept, and asks iOS for a background
///     processing window (`BGProcessingTask`: when iOS chooses, usually overnight
///     on charge with a network) to finish it.
///   • Back on screen: the page drains what came back (`drain` / `ack`) and
///     carries on in the foreground as before.
///
/// Files (Application Support/hits, kept through a kill, readable while the
/// phone is locked): `queue.json`, the batches still to ask; `done-<n>.json`,
/// one per answered batch, deleted only once the page has kept it (`ack`).
///
/// The Hits card (`NotifyPlugin.hits`, the page's `noticeOnPhone('hits')`):
/// while the page is away this owns it, counting up quietly from the page's
/// own words (`notice`), "Paused … Open it to carry on." when it has to stop,
/// and gone when the pass is done or the app is back. Only if notifications
/// are already allowed; nothing is asked for here.
@objc(HitsLookupPlugin)
public class HitsLookupPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HitsLookupPlugin"
    public let jsName = "JukeboxHits"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "run", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drain", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ack", returnType: CAPPluginReturnPromise),
    ]

    override public func load() {
        HitsLookup.plugin = self
    }

    /// `{ batches: [{ rows, count, … }], notice: { title, progress, paused, done, total } }`.
    /// Replaces the queue and starts if it isn't going.
    @objc func run(_ call: CAPPluginCall) {
        let batches = (call.getArray("batches") as? [[String: Any]]) ?? []
        let notice = call.getObject("notice") ?? [:]
        DispatchQueue.main.async {
            HitsLookup.run(batches: batches, notice: notice)
            call.resolve()
        }
    }

    /// Stop and forget the queue. `discard`: the answers not yet drained go too (Clear).
    @objc func stop(_ call: CAPPluginCall) {
        let discard = call.getBool("discard") ?? false
        DispatchQueue.main.async {
            HitsLookup.stop(discard: discard)
            call.resolve()
        }
    }

    /// The answered batches not yet kept by the page, oldest first: `{ results: [{ name, batch, lookups, plays, at }] }`.
    @objc func drain(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["results": HitsLookup.results(), "going": HitsLookup.running, "queued": HitsLookup.queue().count])
        }
    }

    /// The page has kept these (`names` from `drain`): delete them.
    @objc func ack(_ call: CAPPluginCall) {
        let names = (call.getArray("names") as? [String]) ?? []
        DispatchQueue.main.async {
            HitsLookup.forget(names)
            call.resolve()
        }
    }

    fileprivate func tell(_ event: String, _ data: [String: Any] = [:]) {
        notifyListeners(event, data: data)
    }
}

/// The lookup itself. Main thread only (URLSession calls back onto it).
enum HitsLookup {
    static let task = "uk.co.unisim.jukebox.hits"
    private static let labs = URL(string: "https://labs.api.listenbrainz.org/acr-lookup/json")!
    private static let popularity = URL(string: "https://api.listenbrainz.org/1/popularity/recording")!
    /// As `BATCH_TIMEOUT_MS` and `BATCH_GAP_MS` in the page.
    private static let timeout: TimeInterval = 30
    private static let gap: TimeInterval = 1

    weak static var plugin: HitsLookupPlugin?
    private(set) static var running = false
    private static var notice: [String: Any] = [:]
    /// Songs answered since the page last handed over, for the card's count.
    private static var doneSince = 0
    private static var inFlight: URLSessionDataTask?
    private static var background: UIBackgroundTaskIdentifier = .invalid
    private static var processing: BGProcessingTask?
    private static var away = false
    private static var observing = false
    /// Bumped by every start and stop: a wait or an answer from an earlier
    /// run finds it changed and does nothing, so two loops never overlap.
    private static var generation = 0

    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieAcceptPolicy = .never
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = timeout
        return URLSession(configuration: config, delegate: nil, delegateQueue: .main)
    }()

    // MARK: The page's calls

    static func run(batches: [[String: Any]], notice words: [String: Any]) {
        observe()
        notice = words
        doneSince = 0
        save(queue: batches)
        CommandLog.note("hits: \(batches.count) batches queued")
        // Already going (the page reloaded, or songs were added): the old
        // batch in flight is dropped, so its answer never removes a batch of
        // the new queue unasked.
        inFlight?.cancel()
        inFlight = nil
        generation += 1
        guard !batches.isEmpty else {
            running = false
            return
        }
        running = true
        next()
    }

    static func stop(discard: Bool) {
        running = false
        generation += 1
        inFlight?.cancel()
        inFlight = nil
        save(queue: [])
        if discard { forget(resultNames()) }
        clearCard()
        endBackground()
        finishProcessing(success: true)
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: task)
        CommandLog.note("hits: stopped\(discard ? ", answers discarded" : "")")
    }

    // MARK: The loop

    private static func next() {
        guard running else { return }
        let gen = generation
        guard let batch = queue().first else {
            running = false
            CommandLog.note("hits: queue done")
            clearCard()
            plugin?.tell("finished")
            endBackground()
            finishProcessing(success: true)
            return
        }
        let rows = batch["rows"] ?? []
        post(labs, body: rows) { outcome in
            guard gen == generation else { return }
            switch outcome {
            case .busy(let wait): retry(after: wait)
            case .failed(let why): halt(why)
            case .refused(let status): skip(status)
            case .ok(let lookups):
                let mbids = found(lookups)
                if mbids.isEmpty { return answered(batch, lookups: lookups, plays: []) }
                post(popularity, body: ["recording_mbids": mbids]) { second in
                    guard gen == generation else { return }
                    switch second {
                    case .busy(let wait): retry(after: wait)
                    case .failed(let why): halt(why)
                    case .refused(let status): skip(status)
                    case .ok(let plays): answered(batch, lookups: lookups, plays: plays)
                    }
                }
            }
        }
    }

    private static func answered(_ batch: [String: Any], lookups: Any, plays: Any) {
        guard running else { return }
        let at = Date().timeIntervalSince1970 * 1000
        keep(["batch": batch, "lookups": lookups, "plays": plays, "at": at])
        var rest = queue()
        if !rest.isEmpty { rest.removeFirst() }
        save(queue: rest)
        doneSince += (batch["count"] as? Int) ?? 0
        CommandLog.note("hits: batch kept, \(rest.count) to go\(away ? " (in the background)" : "")")
        plugin?.tell("batch")
        if away { card(paused: false) }
        let gen = generation
        DispatchQueue.main.asyncAfter(deadline: .now() + gap) { if gen == generation { next() } }
    }

    /// ListenBrainz answered this batch with an error: drop it (asked again at
    /// the next launch, as the page's `skipped` is per session) and go on.
    private static func skip(_ status: Int) {
        guard running else { return }
        var rest = queue()
        if !rest.isEmpty { rest.removeFirst() }
        save(queue: rest)
        CommandLog.note("hits: batch refused (HTTP \(status)), skipped, \(rest.count) to go")
        let gen = generation
        DispatchQueue.main.asyncAfter(deadline: .now() + gap) { if gen == generation { next() } }
    }

    /// ListenBrainz said wait (429, 503): wait as long as it says, then the same batch again.
    private static func retry(after seconds: TimeInterval) {
        CommandLog.note("hits: asked to wait \(Int(seconds)) s")
        let gen = generation
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { if gen == generation { next() } }
    }

    /// Anything else (offline, a failure, iOS ending the time): stop with the queue kept.
    private static func halt(_ why: String) {
        guard running else { return }
        running = false
        generation += 1
        CommandLog.note("hits: stopped, \(why), \(queue().count) batches kept")
        if away {
            card(paused: true)
            schedule()
        }
        plugin?.tell("stopped", ["reason": why])
        endBackground()
        finishProcessing(success: false)
    }

    // MARK: Requests

    private enum Outcome {
        case ok(Any)
        case busy(TimeInterval)
        /// Offline, no answer, iOS cancelled it: stop, queue kept.
        case failed(String)
        /// The service answered with an error: that batch is skipped, as the
        /// page skips it (`skipped`), and the rest go on.
        case refused(Int)
    }

    private static func post(_ url: URL, body: Any, done: @escaping (Outcome) -> Void) {
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return done(.failed("bad request")) }
        var request = URLRequest(url: url, timeoutInterval: timeout)
        request.httpMethod = "POST"
        request.httpBody = data
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let call = session.dataTask(with: request) { data, response, error in
            inFlight = nil
            guard running else { return }
            if let error = error { return done(.failed((error as NSError).code == NSURLErrorCancelled ? "cancelled" : "offline or no answer")) }
            let http = response as? HTTPURLResponse
            let status = http?.statusCode ?? 0
            if status == 429 || status == 503 {
                let said = Double(http?.value(forHTTPHeaderField: "X-RateLimit-Reset-In") ?? http?.value(forHTTPHeaderField: "Retry-After") ?? "") ?? 0
                return done(.busy(said > 0 ? min(said, 600) : 60))
            }
            guard (200..<300).contains(status), let data = data, let json = try? JSONSerialization.jsonObject(with: data) else {
                return done(.refused(status))
            }
            done(.ok(json))
        }
        inFlight = call
        call.resume()
    }

    /// The MBIDs an acr-lookup answer found, each once (`foundMbids` in the page).
    private static func found(_ lookups: Any) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for row in (lookups as? [[String: Any]]) ?? [] {
            if let mbid = row["recording_mbid"] as? String, !mbid.isEmpty, seen.insert(mbid).inserted { out.append(mbid) }
        }
        return out
    }

    // MARK: Away from the screen

    private static func observe() {
        guard !observing else { return }
        observing = true
        let centre = NotificationCenter.default
        centre.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in wentAway() }
        centre.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { _ in cameBack() }
    }

    private static func wentAway() {
        away = true
        guard running else { return }
        // Music playing keeps the app running and this never expires; without
        // music it is the ~30 s iOS gives, then the processing window later.
        background = UIApplication.shared.beginBackgroundTask(withName: "Hits lookup") {
            // ⚠️ This can fire with music playing too; the music keeps the app
            // running then, so only the task is given back and the lookup goes on.
            if JukeboxEngine.shared.soundingNow {
                CommandLog.note("hits: background task over, music keeps it going")
                endBackground()
                return
            }
            inFlight?.cancel()
            halt("background time over")
        }
        CommandLog.note("hits: carrying on in the background")
        card(paused: false)
    }

    private static func cameBack() {
        away = false
        clearCard()
        endBackground()
    }

    private static func endBackground() {
        guard background != .invalid else { return }
        UIApplication.shared.endBackgroundTask(background)
        background = .invalid
    }

    // MARK: The processing window

    /// From `didFinishLaunching`, before it returns (iOS's rule for the handler).
    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: task, using: nil) { t in
            guard let work = t as? BGProcessingTask else { return t.setTaskCompleted(success: false) }
            DispatchQueue.main.async {
                guard !queue().isEmpty, !running else { return work.setTaskCompleted(success: true) }
                processing = work
                work.expirationHandler = {
                    DispatchQueue.main.async {
                        inFlight?.cancel()
                        halt("processing window over")
                    }
                }
                CommandLog.note("hits: processing window opened, \(queue().count) batches")
                away = UIApplication.shared.applicationState != .active
                running = true
                generation += 1
                next()
            }
        }
    }

    /// Ask iOS for a window to finish the queue: network, and on charge.
    private static func schedule() {
        guard !queue().isEmpty else { return }
        let request = BGProcessingTaskRequest(identifier: task)
        request.requiresNetworkConnectivity = true
        request.requiresExternalPower = true
        try? BGTaskScheduler.shared.submit(request)
        CommandLog.note("hits: processing window asked for")
    }

    private static func finishProcessing(success: Bool) {
        guard let work = processing else { return }
        processing = nil
        if !success { schedule() }
        work.setTaskCompleted(success: success)
    }

    // MARK: The card

    private static func card(paused: Bool) {
        let total = (notice["total"] as? Int) ?? 0
        let done = min(total, ((notice["done"] as? Int) ?? 0) + doneSince)
        guard total > 0, let title = notice["title"] as? String,
              let words = notice[paused ? "paused" : "progress"] as? String else { return }
        let number = NumberFormatter()
        number.numberStyle = .decimal
        let body = words
            .replacingOccurrences(of: "{done}", with: number.string(from: NSNumber(value: done)) ?? "\(done)")
            .replacingOccurrences(of: "{total}", with: number.string(from: NSNumber(value: total)) ?? "\(total)")
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return }
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            content.sound = nil
            // Counting up: into the list without lighting the screen each time.
            if #available(iOS 15.0, *) { content.interruptionLevel = .passive }
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: NotifyPlugin.hits, content: content, trigger: nil))
        }
    }

    private static func clearCard() {
        let centre = UNUserNotificationCenter.current()
        centre.removeDeliveredNotifications(withIdentifiers: [NotifyPlugin.hits])
        centre.removePendingNotificationRequests(withIdentifiers: [NotifyPlugin.hits])
    }

    // MARK: Files

    private static var folder: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("hits", isDirectory: true)
        if !FileManager.default.fileExists(atPath: base.path) {
            try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        }
        return base
    }

    private static func write(_ object: Any, to name: String) {
        guard let data = try? JSONSerialization.data(withJSONObject: object) else { return }
        // Locked phone: written and read after the first unlock since boot.
        try? data.write(to: folder.appendingPathComponent(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    static func queue() -> [[String: Any]] {
        guard let data = try? Data(contentsOf: folder.appendingPathComponent("queue.json")) else { return [] }
        return ((try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]]) ?? []
    }

    private static func save(queue batches: [[String: Any]]) {
        if batches.isEmpty { try? FileManager.default.removeItem(at: folder.appendingPathComponent("queue.json")) }
        else { write(batches, to: "queue.json") }
    }

    private static func keep(_ result: [String: Any]) {
        let n = Int(Date().timeIntervalSince1970 * 1000)
        write(result, to: String(format: "done-%015d.json", n))
    }

    private static func resultNames() -> [String] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        return names.filter { $0.hasPrefix("done-") && $0.hasSuffix(".json") }.sorted()
    }

    static func results() -> [[String: Any]] {
        resultNames().compactMap { name in
            guard let data = try? Data(contentsOf: folder.appendingPathComponent(name)),
                  var result = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return nil }
            result["name"] = name
            return result
        }
    }

    static func forget(_ names: [String]) {
        for name in names where name.hasPrefix("done-") {
            try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
        }
    }
}
