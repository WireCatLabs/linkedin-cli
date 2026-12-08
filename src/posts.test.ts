import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { memoryKeyring } from "@wirecat/cli-base"
import type { RunOptions } from "@wirecat/cli-core"
import { mcpOverStdio } from "@wirecat/cli-core/testing"
import { expect, it } from "vitest"
import { run } from "./program.js"
import { encodeSignIn } from "./sign-in.js"
import { FAKE_AUTHOR, FAKE_POST_TOKEN, FAKE_TOKEN, fakeLinkedIn } from "./testing/fake-linkedin.js"
import { fileOf, mp4, png } from "./testing/files.js"
import { runCli, signedIn } from "./testing/harness.js"

const POSTER = "personal-post"

/** `personal` reads data portability; `personal-post` holds a posting token, as session start keeps it. */
const bothProfiles = () =>
  memoryKeyring({
    "linkedin-cli:token:personal": FAKE_TOKEN,
    [`linkedin-cli:token:${POSTER}`]: encodeSignIn(FAKE_POST_TOKEN, { author: FAKE_AUTHOR, name: "Test Poster" }),
  })

const create = (...more: string[]) => [POSTER, "posts", "create", "--text", "Version 2 is out (beta) #release", ...more]

it("session start with a posting token keeps its author from /v2/userinfo, after memberAuthorizations refused it", async () => {
  const keyring = memoryKeyring()
  const service = fakeLinkedIn()
  const started = await runCli([POSTER, "session", "start", "--json"], { keyring, service, stdin: FAKE_POST_TOKEN })
  expect(started.json().item).toMatchObject({ verified: true, id: FAKE_AUTHOR, can: "posts", name: "Test Poster" })
  expect(service.calls.map((call) => call.path)).toEqual(["/rest/memberAuthorizations", "/v2/userinfo"])
  const kept = JSON.parse(keyring.get?.("linkedin-cli", `token:${POSTER}`) ?? "{}")
  expect(kept).toEqual({ token: FAKE_POST_TOKEN, can: "posts", author: FAKE_AUTHOR, name: "Test Poster" })
  const status = await runCli([POSTER, "session", "status", "--check", "--json"], { keyring, service })
  expect(status.json().item).toMatchObject({ verified: true, account: FAKE_AUTHOR })
})

it("a token neither API takes is refused at session start, and nothing is kept", async () => {
  const keyring = memoryKeyring()
  const service = fakeLinkedIn({ failWith: 403 })
  const refused = await runCli([POSTER, "session", "start", "--json"], { keyring, service, stdin: FAKE_POST_TOKEN })
  expect(refused.json()).toMatchObject({ error: { code: "authentication_error", reason: "session.token-refused" } })
  expect(service.calls.map((call) => call.path)).toEqual(["/rest/memberAuthorizations", "/v2/userinfo"])
  const status = await runCli([POSTER, "session", "status", "--json"], { keyring })
  expect(status.json().item).toMatchObject({ state: "missing" })
})

it("posts create --yes publishes once, and the copy keeps the whole text for posts list and show", async () => {
  const keyring = bothProfiles()
  const service = fakeLinkedIn()
  const made = await runCli([...create("--visibility", "connections", "--yes", "--json")], { keyring, service })
  expect(made.code).toBe(0)
  expect(made.json().item).toMatchObject({ post: { external_id: "urn:li:share:7001", visibility: "connections" } })
  expect(service.calls.map((call) => `${call.method} ${call.path}`)).toEqual(["POST /rest/posts"])
  expect(service.posts.get("urn:li:share:7001")).toMatchObject({ commentary: "Version 2 is out \\(beta\\) \\#release" })
  const listed = await runCli([POSTER, "posts", "list", "--json"], { keyring })
  expect(listed.json().items).toEqual([expect.objectContaining({ external_id: "urn:li:share:7001" })])
  const shown = await runCli([POSTER, "posts", "show", "urn:li:share:7001", "--json"], { keyring })
  expect(JSON.stringify(shown.json())).toContain("Version 2 is out (beta) #release")
})

it("posts create needs --visibility: LinkedIn's audience is never chosen for the owner", async () => {
  const service = fakeLinkedIn()
  const refused = await runCli(create("--yes", "--json"), { keyring: bothProfiles(), service })
  expect(refused.json()).toMatchObject({ error: { reason: "content.visibility" } })
  expect(service.calls).toEqual([])
})

it("posts create without a terminal and without --yes asks for confirmation and sends nothing", async () => {
  const service = fakeLinkedIn()
  const refused = await runCli(create("--visibility", "public", "--json"), { keyring: bothProfiles(), service })
  expect(refused.code).toBe(7)
  expect(refused.json()).toMatchObject({ error: { code: "confirmation_required" } })
  expect(service.calls).toEqual([])
})

