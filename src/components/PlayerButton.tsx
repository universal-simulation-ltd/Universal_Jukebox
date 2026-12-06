import { useState } from 'react'
import { DECKS } from '../lib/decks'
import { WheelSheet } from './ValueWheel'
import { MODE_LABELS, deckSettings, useSettingsStore } from '../stores/settingsStore'
import { DeckMiniature } from './Deck'
import { ModeButton } from './ModeButton'

// The machine on Now Playing, one tap at a time (James, 2026-10-03: "Add a
// button to cycle through the players"): vinyl, CD, cassette, reel-to-reel,
// jukebox, pocket player, automatic, and round again. Since 2026-12-06 a tap
// opens them on a wheel instead (James: "on all the rotating icons on click
// open up a drawer with a spinner like we did for x speed").
//
// The picture and the word are the machine ON NOW, not the next one — the row's
// other buttons all say what is, and a tap is how you find out what comes after.
// The long press on the deck itself (`DeckPicker`) is the way to jump straight
// to one. (A hold on this button used to open that picker too; since
// 2026-11-02 a hold on any button in the row edits the row — `PlayModes`.)

export default function PlayerButton() {
  const deck = useSettingsStore((s) => s.deck)
  const set = useSettingsStore((s) => s.set)
  const [picking, setPicking] = useState(false)
  const decks = deckSettings()
  const title = MODE_LABELS.player
  return (
    <>
      <ModeButton
        label={DECKS[deck].label}
        ariaLabel={`${title}, ${DECKS[deck].label}`}
        mode="player"
        onClick={() => setPicking(true)}
      >
        <DeckMiniature setting={deck} box={26} />
      </ModeButton>
      {picking && (
        <WheelSheet
          title={title}
          label={title}
          values={decks}
          value={deck}
          format={(d) => DECKS[d].label}
          onChange={(d) => set('deck', d)}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  )
}
