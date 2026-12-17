# App Review notes — Universal Jukebox (iOS)

For the **next App Store submission** (1.0.19, build 10019, 2026-12-04; 1.0.16 was withdrawn the same day to add the Mix screenshots, the recording and the example-song BPM fix), after 1.0.13 was
rejected on 2026-10-20 under 4.3(a)/(b) spam and 4.2.6 (see the backlog's
Jukebox item and the handover's 2026-10-20 entry). Last time the notes were
minimal and Apple's nine 4.3 questions went unanswered. This time they go in
the **App Review Information ▸ Notes** field up front (limit 4,000 characters;
the text below is about 2,700).

## Before pasting, check

- [x] **Widget** line: filled in. The widget ships in 1.0.15 (`ios/App/JukeboxWidget`).
- [ ] **Siri** line: `130f524` is in the build (it's in everything after 1.0.13).
- [ ] **Testing** line: "tested internally" (James, 2026-10-20) unless an
      external TestFlight group has run first; then say so, with how many testers.
- [ ] Hits is off on iPhone/iPad (`barsHits`, `5fdd72a`), so "offline" is
      true and nothing about the music is collected. Re-read this if Hits comes back on iOS.
      Debug builds from Xcode have it ON (`isIosDebugBuild`, 2026-11-13): submit
      a Release archive only, never a Debug build.
- [ ] Age rating: answer the new `socialMedia` / `socialMediaAgeRestricted`
      questions first (submissions fail without them).
- [x] Screen recording attached (2026-12-04, 52 s, iPhone 17 Pro simulator, Release build of 1.0.19: welcome, Now Playing with lyrics, Mix with BPM, Sync, scratch and crossfader; `jukebox-app-review.mp4`, not in the repo). Originally: attach a short screen recording if possible (the Mix tab first: two records, a scratch, the crossfader; then Siri, lock screen, widget, Bedside).
- [ ] The build includes the Mix tab (`9dc0d30`, 2026-11-05) and James has tried it on a device.
- [x] Version numbers: the notes and reply say 1.0.19 (build 10019, 2026-12-04).
- [ ] **Apple Watch** line: the watch app (`ios/App/JukeboxWatch`, 2026-11-21) is
      embedded in the build, and Apple Watch screenshots are on the listing
      (`out/<locale>/watch/`). A reviewer without a watch can still read it; with
      one, the phone's example library plays from the watch only with Jukebox
      open on the iPhone (its songs are made in the app) — say so.

- [ ] **Podcasts sign-in** (the 1.1 build, 2026-12-10): the notes below say
      "no account of its own", which stops being true. Tune this app ▸ Podcasts
      offers an optional Universal ID sign-in (it keeps the podcast library on
      the account), and Tune ▸ Your Universal ID has Delete account (5.1.1(v)).
      Reword that line, and give review a way in (a demo account, or say a
      code sign-in with any address works). Music still needs no account.

## Notes (paste into App Review Information ▸ Notes)

> Universal Jukebox is not made from a template or by an app-generation service. It is designed, written and published by Universal Simulation Ltd (UNI·SIM), a small UK company, and its code is our own.
>
> WHAT IT DOES AND WHO IT'S FOR: an offline player for music files people already own, presented as a real record player or cassette deck. No streaming, no subscription and no account of its own; nothing about your music leaves the phone. (If the phone is already signed in to another UNI·SIM app, Jukebox recognises it: the title shows that name, and Tune this app's settings are kept with that account. This is declared in App Privacy.) It is for people with their own collection (ripped CDs, downloads, files synced through Apple Music).
>
> THE GAP IT FILLS: most players today are streaming catalogues. Jukebox is built around your own records: sleeves on a shelf, a turning record, a lyric sheet read from your own lyric files, play counts kept on the device.
>
> NEW IN THIS BUILD:
> • A Mix tab: two turntables playing at once. Hold a record to stop it and turn it to scratch (backwards too), turn its edge to nudge the speed, set each deck's speed, and blend the two with a crossfader. Each deck shows the song's tempo (BPM, worked out on the device) and a Sync button matches one deck's speed to the other's. Our own audio engine reads each song at any speed and direction under the finger; no other music player we know of lets you mix your own files this way
> • Siri: "Hey Siri, play Mika on Jukebox" (SiriKit INPlayMediaIntent, handled in the app)
> • A "Resume listening" widget for the Home Screen (small, medium) and Lock Screen (rectangular, circular, inline): the last song on the record that played it, with the tonearm down on it while it plays; one tap carries on from the same second
> • An Apple Watch app that is a remote for the iPhone: what is playing (with the Digital Crown on the iPhone's volume), play/pause and skip, and the phone's own Albums, Artists and Shelves to start from the wrist. It holds no music; the iPhone plays everything, also while locked in a pocket. To try it with the example library, keep Jukebox open on the iPhone
> • A Discography card on each artist page, lyric marks on every song and album with lyrics, and the Albums shelf as the first screen
>
> NATIVE iOS FEATURES: our own AVPlayer audio engine, so crossfades, fades, the sleep fade and ReplayGain play in the background; lock-screen and Control Centre controls showing the current lyric; AirPlay; import from the Music library or Files; Bedside mode.
>
> TESTING: tested internally by our team on iPhone and iPad through TestFlight builds before each submission.
>
> HOW IT DIFFERS FROM OUR OTHER APPS / WHY IT IS SEPARATE: our other apps are a PDF editor and other utilities; none plays music. Jukebox has its own screens, icon, colours, screenshots and listing. Merging a music player into a PDF editor would serve neither.
>
> SHARED AND THIRD-PARTY CODE: our apps share our own internal code library, not a template. Open-source components: Capacitor, React, Zustand. No app builder, white-label service or AI app generator. Not made for a client.
>
> HOW TO TRY IT: no account is needed. On first launch choose "Example library": ten albums by five made-up artists, from indie to a folk waltz (music and a sung melody synthesised on the device, sleeves from public-domain photos). Every song has its own words, sung and timed, so the lyrics around the record, the lyric sheet and the lock-screen line can all be tried. Some plays are already counted and some songs already loved, so the Shelves tab shows Most played and Loved shelves. Mix opens with a record on each deck: press play on one, then Sync on the other. A screen recording is attached.
>
> If a particular screen reads as duplicated or template-like, please tell us which one and we will change it.

## Resolution Center reply (send once the new build is submitted)

> Thank you for your review. We have submitted a new build, 1.0.19, which adds features built for iPhone and iPad: a Mix tab with two turntables you scratch and blend by hand, Siri ("Hey Siri, play Mika on Jukebox"), a Home Screen and Lock Screen "Resume listening" widget, and more. We have answered each of your questions in the App Review notes. If a particular screen still reads as template-like, please tell us which one and we will change it.

If 1.0.19 is rejected again under 4.3: appeal to the App Review Board
(developer.apple.com/contact/app-store/?topic=appeal), not another Resolution Center message.