it("posts.publish: deny stops posts create, as every post is public at once", async () => {
  const service = fakeLinkedIn()
  const config = join(process.env.WCLNKD_CONFIG_DIR ?? "", "config.json")
  mkdirSync(dirname(config), { recursive: true })
  writeFileSync(config, JSON.stringify({ profiles: { [POSTER]: { permissions: { "posts.publish": "deny" } } } }))
  try {
    const refused = await runCli(create("--visibility", "public", "--yes", "--json"), {
      keyring: bothProfiles(),
      service,
    })
    expect(refused.code).toBe(5)
    expect(refused.json()).toMatchObject({ error: { code: "permission_error" } })
    expect(service.calls).toEqual([])
  } finally {
    rmSync(config)
  }
})

it("WCLNKD_READ_ONLY refuses posts create and posts delete", async () => {
  const service = fakeLinkedIn()
  const env = { WCLNKD_READ_ONLY: "1" }
  const keyring = bothProfiles()
  expect((await runCli(create("--visibility", "public", "--yes", "--json"), { keyring, service, env })).code).toBe(5)
  expect(
    (await runCli([POSTER, "posts", "delete", "urn:li:share:1", "--allow-delete", "--yes"], { keyring, service, env }))
      .code,
  ).toBe(5)
  expect(service.calls).toEqual([])
})

it("posts create --dry-run names posts.create and posts.publish and sends nothing", async () => {
  const service = fakeLinkedIn()
  const preview = await runCli(create("--visibility", "public", "--dry-run", "--json"), {
    keyring: bothProfiles(),
    service,
  })
  expect(preview.code).toBe(0)
  const said = JSON.stringify(preview.json())
  for (const key of ["posts.create", "posts.publish"]) expect(said).toContain(key)
  expect(service.calls).toEqual([])
})

it("a data portability profile cannot post, and says how to set up a posting profile; nothing is sent", async () => {
  const service = fakeLinkedIn()
  const refused = await runCli(
    ["personal", "posts", "create", "--text", "x", "--visibility", "public", "--yes", "--json"],
    { keyring: signedIn(), service },
  )
  expect(refused.json()).toMatchObject({ error: { code: "authentication_error", reason: "session.not-posting" } })
  expect(JSON.stringify(refused.json())).toContain("Share on LinkedIn")
  expect(service.calls).toEqual([])
})

it("a posting profile cannot sync or read the api group, and says why; nothing is sent", async () => {
  const service = fakeLinkedIn()
  for (const words of [["sync"], ["api", "member-authorizations"]]) {
    const refused = await runCli([POSTER, ...words, "--json"], { keyring: bothProfiles(), service })
    expect(refused.json()).toMatchObject({ error: { reason: "session.posting-only" } })
  }
  expect(service.calls).toEqual([])
})

it("posts delete needs --allow-delete, deletes for good, and the copy then holds the post as deleted", async () => {
  const keyring = bothProfiles()
  const service = fakeLinkedIn()
  expect((await runCli(create("--visibility", "connections", "--yes", "--json"), { keyring, service })).code).toBe(0)
  const words = [POSTER, "posts", "delete", "urn:li:share:7001", "--yes", "--json"]
  expect((await runCli(words, { keyring, service })).json()).toMatchObject({ error: { param: "--allow-delete" } })
  const deleted = await runCli([...words, "--allow-delete"], { keyring, service })
  expect(deleted.json()).toMatchObject({ item: { deleted: true } })
  expect(service.posts.size).toBe(0)
  const again = await runCli([...words, "--allow-delete"], { keyring, service })
  expect(again.json()).toMatchObject({ error: { code: "not_found" } })
  expect(service.calls.filter((call) => call.method === "DELETE")).toHaveLength(1)
})

it("a video post's ugcPost id, as LinkedIn answered it live, is listed, shown and deleted like a share", async () => {
  const keyring = bothProfiles()
  const service = fakeLinkedIn()
  const made = await runCli(
    create("--visibility", "connections", "--video", fileOf("clip.mp4", mp4()), "--yes", "--json"),
    {
      keyring,
      service,
    },
  )
  const id = (made.json().item as { post: { external_id: string } }).post.external_id
  expect(id).toMatch(/^urn:li:ugcPost:\d+$/)
  expect((await runCli([POSTER, "posts", "list", "--json"], { keyring })).json().items).toEqual([
    expect.objectContaining({ external_id: id }),
  ])
  const shown = await runCli([POSTER, "posts", "show", id, "--json"], { keyring })
  expect(JSON.stringify(shown.json())).toContain("Version 2 is out (beta) #release")
  const words = [POSTER, "posts", "delete", id, "--allow-delete", "--yes", "--json"]
  expect((await runCli(words, { keyring, service })).json()).toMatchObject({ item: { deleted: true } })
  expect(service.posts.size).toBe(0)
  expect((await runCli(words, { keyring, service })).json()).toMatchObject({ error: { code: "not_found" } })
  expect(service.calls.filter((call) => call.method === "DELETE")).toHaveLength(1)
})

