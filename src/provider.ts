import { providerNamed } from "@wirecat/cli-core"
import { IDENTITY } from "./identity.js"

// cli-core's registry holds linkedin as an import-only provider: every sync is a whole snapshot, written as an
// archive import is, and no messenger engine owns the account.
export const PROVIDER = (() => {
  const entry = providerNamed("linkedin")
  if (!entry) throw new Error("cli-core's provider registry has no linkedin entry; this CLI needs a newer cli-core")
  return { ...entry, command: IDENTITY.command, imported: true }
})()
