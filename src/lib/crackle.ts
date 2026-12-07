import type { DeckStyle } from '../stores/settingsStore'

// The moment the pickup engages: a low thunk, then noise fading under the music.
//
// One cue per deck (Settings ▸ What you're playing on):
//
//   vinyl     the needle landing — a thunk, then surface noise and pops
//   cd        the lid clicking shut, then a servo spinning the disc up
//   cassette  the play key latching, then tape hiss
//   reel      the transport's solenoid, the reels taking up slack, then hiss
//   jukebox   the gripper clacking, the carriage swinging across, then vinyl
//   pocket    the click wheel, then the centre button
//
// ⚠️ They are all the same SHAPE — an impact, then a bed of filtered noise
// fading out under the first bar — and that is deliberate. The four rules below
// are what make a sound the user did not ask for defensible, and a cue that
// runs longer or louder because the medium "deserves" it breaks them. Two
// primitives (`tone` and `noise`) and a table of numbers, so a fifth deck is a
// row rather than a new synth.
//
// All of it is SYNTHESISED — no asset to ship, no licence to think about, and
// two functions between the four of them. The impacts are swept oscillators
// with a fast decay; the beds are band-passed white noise, with a scattering of
// pops on the two that end in a needle — vinyl and jukebox.
//
// ⚠️ FOUR RULES, and they are not stylistic (§22.9 of next-products.md):
//
//   1. This is sound the user did not ask for. It rides the app volume, it is
//      off in one click, and the setting persists. It also has its own level
//      slider — which is what earns the louder default below, because the way
//      to answer "too much" is now a control rather than a bug report.
//   2. It never plays before a user gesture. Browsers forbid it anyway — an
//      `AudioContext` created without one starts `suspended` — but the reason
//      it matters is that a page that makes a noise on load is a page people
//      close.
//   3. It lasts under a second and sits under the first bar of music. That is
//      the ONLY thing that makes "default on" defensible.
//   4. `prefers-reduced-motion` drops the whole ceremony, and this with it.
//
// The context is created lazily and shared, because a browser will refuse to
// open more than a handful and one per play is a leak with a hard ceiling.

let context: AudioContext | null = null

function ctx(): AudioContext | null {
  if (context) return context
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    context = new Ctor()
    return context
  } catch {
    return null
  }
}

/**
 * The pickup engaging, in whichever deck is showing.
 *
 * `volume` is the app's own volume, passed in rather than read, so the effect
 * can never be louder than the music it introduces — the complaint that would
 * otherwise arrive first.
 *
 * `level` is the user's own multiplier for this effect alone (Settings → the
 * start-up sound's volume), and it is deliberately allowed ABOVE 1. The point
 * of the control is that the crackle was too easy to miss under a loud first
 * bar, and a slider that can only ever make it quieter would not fix that. It
 * still rides `volume`, so it cannot outlive turning the music down.
 *
 * ⚠️ `style` is typed against the settings union but this file imports it as a
 * TYPE ONLY, which compiles away entirely: the synth still knows nothing about
 * settings at run time and is still callable with a literal from a test. What
 * it buys is that adding a deck breaks the build HERE, at the table below,
 * rather than silently giving the new deck the vinyl needle drop.
 */
export function playTransportCue(style: DeckStyle, volume = 0.8, level = 1): void {
  if (output === 'clip') {
    playClip(`cue:${style}`, CUES[style] ?? CUES.vinyl, gainOf(volume, level))
    return
  }
  const audio = ctx()
  if (!audio) return
  // A context created before any gesture starts suspended; resuming inside the
  // click that started playback is what makes it audible at all.
  if (audio.state === 'suspended') void audio.resume().catch(() => {})

  const now = audio.currentTime
  // ⚠️ The PRODUCT is not clamped to 1 — see the note above. Each part is
  // clamped on its own so a corrupt stored setting cannot produce a bang.
  const gain = Math.max(0, Math.min(1, volume)) * Math.max(0, Math.min(MAX_LEVEL, level))
  if (gain <= 0) return

  const cue = CUES[style] ?? CUES.vinyl
  for (const part of cue) {
    if (part.kind === 'tone') tone(audio, now + part.at, gain, part)
    else noise(audio, now + part.at, gain, part)
  }
  idleAfter(Math.max(...cue.map((part) => part.at + part.seconds)))
}