it("a refusal below the commands gets its flag and its command here: --title, session start", async () => {
  const keyring = bothProfiles()
  const service = fakeLinkedIn()
  const untitled = await runCli(
    create("--visibility", "public", "--link", "https://example.com/n", "--yes", "--json"),
    {
      keyring,
      service,
    },
  )
  expect(untitled.json()).toMatchObject({ error: { param: "--title" } })
  expect((untitled.json().error as { message: string }).message).toContain("(--title)")
  const expired = memoryKeyring({
    [`linkedin-cli:token:${POSTER}`]: encodeSignIn("expired0token", { author: FAKE_AUTHOR }),
  })
  const refused = await runCli(create("--visibility", "public", "--yes", "--json"), { keyring: expired, service })
  expect(refused.json()).toMatchObject({ error: { reason: "session.expired" } })
  expect((refused.json().error as { message: string }).message).toContain(`run \`lnkd ${POSTER} session start\` again`)
})

it("a 5xx on create is outcome_unknown, sent once and never again", async () => {
  const service = fakeLinkedIn()
  service.failNext(503)
  const unknown = await runCli(create("--visibility", "connections", "--yes", "--json"), {
    keyring: bothProfiles(),
    service,
  })
  expect(unknown.json()).toMatchObject({ error: { code: "outcome_unknown" } })
  expect(service.calls).toHaveLength(1)
})

it("--text-file reads the post's text from a file", async () => {
  const service = fakeLinkedIn()
  const path = join(process.env.TMPDIR ?? "/tmp", "post.md")
  writeFileSync(path, "From a file\n")
  const made = await runCli([POSTER, "posts", "create", "--text-file", path, "--visibility", "public", "--yes"], {
    keyring: bothProfiles(),
    service,
  })
  expect(made.code).toBe(0)
  expect(service.posts.get("urn:li:share:7001")).toMatchObject({ commentary: "From a file\n", visibility: "PUBLIC" })
})

it("no MCP tool posts: posts create and delete are a person's commands (NEED-2994 A)", async () => {
  const service = fakeLinkedIn()
  const mcp = await mcpOverStdio((streams) =>
    run([POSTER, "mcp", "serve"], {
      tty: false,
      keyring: bothProfiles(),
      fetch: service.fetch,
      ...streams,
    } as RunOptions),
  )
  try {
    const found = await mcp.call("lnkd_tools_search", { query: "posts create" })
    expect(JSON.stringify(found.body)).not.toMatch(/posts (create|delete)/)
    for (const command of ["posts create", "posts delete"]) {
      const tried = await mcp.call("lnkd_write", {
        command,
        arguments: { text: "x", visibility: "public", post: "urn:li:share:1", allow_delete: true },
      })
      expect(JSON.stringify(tried.body)).not.toContain("operation_id")
    }
    expect(service.calls).toEqual([])
  } finally {
    expect(await mcp.close()).toBe(0)
  }
})

it("WCLNKD_TOKEN is a data portability token: posting needs a profile signed in with session start", async () => {
  const service = fakeLinkedIn()
  const refused = await runCli(create("--visibility", "public", "--yes", "--json"), {
    keyring: memoryKeyring(),
    service,
    env: { WCLNKD_TOKEN: FAKE_POST_TOKEN },
  })
  expect(refused.json()).toMatchObject({ error: { reason: "session.not-posting" } })
  expect(service.calls).toEqual([])
})

it("a 429 on create is resent once, after LinkedIn refused it, and posts once", async () => {
  const service = fakeLinkedIn({ throttleOnce: 1 })
  const made = await runCli(create("--visibility", "connections", "--yes", "--json"), {
    keyring: bothProfiles(),
    service,
  })
  expect(made.code).toBe(0)
  expect(service.calls.filter((call) => call.path === "/rest/posts")).toHaveLength(2)
  expect(service.posts.size).toBe(1)
})

it("a 4xx on create is a refusal: nothing posted, not outcome_unknown", async () => {
  const service = fakeLinkedIn()
  service.failNext(400)
  const refused = await runCli(create("--visibility", "connections", "--yes", "--json"), {
    keyring: bothProfiles(),
    service,
  })
  expect(refused.json()).toMatchObject({ error: { code: "validation_error", reason: "posts.refused" } })
  expect(service.posts.size).toBe(0)
})

