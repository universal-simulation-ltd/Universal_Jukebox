import UIKit
import Capacitor
import WebKit

/// The app's root view controller — Capacitor's own, plus the plugins that live
/// in this app rather than in an npm package.
///
/// ⚠️ WHY A SUBCLASS AND NOT `capacitor.config.json`. The generated config's
/// plugin list is rewritten by every `npx cap sync` and only ever lists npm
/// packages, so an app-local plugin declared there by hand silently vanishes on
/// the next sync. Android has the same trap and solves it the same way, in
/// `MainActivity`.
///
/// ⚠️ `capacitorDidLoad()` runs BEFORE the web view loads the page
/// (`CAPBridgeViewController.loadView`), which is what makes this safe:
/// `registerPluginInstance` pushes the plugin into `Capacitor.PluginHeaders` as a
/// document-start script, and `usesChosenFolder()` in `src/lib/nativeFile.ts`
/// reads those headers synchronously on the very first render. Registering any
/// later would leave the first render believing there was no folder plugin.
class JukeboxViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(MusicFolderPlugin())
        // The iPhone's own music library (songs synced from a Mac) and the
        // native audio-file importer. Same timing rule as above: registered here
        // so both are in `PluginHeaders` before the first render reads them.
        bridge?.registerPluginInstance(AppleMusicPlugin())
        bridge?.registerPluginInstance(FileImportPlugin())
        // The lock screen's own picture — iOS 26's turning record.
        bridge?.registerPluginInstance(NowPlayingPlugin())
        // The Home Screen's Shuffle songs / albums / artists.
        bridge?.registerPluginInstance(ShortcutsPlugin())
        // How loud a song is, for "Stable volume".
        bridge?.registerPluginInstance(LoudnessPlugin())
        // A notification for each new song, replacing the last.
        bridge?.registerPluginInstance(NotifyPlugin())
        // Podcast alerts: a name searched across every podcast (`PodcastAlerts`).
        bridge?.registerPluginInstance(AlertsPlugin())
        // "Keep awake" on Now Playing — the screen left on for the lyrics.
        bridge?.registerPluginInstance(KeepAwakePlugin())
        // The Hits shelf's plays lookup, carried on in the background. See `HitsLookupPlugin.swift`.
        bridge?.registerPluginInstance(HitsLookupPlugin())
        // The music itself, played natively — and the queue run natively
        // while the phone is locked. See `JukeboxEngine.swift`.
        bridge?.registerPluginInstance(JukeboxEnginePlugin())
        // The Apple Watch remote's library, from the page (`WatchBridge.swift`).
        bridge?.registerPluginInstance(WatchPlugin())

        // ⚠️ THE EDGE SWIPE BACK (James, 2026-09-10: "Mobile should also have
        // the edge of screen side swipe to go back instead of having to use
        // navigation"). WKWebView ships the gesture and leaves it OFF; Capacitor
        // never turns it on. It walks the web view's own history — and every
        // screen change in this app is a `history.pushState` (`lib/route.ts`),
        // so a swipe is exactly the browser's Back: it pops the entry, the page
        // hears `popstate`, and `useRoute` in `App.tsx` moves the screen. No
        // gesture code of our own, and the on-screen "Back to your library"
        // links still work as before.
        // Set here because `loadView` has created the web view by now.
        webView?.allowsBackForwardNavigationGestures = true

        // Hits (plays, ratings, awards) in DEBUG builds only (James,
        // 2026-11-13). `barsHits()` in `src/lib/nativeFile.ts` keeps it off on
        // iPhone/iPad until App Review has passed the app; this flag lifts that
        // for a build run from Xcode. The Release configuration has no DEBUG
        // condition, so an archive never carries it. Set at document start,
        // before the page's own scripts read it.
        #if DEBUG
        webView?.configuration.userContentController.addUserScript(WKUserScript(
            source: "window.__jukeboxDebugBuild = true;",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))
        // Simulator runs of the Apple Watch remote and its store screenshots:
        // `-JukeboxTryExample YES` presses the welcome screen's "example
        // library" button, and `-JukeboxLanguage fr` picks the app's language
        // (Tune this app ▸ Language), as `store-assets/generate.mjs` does in
        // Chromium. DEBUG only, like the flag above.
        if let lang = UserDefaults.standard.string(forKey: "JukeboxLanguage"),
           lang.range(of: "^[A-Za-z-]{2,8}$", options: .regularExpression) != nil {
            webView?.configuration.userContentController.addUserScript(WKUserScript(
                source: "try{localStorage.setItem('universal:language:jukebox','\(lang)')}catch(e){}",
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            ))
        }
        if UserDefaults.standard.bool(forKey: "JukeboxTryExample") {
            webView?.configuration.userContentController.addUserScript(WKUserScript(
                source: "setInterval(function(){var b=document.querySelector('.jx-welcome .jx-btn.primary');if(b&&!b.disabled)b.click()},700);",
                injectionTime: .atDocumentEnd,
                forMainFrameOnly: true
            ))
        }
        #endif
    }
}
