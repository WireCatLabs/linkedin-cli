import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { memoryKeyring } from "@wirecat/cli-base"
import { syncAfterInstallCases } from "@wirecat/cli-core/testing"
import { beforeAll, describe, expect, it } from "vitest"
import { FAKE_TOKEN, fakeLinkedIn } from "./testing/fake-linkedin.js"
import { runCli } from "./testing/harness.js"

const keyring = memoryKeyring()
const home = mkdtempSync(join(tmpdir(), "lnkd-install-"))
const profile = { MESSAGING_STORE: join(home, "wirecat.db"), WCLNKD_STATE_DIR: join(home, "state") }

// session start records the profile's member, which sync needs before it calls LinkedIn.
beforeAll(async () => {
  const started = await runCli(["personal", "session", "start", "--json"], { keyring, env: profile, stdin: FAKE_TOKEN })
  expect(started.code, started.err).toBe(0)
})

describe("sync runs right after install, whatever the shared WireCat config holds", () => {
  for (const one of syncAfterInstallCases({
    sync: ["personal", "sync", "--max-pages", "2"],
    run: (argv, env) => runCli(argv, { keyring, service: fakeLinkedIn(), env: { ...profile, ...env } }),
    profileLevels: { variable: "WCLNKD_CONFIG_DIR", keys: ["sync"] },
  }))
    it(one.name, () => one.run())
})