/**
 * How long a deck's cue lasts, start to last sound — for the test that holds
 * every one of them to rule 3 above.
 */
export function cueSeconds(style: DeckStyle): number {
  const cue = CUES[style] ?? CUES.vinyl
  return Math.max(...cue.map((part) => part.at + part.seconds))
}

/**
 * The cues, as numbers.
 *
 * ⚠️ Every one of them finishes inside a second (rule 3 above) — check the
 * largest `at + seconds` in a row before adding to it. The vinyl row is the
 * original needle drop unchanged, to the decimal: it is the one people have
 * already set a volume for, and "we improved it slightly" is not a thing to do
 * to a sound somebody has already tuned to their taste.
 */
const CUES: Record<DeckStyle, CuePart[]> = {
  // The arm meeting the record, then the groove noise it lands in.
  vinyl: [
    { kind: 'tone', at: 0, wave: 'sine', from: 120, to: 46, peak: 0.34, seconds: 0.34 },
    { kind: 'noise', at: 0.04, freq: 1900, q: 0.5, peak: 0.42, seconds: 0.9, pops: 0.0012 },
  ],
  // The lid clicking shut, then the servo bringing the disc up to speed. The
  // whirr RISES where the needle drop falls — that contrast is most of what
  // makes this read as a different machine rather than a quieter one.
  cd: [
    { kind: 'noise', at: 0, freq: 3200, q: 1.6, peak: 0.3, seconds: 0.05, pops: 0 },
    { kind: 'tone', at: 0.05, wave: 'triangle', from: 70, to: 190, peak: 0.2, seconds: 0.5 },
    { kind: 'noise', at: 0.06, freq: 5200, q: 0.9, peak: 0.1, seconds: 0.7, pops: 0 },
  ],
  // The play key latching — two clacks a hair apart, because one is a button
  // and two is a mechanism — then the hiss of tape moving.
  cassette: [
    { kind: 'noise', at: 0, freq: 520, q: 1.1, peak: 0.4, seconds: 0.06, pops: 0 },
    { kind: 'noise', at: 0.07, freq: 900, q: 1.4, peak: 0.28, seconds: 0.05, pops: 0 },
    { kind: 'tone', at: 0, wave: 'sine', from: 96, to: 52, peak: 0.26, seconds: 0.22 },
    { kind: 'noise', at: 0.1, freq: 4600, q: 0.7, peak: 0.3, seconds: 0.8, pops: 0 },
  ],
  // The reel-to-reel: the heavy solenoid thunk of a transport engaging — lower
  // and longer than the cassette's key, because the machine is ten times the
  // size — then the pinch roller meeting the capstan a beat later, the reel
  // motors taking up the slack (a low swell that RISES, the one thing a
  // cassette has no room for), and a hiss that is darker and quieter than the
  // cassette's: wider tape moving faster is what open reel was bought for.
  reel: [
    { kind: 'noise', at: 0, freq: 340, q: 1.2, peak: 0.42, seconds: 0.07, pops: 0 },
    { kind: 'tone', at: 0, wave: 'sine', from: 78, to: 40, peak: 0.3, seconds: 0.26 },
    { kind: 'noise', at: 0.12, freq: 720, q: 1.6, peak: 0.22, seconds: 0.04, pops: 0 },
    { kind: 'tone', at: 0.08, wave: 'triangle', from: 44, to: 92, peak: 0.08, seconds: 0.36 },
    { kind: 'noise', at: 0.14, freq: 3400, q: 0.6, peak: 0.24, seconds: 0.8, pops: 0 },
  ],
  // The one cue with TWO impacts a third of a second apart, because a jukebox
  // is the one machine that does two things: the gripper takes the record out
  // of the rack (a solenoid clack and a carriage running across) and then the
  // needle lands on it. The gap between them is the whole character of the
  // sound — close them up and it is a noisier needle drop.
  //
  // ⚠️ Its landing is the vinyl cue's, deliberately near-identical: it IS a
  // record being played by a needle, and giving it a different landing would
  // say the jukebox plays some other format. The pops are the same too.
  jukebox: [
    { kind: 'noise', at: 0, freq: 760, q: 1.3, peak: 0.34, seconds: 0.05, pops: 0 },
    { kind: 'tone', at: 0.02, wave: 'sawtooth', from: 58, to: 132, peak: 0.11, seconds: 0.3 },
    { kind: 'noise', at: 0.06, freq: 2400, q: 0.8, peak: 0.09, seconds: 0.3, pops: 0 },
    { kind: 'tone', at: 0.38, wave: 'sine', from: 120, to: 46, peak: 0.3, seconds: 0.3 },
    { kind: 'noise', at: 0.42, freq: 1900, q: 0.5, peak: 0.34, seconds: 0.5, pops: 0.0013 },
  ],
  // The pocket player: three ticks of the click wheel under a thumb, then the
  // centre button — small, dry sounds, because the machine is.
  pocket: [
    { kind: 'noise', at: 0, freq: 4200, q: 3, peak: 0.2, seconds: 0.04, pops: 0 },
    { kind: 'noise', at: 0.07, freq: 4400, q: 3, peak: 0.18, seconds: 0.04, pops: 0 },
    { kind: 'noise', at: 0.14, freq: 4600, q: 3, peak: 0.16, seconds: 0.04, pops: 0 },
    { kind: 'tone', at: 0.26, wave: 'sine', from: 980, to: 760, peak: 0.14, seconds: 0.09 },
  ],
  // Headphones: the plug going into the jack (a scrape and a firm click), then
  // the faint hum of a line coming alive in the earphones.
  headphones: [
    { kind: 'noise', at: 0, freq: 2800, q: 1.2, peak: 0.14, seconds: 0.06, pops: 0 },
    { kind: 'noise', at: 0.08, freq: 1500, q: 2.4, peak: 0.3, seconds: 0.04, pops: 0 },
    { kind: 'tone', at: 0.12, wave: 'sine', from: 100, to: 100, peak: 0.05, seconds: 0.4 },
  ],
}

