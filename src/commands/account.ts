import { annotate } from "@wirecat/cli-base/commands"
import {
  type AccountRemoval,
  accountRemoveCommand,
  LOCAL_READ,
  LOCAL_WRITE,
  ProfileTokenStore,
} from "@wirecat/cli-core"
import { Command } from "commander"
import { configuration } from "../config.js"
import { IDENTITY } from "../identity.js"
import { PROVIDER } from "../provider.js"
import { checkpointFor } from "../sync.js"

const removal: AccountRemoval = {
  // LinkedIn's tokens are revoked only in the member's own LinkedIn settings, so nothing is revoked here.
  signOut: async (profile, { env, keyring }) => {
    const gone = new ProfileTokenStore({ app: IDENTITY, env, ...(keyring ? { keyring } : {}) }).remove(profile)
    return { revoked: null, removed: gone.length ? [`the LinkedIn token of ${profile}`] : [] }
  },
  // The round's position only; its pages are in the store, which --delete-data empties.
  stateFiles: (profile, { env }) => [checkpointFor(env, profile)],
}

/** `account remove --delete-data` is how a member's synced copy is deleted, as LinkedIn's terms ask on request. */
export const accountCommand = (): Command =>
  annotate(new Command("account"), { effects: LOCAL_READ })
    .description("this profile on this computer")
    .addCommand(
      accountRemoveCommand(IDENTITY, removal, {
        provider: PROVIDER.name,
        resolveSettings: configuration.resolveSettings,
        effects: LOCAL_WRITE,
      }),
    )
