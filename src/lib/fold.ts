/** Letters NFD does not take apart, written plainly. */
const PLAIN: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i' }

/**
 * Fold a string for searching: lower case, accents stripped, punctuation
 * flattened to spaces.
 *
 * Accents ARE folded here even though `albumKey` deliberately does not fold
 * them. The two are doing opposite jobs: a key must never merge two records
 * that are genuinely different, while a search box must find "Bjork" when the
 * tag says "Björk". Being wrong costs a duplicate album in one case and a
 * missed result in the other, and only one of those is recoverable.
 *
 * ⚠️ EVERY ALPHABET IS KEPT, not only a to z (2026-12-25). Anything else used
 * to be flattened to a space, so a Cyrillic, Greek, Japanese or Arabic title
 * folded to nothing: searching for one listed the whole library, and a backup
 * could not put those songs back on their shelves. Letters that NFD does not
 * take apart (ø, ł, ß, ı) are written plainly here, and an apostrophe is dropped
 * rather than spaced, so "dont" finds "Don’t".
 */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    // Escaped rather than written as literal combining marks: the class is
    // invisible in an editor and does not survive every copy-paste intact.
    // Only the marks Latin, Greek and Cyrillic use: other scripts' marks are
    // part of the word.
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[øłđßæœı]/g, (c) => PLAIN[c])
    .replace(/['’‘ʼ`´]/g, '')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim()
}
