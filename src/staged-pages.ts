import { existsSync, readFileSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { writeSecurely } from "@wirecat/cli-base"

/**
 * A round's raw snapshot pages, kept beside its checkpoint in the profile's own state folder until the round is
 * imported. Not in wirecat.db: a CLI's own bookkeeping never enters it (cli-core ARCHITECTURE.md). cli-core's
 * `account remove` deletes the profile's checkpoint folder, so the pages go with or without --delete-data.
 */
export const stagedPages = (checkpoint: string) => {
  const folder = join(dirname(checkpoint), "sync-pages")
  const file = (start: number) => join(folder, `${start}.json`)
  return {
    folder,
    has: (start: number) => existsSync(file(start)),
    read: (start: number): string | undefined =>
      existsSync(file(start)) ? readFileSync(file(start), "utf8") : undefined,
    // writeSecurely makes a missing folder 0700 and the file 0600, written whole or not at all.
    write: (start: number, text: string) => writeSecurely(file(start), text, 0o600),
    drop: () => rmSync(folder, { recursive: true, force: true }),
  }
}