interface ToneSpec {
  kind: 'tone'
  /** Seconds after the cue starts. */
  at: number
  wave: OscillatorType
  from: number
  to: number
  peak: number
  seconds: number
}

interface NoiseSpec {
  kind: 'noise'
  at: number
  /** Band-pass centre, Hz. */
  freq: number
  q: number
  peak: number
  seconds: number
  /** Chance per sample of a pop starting. 0 for a clean bed. */
  pops: number
}

type CuePart = ToneSpec | NoiseSpec

/**
 * The loudest the multiplier may be, enforced here as well as in the store.
 *
 * Duplicated rather than imported because this file is the synth and knows
 * nothing about settings — and because the clamp that stops a hand-edited
 * localStorage blob from blowing someone's ears out belongs next to the gains
 * it protects, not two files away.
 */
const MAX_LEVEL = 2

/**
 * One swept tone: the body of an impact, or a motor coming up to speed.
 *
 * Falling (120 → 46) it is the arm meeting the record; rising (70 → 190) it is
 * a disc spinning up. Same six lines either way.
 */
function tone(audio: BaseAudioContext, at: number, level: number, spec: ToneSpec): void {
  try {
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = spec.wave
    osc.frequency.setValueAtTime(spec.from, at)
    osc.frequency.exponentialRampToValueAtTime(spec.to, at + spec.seconds * 0.88)
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(spec.peak * level, at + 0.012)
    // An exponential ramp cannot reach zero — it is undefined at 0 — so it runs
    // to a floor and the node is stopped. Ramping to 0 silently does nothing in
    // some engines and throws in others.
    gain.gain.exponentialRampToValueAtTime(0.0001, at + spec.seconds)
    osc.connect(gain).connect(audio.destination)
    osc.start(at)
    osc.stop(at + spec.seconds + 0.02)
  } catch {
    /* an engine that refuses the ramp — the ceremony survives without it */
  }
}

