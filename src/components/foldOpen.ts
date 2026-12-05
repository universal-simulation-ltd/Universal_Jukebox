import { createContext } from 'react'

/**
 * Whether the phone's folded drawer (`FoldUp`) around this is open; null when
 * there is no drawer (the desktop, where the row is always on show). The
 * drawer editor ends when its drawer closes (`PlayModes`).
 */
export const FoldOpen = createContext<boolean | null>(null)
