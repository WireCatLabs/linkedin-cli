import { expect, it } from "vitest"
import { DOCUMENTED_DOMAINS } from "../testing/documented-domains.js"
import { SNAPSHOT_DOMAINS } from "./manifest.js"

// A third party's live findings, cited in research.md (FIND-2971):
// https://github.com/activout/Activout.MemberData/blob/main/docs/api-findings.md
// and the owner's live snapshot of 2026-12-03, which named the login domain `login`.
const ANSWER_400_LIVE = ["EVENTS", "LOGIN", "EASYAPPLY_BLOCKING"]
const WORK_LIVE_UNDOCUMENTED = ["Events", "WHATSAPP_NUMBERS", "login"]

it("the --domain list is LinkedIn's documented domains, corrected only by the cited live findings", () => {
  expect(DOCUMENTED_DOMAINS).toHaveLength(66)
  const expected = [...DOCUMENTED_DOMAINS.filter((one) => !ANSWER_400_LIVE.includes(one)), ...WORK_LIVE_UNDOCUMENTED]
  expect([...SNAPSHOT_DOMAINS].sort()).toEqual(expected.sort())
})