/**
 * A bed of band-passed noise: surface noise, tape hiss, or a single click when
 * `seconds` is short enough.
 *
 * The buffer is built per call rather than cached, because it is under a second
 * of mono at the context's own rate — about 40 KB — and caching it would mean
 * holding a buffer tied to a context that may have been closed.
 */
function noise(audio: BaseAudioContext, at: number, level: number, spec: NoiseSpec): void {
  try {
    const frames = Math.max(1, Math.floor(audio.sampleRate * spec.seconds))
    const buffer = audio.createBuffer(1, frames, audio.sampleRate)
    const data = buffer.getChannelData(0)

    for (let i = 0; i < frames; i++) {
      // The bed itself.
      data[i] = (Math.random() * 2 - 1) * 0.22
      // Pops: short, and much louder than the hiss. Roughly 55 a second on
      // vinyl, and none at all on the other two — a CD that crackles is a
      // scratched CD, and the whole appeal of tape hiss is that it is smooth.
      //
      // ⚠️ Was 25/s at half this gain, and the honest verdict after living with
      // it was that you had to already know it was there. The failure mode in
      // the other direction is "broken speaker", and what separates the two is
      // DENSITY rather than loudness — so this doubles the count and lets the
      // user's own multiplier do the loudness.
      if (spec.pops > 0 && Math.random() < spec.pops) {
        const length = 40 + Math.floor(Math.random() * 90)
        const amplitude = 0.5 + Math.random() * 0.5
        for (let j = 0; j < length && i + j < frames; j++) {
          data[i + j] += amplitude * Math.exp(-j / 18) * (Math.random() * 2 - 1)
        }
      }
    }

    const source = audio.createBufferSource()
    source.buffer = buffer

    // A band-pass keeps it off both ends: the low end would fight the music's
    // bass, the top end is what makes noise sound like static rather than
    // vinyl. It is also the only thing separating the three beds from each
    // other — 1900 Hz is a groove, 4600 is tape, 520 is a plastic key.
    //
    // ⚠️ Vinyl's 2600/0.7 sat entirely in the region a first bar of music fills,
    // which is most of why it went unheard. Lower and wider leaves it some body
    // of its own without reaching the bass it must not fight.
    const filter = audio.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = spec.freq
    filter.Q.value = spec.q

    // A click has to arrive; a bed has to fade. The attack is a twentieth of
    // the length either way, which for 50ms is an edge and for 900ms is a swell.
    const attack = Math.min(0.05, spec.seconds * 0.06)
    const gain = audio.createGain()
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(spec.peak * level, at + attack)
    // Fades out under the music rather than stopping — the point is that it
    // hands over, not that it ends.
    gain.gain.exponentialRampToValueAtTime(0.0001, at + spec.seconds * 0.98)

    source.connect(filter).connect(gain).connect(audio.destination)
    source.start(at)
    source.stop(at + spec.seconds)
  } catch {
    /* ignore */
  }
}

/** Close the shared context — on teardown, so a hot reload doesn't stack them. */
/**
 * The countdown's tick — a metronome's wooden click, once on the 2 and once on
 * the 1 (James, 2026-09-10: "Have a sound on 2, 1 — is it called a metronome").
 *
 * Two short tones rather than a noise burst: a woodblock is a pitched knock
 * with a hard front edge, and a band of noise reads as a hiss. The 1 is a
 * little higher, the way a metronome marks the downbeat, so the ear hears "and
 * — GO" rather than two identical clicks. Well under a second, like every cue.
 */
const TICK: ToneSpec[] = [
  { kind: 'tone', at: 0, wave: 'sine', from: 1650, to: 1480, peak: 0.3, seconds: 0.07 },
  { kind: 'tone', at: 0, wave: 'triangle', from: 3300, to: 2900, peak: 0.1, seconds: 0.03 },
]

