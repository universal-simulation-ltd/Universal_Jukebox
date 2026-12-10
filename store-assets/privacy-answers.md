# Store privacy answers: App Privacy (App Store) and Data safety (Google Play)

The exact answers for both forms, and the code each one rests on. Checked
against the code on 2026-11-26; updated 2026-12-10 for the Podcasts tab's
sign-in and sync (below). Neither store's API can fill these forms, so
they are filled by hand. This file only says what to enter.

**Why it is no longer "Data Not Collected":** when the phone holds a UNI·SIM
session, Jukebox uses it (`src/main.tsx`: `noAccounts` is set only for the
Windows app). Until 2026-12-10 that could only be a session another UNI·SIM
app made; since then **Tune this app ▸ Podcasts can sign someone in** (the
SDK's sign-in: a code by email, or Apple / Google), and that sign-in creates
an account for a new address, so **Tune ▸ Your Universal ID has Delete
account** (App Review 5.1.1(v)). Signed in:

- the title shows the account's name, "Bradley's Jukebox" (`src/lib/jukeboxTitle.ts`);
- Tune this app ▸ Your Universal ID shows the account's email, and its name
  box edits the account's "Call me" (`src/components/Settings.tsx`);
- Tune this app's own settings are kept with the account, so they follow the
  person to the website (`src/stores/settingsStore.ts`, `createSyncedSettings`).
  These are display choices (colour scheme, language, default views, the app
  name). Settings that belong to one device stay on that device. None of it
  names a song, an artist or a file.
- **the podcast library follows the account** (2026-12-10,
  `src/lib/podcasts/sync.ts`): three `user_app_prefs` rows holding the shows
  followed (feed address, title, when followed, pinned), where the person is
  in each episode and which are played (the 150 most recent), and the episode
  on with Up Next (episode and audio addresses, titles). Never a download,
  never anything about the music.

**Still not collected:** no "app opened" event on the phone (`<UsageTracker />`
is website-only, `src/App.tsx`), no install id or open count, and no device IDs.
The music, its tags, artwork and lyrics never leave the phone. The Apple Watch
app talks only to the paired iPhone.

**Lookups that go straight from the phone to a public service, never to us**
(not "collected" under either store's definition: we never receive or keep
them):

| Lookup | Sends | When | Platforms |
|---|---|---|---|
| lrclib.net (lyrics) | title, artist, album, length | opt-in | Android, web (never iOS: `barsOnlineLyrics()`) |
| Wikipedia (About this track) | title, artist | opt-in | all |
| iTunes Search (Find a picture, Requests) | what you typed | only when you tap Search | all |
| iTunes Search (Podcasts: Find shows) | what you typed, the phone's country | only when you search | phone apps |
| Apple's Top Podcasts chart and iTunes lookup (Podcasts: Popular shows to try) | the phone's country; a suggested show's Apple id when you follow it | when the Podcasts page opens (once per session); the lookup when you tap a suggestion | phone apps |
| Each followed show's own server (Podcasts) | a normal request for the show's feed, artwork and episodes | when the Podcasts tab refreshes, or you play or download an episode | phone apps |
| ListenBrainz, MusicBrainz, Wikidata (Hits shelf) | song title and artist name | off by default (`hitsOnline`) | Android, web (never iOS: `barsHits()`) |

---

## App Store Connect: App Privacy

App Store Connect → Apps → Universal Jukebox → **App Privacy** → Data Types →
**Edit**.

1. "Do you or your third-party partners collect data from this app?"
   **Yes, we collect data from this app.**
2. Tick these five, and nothing else:
   - **Contact Info → Name**
   - **Contact Info → Email Address**
   - **Identifiers → User ID**
   - **User Content → Other User Content** (the podcast library, 2026-12-10)
   - **Other Data → Other Data Types** (Tune this app's settings)
3. For each of the five, **Set Up**:
   - Purposes: **App Functionality** only.
   - "Is this data linked to the user's identity?" **Yes.**
   - "Is this data used for tracking purposes?" **No.**
4. **Publish.** It applies to the live version straight away; no new build.

| Data type | Linked | Tracking | Purpose |
|---|---|---|---|
| Name | Yes | No | App Functionality |
| Email Address | Yes | No | App Functionality |
| User ID | Yes | No | App Functionality |
| Other User Content | Yes | No | App Functionality |
| Other Data Types | Yes | No | App Functionality |

The privacy manifest says the same: `ios/App/App/PrivacyInfo.xcprivacy`
(`NSPrivacyTracking` false, no tracking domains, the five types above).

App Review notes: the app now offers a sign-in (Tune this app ▸ Podcasts), so
review may want an account to try it with; nothing else needs one.

## Google Play Console: Data safety

Play Console → App content → **Data safety**. Quickest: **Import from CSV**
with `store-assets/out/play/data-safety.csv`, built from
`store-assets/data-safety.json`. By hand:

1. "Does your app collect or share any of the required user data types?" **Yes.**
2. "Is all of the user data collected by your app encrypted in transit?" **Yes.**
3. "Which of the following methods of account creation does your app support?"
   **Username and other authentication** and **OAuth** (since 2026-12-10: the
   sign-in in Tune this app ▸ Podcasts makes an account for a new address).
4. Data deletion: link `https://www.unisim.co.uk/privacy#retention`.
5. Data types: tick only these five.
   - **Personal info → Name**
   - **Personal info → Email address**
   - **Personal info → User IDs**
   - **App activity → Other user-generated content** (the podcast library)
   - **App activity → Other actions** (Tune this app's settings)
6. For each of the five:
   - Collected: **Yes**. Shared: **No**.
   - "Is this data processed ephemerally?" **No.**
   - "Is this data required for your app, or can users choose whether it's
     collected?" **Users can choose** (optional: only for someone signed in).
   - Why is it collected? **App functionality** only.
7. Not ticked: Location, Financial info, Health, Messages, Photos and videos,
   Audio files, Files and docs, Calendar, Contacts, App info and performance,
   Device or other IDs, and every other App activity type.

## When to change these answers

- If the phone app ever sends an "app opened" event, or sends anything to
  UNI·SIM's servers about the music, or the podcast sync starts carrying more
  than `src/lib/podcasts/sync.ts` lists, these answers are wrong.
  Update this file, `data-safety.json` and `PrivacyInfo.xcprivacy` together.
- A new lookup that goes from the phone straight to a public service, opt-in
  or on a tap, goes in the lookups table above. It doesn't change the answers.
