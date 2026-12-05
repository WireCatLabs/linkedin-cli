interface Closeable {
  close: () => Promise<void>
}

/**
 * Hands what a command opened to the run's `track`, so a timeout or a signal closes it too (WC-LIFE-3), and answers
 * the one close the command and the runner share: SQLite refuses a second close, and the runner closes again at the end.
 */
export const tracked = (opened: Closeable, track: (closeable: Closeable) => void): (() => Promise<void>) => {
  let closing: Promise<void> | undefined
  const close = () => {
    closing ??= opened.close()
    return closing
  }
  track({ close })
  return close
}