export function playCountTick(volume = 0.8, level = 1, downbeat = false): void {
  if (output === 'clip') {
    playClip(downbeat ? 'tick:down' : 'tick:up', tickParts(downbeat), gainOf(volume, level))
    return
  }
  const audio = ctx()
  if (!audio) return
  if (audio.state === 'suspended') void audio.resume().catch(() => {})
  const gain = gainOf(volume, level)
  if (gain <= 0) return
  const now = audio.currentTime
  for (const part of tickParts(downbeat)) tone(audio, now + part.at, gain, part)
  idleAfter(0.12)
}

/** The tick, a little higher on the 1 — the way a metronome marks the downbeat. */
function tickParts(downbeat: boolean): ToneSpec[] {
  const pitch = downbeat ? 1.26 : 1
  return TICK.map((part) => ({ ...part, from: part.from * pitch, to: part.to * pitch }))
}

/**
 * The double tap on Now Playing's machine (James, 2026-11-02: "If double
 * tapping the record in now playing then rewind 3 seconds with a scratchy
 * mixing sound"): the music jumps back three seconds under one of these.
 *
 * `scratch` is a DJ's hand on the record — three strokes, back, forward, back,
 * each a swept sawtooth (the music's pitch dragged) under a band of noise (the
 * stylus in the groove). `spool` is tape winding back: the key, a whine rising
 * as the reels speed up, the key again. Under a second, like every cue.
 */
const FX: Record<'scratch' | 'spool', CuePart[]> = {
  scratch: [
    { kind: 'tone', at: 0, wave: 'sawtooth', from: 380, to: 120, peak: 0.16, seconds: 0.16 },
    { kind: 'noise', at: 0, freq: 1500, q: 0.9, peak: 0.36, seconds: 0.16, pops: 0 },
    { kind: 'tone', at: 0.17, wave: 'sawtooth', from: 140, to: 460, peak: 0.14, seconds: 0.13 },
    { kind: 'noise', at: 0.17, freq: 1100, q: 0.9, peak: 0.3, seconds: 0.13, pops: 0 },
    { kind: 'tone', at: 0.31, wave: 'sawtooth', from: 520, to: 90, peak: 0.16, seconds: 0.24 },
    { kind: 'noise', at: 0.31, freq: 1700, q: 0.8, peak: 0.34, seconds: 0.24, pops: 0.0012 },
  ],
  spool: [
    { kind: 'noise', at: 0, freq: 700, q: 1.2, peak: 0.3, seconds: 0.05, pops: 0 },
    { kind: 'tone', at: 0.03, wave: 'triangle', from: 220, to: 900, peak: 0.1, seconds: 0.58 },
    { kind: 'noise', at: 0.04, freq: 4000, q: 0.7, peak: 0.2, seconds: 0.58, pops: 0 },
    { kind: 'noise', at: 0.62, freq: 600, q: 1.2, peak: 0.28, seconds: 0.05, pops: 0 },
  ],
}

/** How long a double-tap sound lasts — for the test that holds it to a second. */
export function fxSeconds(kind: keyof typeof FX): number {
  return Math.max(...FX[kind].map((part) => part.at + part.seconds))
}

/** The rewind's sound — see `FX`. Rides the app volume and the start-up sound's level. */
export function playRewindFx(kind: keyof typeof FX, volume = 0.8, level = 1): void {
  if (output === 'clip') {
    playClip(`fx:${kind}`, FX[kind], gainOf(volume, level))
    return
  }
  const audio = ctx()
  if (!audio) return
  if (audio.state === 'suspended') void audio.resume().catch(() => {})
  const gain = gainOf(volume, level)
  if (gain <= 0) return
  const now = audio.currentTime
  for (const part of FX[kind]) {
    if (part.kind === 'tone') tone(audio, now + part.at, gain, part)
    else noise(audio, now + part.at, gain, part)
  }
  idleAfter(fxSeconds(kind))
}

/** Each part clamped on its own, so a corrupt stored setting cannot produce a bang. */
function gainOf(volume: number, level: number): number {
  return Math.max(0, Math.min(1, volume)) * Math.max(0, Math.min(MAX_LEVEL, level))
}

