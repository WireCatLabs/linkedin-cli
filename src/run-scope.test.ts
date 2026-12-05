import { Readable } from "node:stream"
import { neverAnswers, runScopeCases } from "@wirecat/cli-core/testing"
import { describe, it } from "vitest"
import { definition } from "./program.js"
import { FAKE_TOKEN, fakeLinkedIn } from "./testing/fake-linkedin.js"
import { signedIn } from "./testing/harness.js"

const stdin = () => Object.assign(Readable.from([FAKE_TOKEN]), { isTTY: false })

describe("each remote command runs inside cli-core's run", () => {
  const cases = runScopeCases({
    definition: definition(),
    commands: {
      "api member-authorizations": ["personal", "api", "member-authorizations"],
      "api member-snapshot-data": ["personal", "api", "member-snapshot-data", "--domain", "PROFILE"],
      "api member-change-logs": ["personal", "api", "member-change-logs", "--count", "10"],
      "session start": ["personal", "session", "start"],
      "session status": ["personal", "session", "status", "--check"],
    },
    skip: {
      "posts create": "cli-core's addContentCommands runs it in its run; src/posts.test.ts publishes",
      "posts delete": "cli-core's addContentCommands runs it in its run; src/posts.test.ts deletes",
      "mcp serve": "listens until stopped",
      doctor:
        "cli-core's appDoctorCommand answers --online outside a run of its own; drop this once core runs it inside",
      sync:
        "needs the member session start records in the state folder, which each case here replaces; sync.test.ts " +
        "checks its recorded run and its timeout",
      "search messages":
        "reads only the local store and never LinkedIn (cli-core labels it remote so its search is recorded); it " +
        "needs a profile session start made, which each case here replaces; src/messages.test.ts runs it",
    },
    answering: () => ({ keyring: signedIn(), fetch: fakeLinkedIn().fetch, stdin: stdin() }),
    silent: () => ({ keyring: signedIn(), fetch: neverAnswers, stdin: stdin() }),
  })
  for (const one of cases) it(one.name, () => one.run())
})
