import { Readable } from "node:stream"
import { type KeyringStore, memoryKeyring, type SleepLike } from "@wirecat/cli-base"
import type { RunOptions } from "@wirecat/cli-core"
import type { ServiceEnvironment } from "../context.js"
import { run } from "../program.js"
import { FAKE_TOKEN, fakeLinkedIn } from "./fake-linkedin.js"

/** A keyring where profile `personal` is already signed in to the fake service; never the real one (WC-TEST-2). */
export const signedIn = (): KeyringStore => memoryKeyring({ "linkedin-cli:token:personal": FAKE_TOKEN })

export interface Ran {
  code: number
  out: string
  err: string
  /** stdout parsed, or the error object from stderr. */
  json: () => Record<string, unknown>
}

/** The CLI through its own `run()`, as a person or an agent types it, against the fake service (WC-TEST-6). */
export const runCli = async (
  argv: string[],
  {
    service = fakeLinkedIn(),
    keyring = signedIn(),
    stdin,
    env,
    answer,
    sleep = async () => {},
    now,
  }: {
    service?: { fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response> }
    keyring?: KeyringStore
    stdin?: string
    env?: NodeJS.ProcessEnv
    /** The owner's answer to a question; cli-core never asks under --json, so a test of `ask` leaves it out. */
    answer?: (question: string) => string | null
    sleep?: SleepLike
    /** The clock of sync's hourly and daily waits. */
    now?: () => Date
  } = {},
): Promise<Ran> => {
  const out: string[] = []
  const err: string[] = []
  const options: RunOptions & ServiceEnvironment = {
    streams: { data: (text) => out.push(text), diagnostic: (text) => err.push(text) },
    tty: false,
    keyring,
    fetch: service.fetch,
    sleep,
    ...(now ? { now } : {}),
    ...(env ? { env: { ...process.env, ...env } } : {}),
    ...(answer ? { answer } : {}),
    ...(stdin === undefined ? {} : { stdin: Object.assign(Readable.from([stdin]), { isTTY: false }) }),
  }
  const code = await run(argv, options)
  const text = { out: out.join(""), err: err.join("") }
  return { code, ...text, json: () => JSON.parse(text.out.trim() || text.err.trim()) as Record<string, unknown> }
}