/**
 * Put this file's `AudioContext` to sleep once a cue has finished.
 *
 * ⚠️ BECAUSE A RUNNING ONE MAY BE WHAT STOPS THE MUSIC IN THE BACKGROUND. iOS
 * treats Web Audio as something that may not play with the app off screen and
 * interrupts it as the app goes — and on 2026-09-10 the music (a plain `<audio>`
 * element, which iOS does let play on) was found already paused at the moment
 * the app was hidden, with no graph of our own built. This context was the one
 * piece of Web Audio still alive: created for the first needle drop and then
 * left running, making silence, for the rest of the session. It is only needed
 * for the second or so a cue lasts; the next cue resumes it (see the
 * `suspended` check in each player above).
 */
let idleTimer: ReturnType<typeof setTimeout> | null = null

function idleAfter(seconds: number): void {
  if (idleTimer !== null) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (!musicPlaying) sleep()
  }, (seconds + 0.25) * 1000)
}

/**
 * ⚠️ WHILE THE MUSIC PLAYS, THE CONTEXT STAYS AWAKE. WebKit counts this
 * context as one of the page's players, and iOS shows the page as PAUSED when
 * it is put to sleep — on the iPhone (2026-09-10) Control Centre showed the
 * play triangle over a song that was playing, because the context was
 * suspended a moment after the countdown and again on every trip to the
 * background. So it sleeps only when the music stops (`followMusic`, fed from
 * the player), and wakes when the music starts — after which Control Centre
 * showed the pause button over a playing song, as it should.
 */
let musicPlaying = false

export function followMusic(playing: boolean): void {
  if (output === 'clip') return
  if (playing === musicPlaying) return
  musicPlaying = playing
  if (!context) return
  if (playing) {
    if (context.state === 'suspended') void context.resume().catch(() => {})
  } else if (idleTimer === null) {
    sleep()
  }
}

function sleep(): void {
  if (context && context.state === 'running') void context.suspend().catch(() => {})
}

/** For the iPhone diagnostics: `none`, `running`, `suspended` or `closed`. */
export function effectsState(): string {
  if (output === 'clip') return 'clips'
  return context ? context.state : 'none'
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !musicPlaying) sleep()
  })
}

export function closeAudioContext(): void {
  try {
    void context?.close()
  } catch {
    /* ignore */
  }
  context = null
}

// ─── Clips: how the iPhone app plays a cue ────────────────────────────────
//
// ⚠️ ON THE IPHONE APP A CUE IS A RENDERED CLIP PLAYED THROUGH AN <audio>
// ELEMENT — NOT A LIVE AudioContext (2026-09-11). The phone's saved log found
// this file's context "interrupted" by iOS with the app in the background; with
// it the music stalled while the lock screen kept counting, and the crackle
// went silent for good, since an interrupted context only resumes inside a tap
// ("I would like to hear the crackle on disc change … doesn't seem to work on
// random play"). An <audio> element is what iOS keeps playing off screen — the
// music is two of them. So each cue is synthesised ONCE, by the same `tone` and
// `noise` as ever, into an OfflineAudioContext, kept as a WAV, and played like
// a song: on the lock screen too, and with no Web Audio left running at all.

let output: 'context' | 'clip' = 'context'

/** Switch how cues are played. The iPhone app asks for clips at start-up. */
export function setCueOutput(mode: 'context' | 'clip'): void {
  output = mode
  if (mode !== 'clip') return
  closeAudioContext()
  // Made now, while nothing is waiting on them, so the first needle drop is on time.
  for (const style of Object.keys(CUES) as DeckStyle[]) void clipFor(`cue:${style}`, CUES[style])
  void clipFor('tick:up', tickParts(false))
  void clipFor('tick:down', tickParts(true))
  for (const kind of Object.keys(FX) as (keyof typeof FX)[]) void clipFor(`fx:${kind}`, FX[kind])
}

/**
 * Clips are rendered this much louder than 1, so an element's volume — capped
 * at 1 by the spec — can still reach the level slider's 2×.
 */
const CLIP_HEADROOM = MAX_LEVEL
const clips = new Map<string, Promise<string | null>>()

