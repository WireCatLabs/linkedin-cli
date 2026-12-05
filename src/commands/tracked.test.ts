import { expect, it } from "vitest"
import { tracked } from "./tracked.js"

it("hands the run a close it may call after the command did, and the store closes once", async () => {
  let closes = 0
  const store = {
    close: async () => {
      closes += 1
      if (closes > 1) throw new Error("database is not open")
    },
  }
  const runner: { close: () => Promise<void> }[] = []
  const close = tracked(store, (closeable) => runner.push(closeable))
  await close()
  await Promise.all(runner.map((closeable) => closeable.close()))
  expect(runner).toHaveLength(1)
  expect(closes).toBe(1)
})
