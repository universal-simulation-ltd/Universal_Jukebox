# App Review notes: Universal Jukebox (iOS)

For **1.1 (build 10100)**, the first version to go public on the App Store.
1.0.13 was rejected on 2026-10-20 under 4.3(a)/(b) spam and 4.2.6, with Apple's
nine 4.3 questions unanswered; 1.0.19 was withdrawn before release. The answers
go in the **App Review Information ▸ Notes** field up front (limit 4,000
characters; the text below is 3,293).

## Before pasting, check

Nothing here has been ticked for 1.1 yet. Tick a line only once it has been done
with the build being submitted.

- [ ] A Release archive, never a Debug build (Debug has features Release leaves out).
- [ ] James has had this build on his phone: Mix, Podcasts, Books, background audio with the phone locked.
- [ ] **Siri**: "Hey Siri, play The Tone Arms on Jukebox" tried with the app open. With only the
      example library and the app closed, Siri offers to open the app instead (the engine can't
      play songs made in the app on its own: `PlayMediaHandler`, `ios/App/App/SiriIntents.swift`).
- [ ] **Widget and Apple Watch** both present in the uploaded build; Watch screenshots
      (`out/<locale>/watch/`) match it.
- [ ] **Podcast alert** seen to arrive on a real phone (iPhone and iPad only).
- [ ] **Sign-in and Delete account** tried with a throwaway address. A reviewer can use any address:
      it is a code by email. If review asks for a demo account, James supplies it in App Store
      Connect's sign-in fields. Never write a password in this file.
- [ ] **Screen recording**: the existing one is of 1.0.19 (2026-12-04) and shows neither Podcasts nor
      Audiobooks. Make a new one from this build, or attach none. If one is attached, add
      "A screen recording is attached." to the notes.
- [ ] **App Privacy** published with the answers in `privacy-answers.md`.
- [ ] **Age rating** answered again for podcasts and audiobooks, plus the `socialMedia` /
      `socialMediaAgeRestricted` questions (submissions fail without them).
- [ ] **What's New**: App Store Connect may refuse this field for an app's first public version. If
      it does, leave it out (remove `whatsNew` from `app-store.*.json` for that upload).
- [ ] A line on testing, only if it is true for this build ("Tested internally on iPhone and iPad through TestFlight").

## Notes (paste into App Review Information ▸ Notes)

> Universal Jukebox is not made from a template or by an app-generation service. It is designed, written and published by Universal Simulation Ltd (UNI·SIM), a small UK company, and the code is our own.
>
> WHAT IT IS: a player for the music files people already own, shown as a real record player, cassette deck, CD player or jukebox. Music plays offline and never leaves the phone. There is no subscription. Podcasts and audiobooks are streamed, and podcast episodes can be downloaded.
>
> TRY IT IN A MINUTE (no account needed for anything below)
> 1. On the welcome screen tap "Try it with the example library": ten records by five made-up artists, synthesised on the device, with timed lyrics.
> 2. Tap an album, then a song. The words turn round the record. Tap the record to pause.
> 3. Mix tab: a record is already on each deck. Play both, tap Sync, move the crossfader. Hold a record to scratch it, turn its edge to nudge it. "Record the mix" is under the crossfader.
> 4. Podcasts tab: tap +, search for a show, follow it, play an episode.
> 5. Books tab: search or pick a genre, open a book, play a chapter.
> 6. With the app open: "Hey Siri, play The Tone Arms on Jukebox".
>
> WHERE PODCASTS AND AUDIOBOOKS COME FROM
> • Podcasts: search and the popular list use Apple's public podcast directory. Each show is its publisher's own public RSS feed, or a feed address or OPML file the listener adds. Artwork and audio come straight from the publisher's host. We host none of it.
> • Audiobooks: LibriVox recordings, which their volunteers release into the public domain, streamed from the Internet Archive (archive.org).
>
> SIGN-IN IS OPTIONAL: Tune ▸ Podcasts offers a Universal ID (email code, Apple or Google). It keeps the shows followed, the place in each episode or book chapter, Up Next and the app's settings (podcast alert subjects included) with the account, for the person's other devices. No music or download is uploaded. If the phone is already signed in to another UNI·SIM app, Jukebox recognises it. Signed in, Tune ▸ Your Universal ID ▸ Delete account deletes the account in the app.
>
> BUILT FOR iPHONE AND iPAD
> • Background audio: our own playback engine keeps music, crossfades, the sleep fade and podcasts playing with the screen locked, with lock-screen and Control Centre controls.
> • Widget: "Resume listening" for the Home Screen and Lock Screen.
> • Apple Watch: a remote for the iPhone. It holds no music. With the example library, keep Jukebox open on the iPhone.
> • Siri: SiriKit INPlayMediaIntent plays an artist, album or song by name.
> • Podcast alerts: optional, set by the listener for a subject. Background refresh checks Apple's directory and sends a local notification.
> • AirPlay, import from the Music library or Files, Bedside mode.
>
> WHY IT IS A SEPARATE APP: most players today are streaming catalogues. This one is built round your own records: sleeves on a shelf, a turning record, two decks to mix by hand. Our other apps are a PDF editor and other utilities; none plays music. It has its own screens, icon and listing.
>
> THIRD-PARTY CODE: Capacitor, React and Zustand, plus our own shared library. No app builder, white-label service or AI app generator. Not made for a client.
>
> If a screen reads as duplicated or template-like, please tell us which one and we will change it.

## Resolution Center reply (only if the old rejection thread is still open)

> Thank you for your review. We have submitted a new build, 1.1, with features made for iPhone and iPad: a Mix tab with two turntables you scratch and blend by hand, Podcasts and Audiobooks tabs, Siri ("Hey Siri, play The Tone Arms on Jukebox"), a Home Screen and Lock Screen widget and an Apple Watch remote. We have answered each of your questions in the App Review notes. If a particular screen still reads as template-like, please tell us which one and we will change it.

If 1.1 is rejected again under 4.3: appeal to the App Review Board
(developer.apple.com/contact/app-store/?topic=appeal), not another Resolution Center message.
