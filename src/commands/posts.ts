import { retrying } from "@wirecat/cli-base/http"
import {
  addContentCommands,
  baseContext,
  type ContentDraft,
  type ContentPublisher,
  type ContentPublishing,
  type ContentRun,
  type ContentWriteOptions,
  openAppStore,
  openContentStore,
  Pacer,
  pacePathFor,
  recalledAccount,
} from "@wirecat/cli-core"
import { Command } from "commander"
import { configuration } from "../config.js"
import { contextOf, PACE, signInOf } from "../context.js"
import { IDENTITY } from "../identity.js"
import { serviceFetch } from "../linkedin/call.js"
import { linkedinPublisher } from "../linkedin/posts.js"
import { PROVIDER } from "../provider.js"
import { notPosting } from "../sign-in.js"
import { tracked } from "./tracked.js"
import { worded } from "./words.js"

/**
 * Share on LinkedIn offers these two audiences (https://learn.microsoft.com/en-us/linkedin/consumer/integrations/
 * self-serve/share-on-linkedin). No default: the owner names who sees each post (NEED-3007 C).
 */
export const PUBLISHING: ContentPublishing = {
  visibility: ["connections", "public"],
  visibilityRequired: true,
  attachments: ["link", "image", "video"],
}

/**
 * The account `session start` recorded for the profile: a posting profile's author. Read from the state folder, not
 * the keyring, so posts list and show read the copy with no sign-in and no network.
 */
const accountOf = (command: Command) => {
  const { env, profile } = contextOf(command)
  const recalled = recalledAccount(IDENTITY, PROVIDER.name, profile, env)?.account
  if (recalled) return { provider: PROVIDER.name, account: recalled }
  const { poster, variable } = signInOf(command)
  if (!poster) throw notPosting(profile, variable)
  return { provider: PROVIDER.name, account: poster.author }
}

/** LinkedIn's refusals of a post in this CLI's words; cli-core calls the publisher, so the words go in here. */
const inWords = (publisher: ContentPublisher, profile: string): ContentPublisher => {
  const say = <T>(work: Promise<T>) =>
    work.catch((error: unknown) => {
      throw worded(error, profile)
    })
  const { check, prepare } = publisher
  return {
    provider: publisher.provider,
    ...(check
      ? {
          // check is synchronous: cli-core calls it before asking, so it throws rather than rejects.
          check: (draft: ContentDraft) => {
            try {
              check(draft)
            } catch (error) {
              throw worded(error, profile)
            }
          },
        }
      : {}),
    ...(prepare
      ? { prepare: (draft: ContentDraft, options: ContentWriteOptions) => say(prepare(draft, options)) }
      : {}),
    publish: (draft, options) => say(publisher.publish(draft, options)),
    remove: (id, options) => say(publisher.remove(id, options)),
  }
}

const open = async (command: Command, { readOnly }: { readOnly: boolean }): Promise<ContentRun> => {
  const { env, profile, environment, track } = contextOf(command)
  const { store, account } = await openContentStore({
    app: IDENTITY,
    env,
    profile,
    readOnly,
    provider: PROVIDER.name,
    open: (at, options) =>
      openAppStore(at, { app: IDENTITY, provider: PROVIDER, readOnly: options?.readOnly ?? false }),
    account: () => accountOf(command),
  })
  const close = tracked(store, track)
  return {
    account,
    store,
    env,
    publishes: (invoked) => {
      const { poster, token, variable } = signInOf(invoked)
      if (!poster) throw notPosting(profile, variable)
      // The runner closes what it tracks on a timeout or a signal: that ends the wait for a video too.
      const stop = new AbortController()
      track({ close: async () => stop.abort() })
      return {
        publisher: inWords(
          linkedinPublisher({
            fetch: retrying(serviceFetch(environment), {
              pacer: new Pacer(pacePathFor(IDENTITY, profile, env), PACE),
              ...(environment.sleep ? { sleep: environment.sleep } : {}),
            }),
            token: () => token,
            author: poster.author,
            ...(environment.sleep ? { sleep: environment.sleep } : {}),
            signal: stop.signal,
          }),
          profile,
        ),
        app: IDENTITY,
        env,
        settings: () => baseContext(invoked, configuration.resolveSettings).settings,
      }
    },
    close,
  }
}

/**
 * cli-core's content commands for a channel that publishes on create: posts create|delete, and posts list|show from
 * the local copy, as LinkedIn lets a member token read no post back (FIND-2998).
 */
export const postsCommands = (): Command[] => {
  const holder = new Command(IDENTITY.command)
  addContentCommands(holder, { app: IDENTITY, open, publishes: PUBLISHING })
  return [...holder.commands]
}