it("posts.delete.force: deny stops posts delete before its request", async () => {
  const keyring = bothProfiles()
  const service = fakeLinkedIn()
  expect((await runCli(create("--visibility", "public", "--yes"), { keyring, service })).code).toBe(0)
  const config = join(process.env.WCLNKD_CONFIG_DIR ?? "", "config.json")
  mkdirSync(dirname(config), { recursive: true })
  writeFileSync(config, JSON.stringify({ profiles: { [POSTER]: { permissions: { "posts.delete.force": "deny" } } } }))
  try {
    const refused = await runCli(
      [POSTER, "posts", "delete", "urn:li:share:7001", "--allow-delete", "--yes", "--json"],
      { keyring, service },
    )
    expect(refused.code).toBe(5)
    expect(service.calls.filter((call) => call.method === "DELETE")).toEqual([])
  } finally {
    rmSync(config)
  }
})

it("session status --check on an expired posting token says how to make a posting token", async () => {
  const keyring = memoryKeyring({
    [`linkedin-cli:token:${POSTER}`]: encodeSignIn("expired0token", { author: FAKE_AUTHOR }),
  })
  const service = fakeLinkedIn()
  const checked = await runCli([POSTER, "session", "status", "--check", "--json"], { keyring, service })
  expect(checked.json()).toMatchObject({ error: { reason: "session.expired" } })
  expect(JSON.stringify(checked.json())).toContain("w_member_social")
  expect(service.calls.map((call) => call.path)).toEqual(["/v2/userinfo"])
})

it("WCLNKD_TOKEN cannot hold a saved posting sign-in", async () => {
  const refused = await runCli(create("--visibility", "public", "--yes", "--json"), {
    keyring: memoryKeyring(),
    env: { WCLNKD_TOKEN: encodeSignIn(FAKE_POST_TOKEN, { author: FAKE_AUTHOR }) },
  })
  expect(refused.json()).toMatchObject({ error: { reason: "session.unreadable" } })
})

it("posts create carries a link, a photo with its alt text, or a video, and posts list pages the copy", async () => {
  const keyring = bothProfiles()
  const service = fakeLinkedIn()
  const runs = [
    ["--link", "https://example.com/notes", "--title", "Notes"],
    ["--photo", fileOf("chart.png", png()), "--photo-alt", "A chart"],
    ["--video", fileOf("clip.mp4", mp4())],
  ]
  for (const more of runs)
    expect((await runCli(create("--visibility", "public", "--yes", ...more), { keyring, service })).code).toBe(0)
  const bodies = [...service.posts.values()].map((body) => body.content)
  expect(bodies).toEqual([
    { article: { source: "https://example.com/notes", title: "Notes" } },
    { media: { id: expect.stringMatching(/^urn:li:image:/), altText: "A chart" } },
    { media: { id: expect.stringMatching(/^urn:li:video:/) } },
  ])
  const page = await runCli([POSTER, "posts", "list", "--limit", "2", "--page", "2", "--json"], { keyring })
  expect(page.json().items).toHaveLength(1)
})

it("posts search finds the copy's posts by their words, and says that meaning waits for wcat sync", async () => {
  const keyring = bothProfiles()
  const service = fakeLinkedIn()
  const post = (text: string) => [POSTER, "posts", "create", "--text", text, "--visibility", "public", "--yes"]
  for (const text of ["Hiring a gardener for the spring", "Gardens of Valencia in spring", "Quarterly numbers"])
    expect((await runCli(post(text), { keyring, service })).code).toBe(0)
  const search = async (...more: string[]) => {
    const answer = await runCli([POSTER, "posts", "search", ...more, "--json"], { keyring })
    return answer.json() as { items: { external_id: string; found_by: string[] }[]; missing?: unknown }
  }
  const ids = ({ items }: { items: { external_id: string }[] }) => items.map((item) => item.external_id).sort()
  const found = await search("spring")
  expect(ids(found)).toEqual(["urn:li:share:7001", "urn:li:share:7002"])
  expect(found.items[0]?.found_by).toEqual(["words"])
  expect(JSON.stringify(found.missing)).toContain("wcat sync")
  expect(ids(await search("gardener", "--exact"))).toEqual(["urn:li:share:7001"])
  const page = await runCli([POSTER, "posts", "search", "spring", "--limit", "1", "--page", "2", "--json"], { keyring })
  expect(page.json().items).toHaveLength(1)
})

it("LinkedIn posts now or not at all: --at-time, update, publish and unpublish are refused before any request", async () => {
  const keyring = bothProfiles()
  const service = fakeLinkedIn()
  const refusals = [
    create("--visibility", "public", "--yes", "--at-time", "2027-01-01T09:00:00Z", "--json"),
    [POSTER, "posts", "update", "urn:li:share:1", "--text", "x", "--yes", "--json"],
    [POSTER, "posts", "publish", "urn:li:share:1", "--yes", "--json"],
    [POSTER, "posts", "unpublish", "urn:li:share:1", "--yes", "--json"],
  ]
  for (const argv of refusals) expect((await runCli(argv, { keyring, service })).code).not.toBe(0)
  expect(service.calls).toEqual([])
})
