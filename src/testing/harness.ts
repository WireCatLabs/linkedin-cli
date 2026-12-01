import { rmSync } from "node:fs"
import { Readable } from "node:stream"
import { type KeyringStore, memoryKeyring, type SleepLike } from "@wirecat/cli-base"
import { pacePathFor, type RunOptions } from "@wirecat/cli-core"
import type { ServiceEnvironment } from "../context.js"
import { IDENTITY } from "../identity.js"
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
    sleep,
  }: {
    service?: { fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response> }
    keyring?: KeyringStore
    stdin?: string
    env?: NodeJS.ProcessEnv
    /** The owner's answer to a question; cli-core never asks under --json, so a test of `ask` leaves it out. */
    answer?: (question: string) => string | null
    /** In place of a real wait; a test of LinkedIn's 429 records the waits instead. */
    sleep?: SleepLike
  } = {},
): Promise<Ran> => {
  const out: string[] = []
  const err: string[] = []
  const pace = pacePathFor(IDENTITY, argv[0] ?? "", { ...process.env, ...env })
  const options: RunOptions & ServiceEnvironment = {
    streams: { data: (text) => out.push(text), diagnostic: (text) => err.push(text) },
    tty: false,
    keyring,
    // A run of many reads goes past the pace's burst, and the rest would wait for real.
    fetch: (input, init) => {
      rmSync(pace, { force: true })
      return service.fetch(input, init)
    },
    ...(env ? { env: { ...process.env, ...env } } : {}),
    ...(answer ? { answer } : {}),
    ...(sleep ? { sleep } : {}),
    ...(stdin === undefined ? {} : { stdin: Object.assign(Readable.from([stdin]), { isTTY: false }) }),
  }
  const code = await run(argv, options)
  const text = { out: out.join(""), err: err.join("") }
  return { code, ...text, json: () => JSON.parse(text.out.trim() || text.err.trim()) as Record<string, unknown> }
}
