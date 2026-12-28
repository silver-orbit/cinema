/** `DH` and 7 digits. Banks may add text around it, but never more digits. */
const TRANSFER_NOTE = /DH\d{7}(?!\d)/g;

function notesIn(text: string) {
  return new Set(text.toUpperCase().match(TRANSFER_NOTE));
}

/**
 * Whether the text from a bank receipt names a payment of the order. Text with several different
 * notes never matches, so one request cannot try many guesses.
 */
export function matchesTransferNote(text: string, expected: readonly string[]): boolean {
  const [note, ...others] = notesIn(text);
  if (!note || others.length) return false;
  return expected.some((value) => notesIn(value).has(note));
}