function clipFor(key: string, parts: CuePart[]): Promise<string | null> {
  let made = clips.get(key)
  if (!made) {
    made = renderClip(parts).catch(() => null)
    clips.set(key, made)
  }
  return made
}

async function renderClip(parts: CuePart[]): Promise<string | null> {
  const Offline =
    window.OfflineAudioContext ??
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext
  if (!Offline) return null
  const rate = 44100
  const seconds = Math.max(...parts.map((part) => part.at + part.seconds)) + 0.05
  const offline = new Offline(1, Math.ceil(seconds * rate), rate)
  for (const part of parts) {
    if (part.kind === 'tone') tone(offline, part.at, CLIP_HEADROOM, part)
    else noise(offline, part.at, CLIP_HEADROOM, part)
  }
  return URL.createObjectURL(wav(await offline.startRendering()))
}

/** A mono buffer as a 16-bit PCM WAV. Exported for its test. */
export function wav(buffer: { sampleRate: number; getChannelData(channel: number): Float32Array }): Blob {
  const data = buffer.getChannelData(0)
  const rate = buffer.sampleRate
  const bytes = new ArrayBuffer(44 + data.length * 2)
  const view = new DataView(bytes)
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + data.length * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, data.length * 2, true)
  for (let i = 0; i < data.length; i++) {
    const sample = Math.max(-1, Math.min(1, data[i]))
    view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
  }
  return new Blob([bytes], { type: 'audio/wav' })
}

/** Three players, taken in turn, so a tick and a needle drop can overlap. */
const players: HTMLAudioElement[] = []
let turn = 0

/**
 * Where a clip goes instead of an `<audio>` element — the iPhone's native
 * engine (`lib/audioEngine.ts`), which owns the sound there.
 *
 * ⚠️ WITH THE ENGINE ON, NOTHING IN THE PAGE MAY PLAY, a cue included: a WebKit
 * player starting takes WebKit's own audio session, and two sessions in one
 * app interrupt each other (`ios/App/App/AppDelegate.swift`). The clip is still
 * rendered here, by the same `tone` and `noise`; only the playing moves.
 */
let clipSink: ((key: string, url: string, volume: number) => void) | null = null

export function setClipSink(fn: ((key: string, url: string, volume: number) => void) | null): void {
  clipSink = fn
}

/** A rendered clip by key (`cue:vinyl`, `tick:up`…), for the engine to keep. */
export function clipUrl(key: string): Promise<string | null> {
  if (key === 'tick:up' || key === 'tick:down') return clipFor(key, tickParts(key === 'tick:down'))
  if (key === 'fx:scratch' || key === 'fx:spool') return clipFor(key, FX[key.slice(3) as keyof typeof FX])
  const style = key.startsWith('cue:') ? (key.slice(4) as DeckStyle) : null
  return style ? clipFor(key, CUES[style] ?? CUES.vinyl) : Promise.resolve(null)
}

/**
 * The start-up cue's level as a clip plays it — the user's cue level (allowed
 * above 1) over the headroom the clips are rendered with. The app volume
 * multiplies it at the moment it plays.
 */
export function clipLevel(level: number): number {
  return Math.max(0, Math.min(MAX_LEVEL, level)) / CLIP_HEADROOM
}

function playClip(key: string, parts: CuePart[], gain: number): void {
  if (gain <= 0) return
  void clipFor(key, parts).then((url) => {
    if (!url) return
    if (clipSink) {
      clipSink(key, url, Math.max(0, Math.min(1, gain / CLIP_HEADROOM)))
      return
    }
    if (players.length === 0) {
      for (let i = 0; i < 3; i++) {
        const player = new Audio()
        player.preload = 'auto'
        player.setAttribute('data-jukebox-cue', '')
        players.push(player)
      }
    }
    const player = players[turn++ % players.length]
    if (player.src !== url) player.src = url
    player.volume = Math.max(0, Math.min(1, gain / CLIP_HEADROOM))
    try {
      player.currentTime = 0
    } catch { /* not loaded yet — it starts at 0 anyway */ }
    void player.play().catch(() => {})
  })
}
