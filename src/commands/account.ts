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
import { REVOKE_PAGE } from "../linkedin/http.js"
import { PROVIDER } from "../provider.js"

// cli-core removes the profile's checkpoint folder in both modes, and with it a round's staged pages (staged-pages.ts).
const removal: AccountRemoval = {
  // LinkedIn has no revoke call for this token; the member removes the app at REVOKE_PAGE, so nothing is revoked here.
  signOut: async (profile, { env, keyring }) => {
    const gone = new ProfileTokenStore({ app: IDENTITY, env, ...(keyring ? { keyring } : {}) }).remove(profile)
    return { revoked: null, removed: gone.length ? [`the LinkedIn token of ${profile}`] : [] }
  },
}

/**
 * `account remove --delete-data` is how a member's synced copy is deleted, as LinkedIn's terms ask on request. The
 * token stays valid at LinkedIn until the member removes the app at {@link REVOKE_PAGE}.
 */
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
