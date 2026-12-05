import type { SleepLike } from "@wirecat/cli-base"
import {
  type BaseEnvironment,
  baseContext,
  environmentOf,
  type GlobalFlags,
  ProfileTokenStore,
  refuseOffline,
} from "@wirecat/cli-core"
import type { Command } from "commander"
import { configuration } from "./config.js"
import { IDENTITY, SERVICE } from "./identity.js"
import { postingOnly, type SignIn, signInFrom } from "./sign-in.js"

/** What a test hands `run()` beside cli-core's own: the fake service in place of the network (WC-ARCH-10). */
export interface ServiceEnvironment extends BaseEnvironment {
  fetch?: typeof fetch
  sleep?: SleepLike
  /** The clock sync's hourly and daily waits read. */
  now?: () => Date
}

// LinkedIn publishes no number, only a daily limit per app and per member that resets at midnight UTC and answers 429
// past it (https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/rate-limits). A snapshot is a few
// dozen pages, so a slow, nearly serial pace costs a sync little and keeps far from that limit.
export const PACE = { perMinute: 30, burst: 3 }

/**
 * Settings, keyring and the run come from cli-core's `baseContext` and nowhere else: a command that resolves settings
 * on its own skips `--timeout`, the run record and the profile's permissions (WC-LIFE-5, WC-LIFE-15).
 */
export const contextOf = (command: Command) => {
  const base = baseContext(command, configuration.resolveSettings)
  return {
    ...base,
    environment: environmentOf<ServiceEnvironment>(command),
    flags: command.optsWithGlobals<GlobalFlags>(),
    profile: base.settings.profile,
    tokens: new ProfileTokenStore({
      app: IDENTITY,
      env: base.env,
      keyring: base.keyring,
      warn: base.renderer.warn,
    }),
  }
}

/** The profile's sign-in, or an authentication error that says how to sign in. Read before any request. */
export const signInOf = (command: Command): SignIn => {
  const { profile, tokens } = contextOf(command)
  refuseOffline(command, SERVICE)
  const saved = tokens.read(profile)
  return saved ? signInFrom(saved, tokens.variable) : { token: tokens.need(profile) }
}

/** The data portability token of the profile; a posting profile's is refused before it reaches LinkedIn. */
export const tokenOf = (command: Command): string => {
  const signIn = signInOf(command)
  if (signIn.poster) throw postingOnly(contextOf(command).profile)
  return signIn.token
}
