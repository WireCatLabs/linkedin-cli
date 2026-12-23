### Fixed

- **`sync` calls the copy complete only when it is.** A changelog longer than one read, a change the store refused
  or the read could not reach, and a row refused in the last snapshot round now give `complete: false`, an issue that says why and, where
  another run helps, the next step.
- **A changelog read that runs out of time keeps what it read**, and the next `sync` goes on from there at once. With a
  short `--timeout` it used to start from the beginning each time and never reach the snapshot.
- **A second `sync` of the same profile is refused while one runs** (`sync.running`). The two used to drop each other's
  pages.
- **`posts delete` whose answer was lost says the outcome is unknown**, not that LinkedIn refused it.
