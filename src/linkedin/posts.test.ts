import { isCliError } from "@wirecat/cli-base"
import { contentPublishContract } from "@wirecat/cli-core/testing"
import { describe, expect, it } from "vitest"
import { PUBLISHING } from "../commands/posts.js"
import { FAKE_AUTHOR, FAKE_POST_TOKEN, FAKE_TOKEN, fakeLinkedIn } from "../testing/fake-linkedin.js"
import { fileOf, mp4, png } from "../testing/files.js"
import { linkedinPublisher, littleText, POSTS_VERSION, posterOf } from "./posts.js"

const publisherOver = (service: ReturnType<typeof fakeLinkedIn>, token = FAKE_POST_TOKEN) =>
  linkedinPublisher({ fetch: service.fetch, token: () => token, author: FAKE_AUTHOR, now: () => Date.UTC(2026, 11, 5) })

const failure = async (act: () => Promise<unknown>) => {
  try {
    await act()
  } catch (error) {
    return error
  }
  throw new Error("expected a failure")
}

const operation = { operationId: "test-1" }

describe("contentPublishContract over the adapter and the strict fake", () => {
  for (const { name, run } of contentPublishContract(() => {
    const service = fakeLinkedIn()
    return {
      publisher: publisherOver(service),
      visibility: "connections",
      publishing: PUBLISHING,
      files: { image: fileOf("chart.png", png()), video: fileOf("clip.mp4", mp4()) },
      link: { url: "https://acme-test.org/release", title: "Version 2" },
      loseNextAnswer: service.loseNextAnswer,
      failNext: service.failNext,
      requests: () => service.calls.length,
    }
  }))
    it(name, () => run())
})

it("escapes all fifteen reserved characters of little text, so none starts an element", () => {
  expect(littleText("a|b{c}d@e[f]g(h)i<j>k#l\\m*n_o~p")).toBe(
    "a\\|b\\{c\\}d\\@e\\[f\\]g\\(h\\)i\\<j\\>k\\#l\\\\m\\*n\\_o\\~p",
  )
})

it("a text post is one POST /rest/posts with the version, the author, the escaped text and the audience", async () => {
  const service = fakeLinkedIn()
  const post = await publisherOver(service).publish({ body: "Ship (v2) #release", visibility: "public" }, operation)
  expect(post).toMatchObject({ externalId: "urn:li:share:7001", status: "published", visibility: "public" })
  expect(post.body).toBe("Ship (v2) #release")
  expect(service.calls).toHaveLength(1)
  expect(service.calls[0]?.headers).toMatchObject({
    authorization: `Bearer ${FAKE_POST_TOKEN}`,
    "linkedin-version": POSTS_VERSION,
    "x-restli-protocol-version": "2.0.0",
  })
  expect(service.posts.get("urn:li:share:7001")).toMatchObject({
    author: FAKE_AUTHOR,
    commentary: "Ship \\(v2\\) \\#release",
    visibility: "PUBLIC",
    lifecycleState: "PUBLISHED",
  })
  expect(service.refusals).toEqual([])
})

it("a link post sends the card's title, and a link without one is refused before any request", async () => {
  const service = fakeLinkedIn()
  const publisher = publisherOver(service)
  const link = { url: "https://acme-test.org/release", title: "Version 2" }
  const post = await publisher.publish({ body: "Read this", visibility: "connections", link }, operation)
  expect(service.posts.get(post.externalId)?.content).toEqual({ article: { source: link.url, title: link.title } })
  const refused = await failure(async () => publisher.check?.({ link: { url: link.url }, visibility: "connections" }))
  expect(refused).toMatchObject({ details: { option: "title" } })
  expect((refused as Error).message).not.toContain("--")
  expect(service.calls).toHaveLength(1)
})

it("a photo goes to the upload host with the token, as live, and the post carries its URN and alt text", async () => {
  const service = fakeLinkedIn()
  const publisher = publisherOver(service)
  const draft = {
    body: "Chart",
    visibility: "connections",
    media: { kind: "image" as const, path: fileOf("a.png", png()), alt: "Sales" },
  }
  publisher.check?.(draft)
  const ready = await publisher.prepare?.(draft, operation)
  const post = await publisher.publish(ready ?? draft, operation)
  const put = service.calls.find((call) => call.method === "PUT")
  expect(put).toMatchObject({ host: "www.linkedin.com", headers: { authorization: `Bearer ${FAKE_POST_TOKEN}` } })
  expect(service.posts.get(post.externalId)?.content).toEqual({
    media: { id: ready?.media?.externalId, altText: "Sales" },
  })
})

it("a video over 4 MiB goes up in parts without the token, finalized with each ETag in part order", async () => {
  const service = fakeLinkedIn()
  const publisher = publisherOver(service)
  const draft = {
    body: "Demo",
    visibility: "connections",
    media: { kind: "video" as const, path: fileOf("v.mp4", mp4({ bytes: 9 * 1024 * 1024 })) },
  }
  publisher.check?.(draft)
  const ready = await publisher.prepare?.(draft, operation)
  await publisher.publish(ready ?? draft, operation)
  const parts = service.calls.filter((call) => call.method === "PUT")
  expect(parts.map((call) => call.bytes)).toEqual([4 * 1024 * 1024, 4 * 1024 * 1024, 1024 * 1024])
  for (const part of parts) expect(part.headers.authorization).toBeUndefined()
  const finalize = service.calls.find((call) => call.query.action === "finalizeUpload")
  expect(finalize?.json).toMatchObject({
    finalizeUploadRequest: { uploadedPartIds: [0, 1, 2].map((at) => `etag-D1-${at}`), uploadToken: "" },
  })
  expect(service.refusals).toEqual([])
})

it("a video post waits until LinkedIn says AVAILABLE, is a ugcPost as live, and a second delete is already gone", async () => {
  const service = fakeLinkedIn({ videoProcessing: 2 })
  const waits: number[] = []
  const publisher = linkedinPublisher({
    fetch: service.fetch,
    token: () => FAKE_POST_TOKEN,
    author: FAKE_AUTHOR,
    sleep: async (ms) => {
      waits.push(ms)
    },
  })
  const draft = {
    body: "Demo",
    visibility: "connections",
    media: { kind: "video" as const, path: fileOf("v.mp4", mp4()) },
  }
  const ready = await publisher.prepare?.(draft, operation)
  const reads = service.calls.filter((call) => call.method === "GET" && call.path.startsWith("/rest/videos/"))
  expect(reads).toHaveLength(3)
  expect(reads[0]?.path).toBe(`/rest/videos/${encodeURIComponent(ready?.media?.externalId ?? "")}`)
  expect(reads[0]?.headers).toMatchObject({
    authorization: `Bearer ${FAKE_POST_TOKEN}`,
    "linkedin-version": POSTS_VERSION,
  })
  expect(waits).toEqual([5000, 5000])
  const post = await publisher.publish(ready ?? draft, operation)
  expect(post.externalId).toMatch(/^urn:li:ugcPost:\d+$/)
  await publisher.remove(post.externalId, operation)
  await publisher.remove(post.externalId, operation)
  const deletes = service.calls.filter((call) => call.method === "DELETE")
  expect(deletes.map((call) => decodeURIComponent(call.path))).toEqual([
    `/rest/posts/${post.externalId}`,
    `/rest/posts/${post.externalId}`,
  ])
  expect(service.posts.size).toBe(0)
})

it("a video LinkedIn fails to process, or still processes after two minutes, posts nothing", async () => {
  const failed = fakeLinkedIn({ videoFails: true })
  const draft = {
    body: "Demo",
    visibility: "connections",
    media: { kind: "video" as const, path: fileOf("v.mp4", mp4()) },
  }
  const refused = await failure(async () => publisherOver(failed).prepare?.(draft, operation))
  expect(refused).toMatchObject({ details: { reason: "posts.video-failed", sent: false } })
  const slow = fakeLinkedIn({ videoProcessing: 1000 })
  const publisher = linkedinPublisher({
    fetch: slow.fetch,
    token: () => FAKE_POST_TOKEN,
    author: FAKE_AUTHOR,
    sleep: async () => {},
  })
  const waited = await failure(async () => publisher.prepare?.(draft, operation))
  expect(waited).toMatchObject({ details: { reason: "posts.video-processing", sent: false } })
  expect(slow.calls.filter((call) => call.method === "GET")).toHaveLength(25)
  expect(failed.posts.size + slow.posts.size).toBe(0)
})

it("a token that may not read the video's status posts at once, and a run that stops ends the wait", async () => {
  const denied = fakeLinkedIn({ videoStatusDenied: true })
  const draft = {
    body: "Demo",
    visibility: "connections",
    media: { kind: "video" as const, path: fileOf("v.mp4", mp4()) },
  }
  const publisher = publisherOver(denied)
  const ready = await publisher.prepare?.(draft, operation)
  expect(denied.calls.filter((call) => call.method === "GET")).toHaveLength(1)
  await publisher.publish(ready ?? draft, operation)
  expect(denied.posts.size).toBe(1)
  const slow = fakeLinkedIn({ videoProcessing: 1000 })
  const stop = new AbortController()
  const stopping = linkedinPublisher({
    fetch: slow.fetch,
    token: () => FAKE_POST_TOKEN,
    author: FAKE_AUTHOR,
    signal: stop.signal,
    sleep: async () => stop.abort(),
  })
  await failure(async () => stopping.prepare?.(draft, operation))
  expect(slow.calls.filter((call) => call.method === "GET")).toHaveLength(1)
})

it("a post whose video LinkedIn has not finished says to try again, and nothing was posted", async () => {
  const service = fakeLinkedIn({ videoNotReady: true })
  const publisher = publisherOver(service)
  const draft = {
    body: "Demo",
    visibility: "connections",
    media: { kind: "video" as const, path: fileOf("v.mp4", mp4()) },
  }
  const ready = await publisher.prepare?.(draft, operation)
  const refused = await failure(() => publisher.publish(ready ?? draft, operation))
  expect(refused).toMatchObject({ code: "validation_error", details: { status: 400 } })
  expect((refused as Error).message).toContain("again in a minute uploads the video again")
  expect(service.posts.size).toBe(0)
})

it("an upload address on another host is refused before a byte or the token goes there (SEC-211)", async () => {
  const service = fakeLinkedIn({ uploadHost: "uploads.example.net" })
  const publisher = publisherOver(service)
  const draft = { visibility: "connections", media: { kind: "image" as const, path: fileOf("a.png", png()) } }
  const refused = await failure(async () => publisher.prepare?.(draft, operation))
  expect(refused).toMatchObject({ details: { reason: "posts.upload-host", sent: false } })
  expect(service.calls.filter((call) => call.host !== "api.linkedin.com")).toEqual([])
})

it("refuses before any request a file LinkedIn would not take", () => {
  const publisher = publisherOver(fakeLinkedIn())
  const refusal = (media: { kind: "image" | "video"; path: string }) => {
    try {
      publisher.check?.({ visibility: "connections", media })
    } catch (error) {
      return isCliError(error) ? error.message : String(error)
    }
    return "taken"
  }
  expect(refusal({ kind: "image", path: fileOf("a.png", Buffer.from("not an image")) })).toContain("JPG, GIF or PNG")
  expect(refusal({ kind: "video", path: fileOf("a.mov", mp4({ brand: "qt  " })) })).toContain("MP4")
  expect(refusal({ kind: "video", path: fileOf("a.mp4", mp4({ bytes: 10_000 })) })).toContain("75 KB")
  expect(refusal({ kind: "video", path: fileOf("a.mp4", mp4({ seconds: 2 })) })).toContain("3 seconds")
  expect(refusal({ kind: "video", path: fileOf("a.mp4", mp4({ noLength: true })) })).toContain("no length")
  expect(refusal({ kind: "video", path: fileOf("a.mp4", mp4({ seconds: 60 })) })).toBe("taken")
})

it("a data portability token cannot post: 403 with the scope it lacks", async () => {
  const service = fakeLinkedIn()
  const refused = await failure(() =>
    publisherOver(service, FAKE_TOKEN).publish({ body: "x", visibility: "connections" }, operation),
  )
  expect(refused).toMatchObject({ code: "permission_error", details: { status: 403, reason: "posts.access-denied" } })
  expect((refused as Error).message).toContain("w_member_social")
})

it("a delete answers 204, and a second delete of the same post, 404 live, counts as deleted", async () => {
  const service = fakeLinkedIn()
  const publisher = publisherOver(service)
  const post = await publisher.publish({ body: "x", visibility: "connections" }, operation)
  await publisher.remove(post.externalId, operation)
  await publisher.remove(post.externalId, operation)
  const deletes = service.calls.filter((call) => call.method === "DELETE")
  expect(deletes.map((call) => call.headers["x-restli-method"])).toEqual(["DELETE", "DELETE"])
  expect(deletes[0]?.path).toBe(`/rest/posts/${encodeURIComponent(post.externalId)}`)
})

it("an expired posting token is session.expired with how to make a new one", async () => {
  const refused = await failure(() =>
    publisherOver(fakeLinkedIn(), "expired0token").publish({ body: "x", visibility: "connections" }, operation),
  )
  expect(refused).toMatchObject({ code: "authentication_error", details: { reason: "session.expired" } })
  expect((refused as Error).message).toContain("w_member_social")
})

it("/v2/userinfo names the author as urn:li:person:<sub>, with no version header", async () => {
  const service = fakeLinkedIn()
  expect(await posterOf(service.fetch, FAKE_POST_TOKEN)).toEqual({ author: FAKE_AUTHOR, name: "Test Poster" })
  expect(service.calls[0]?.headers["linkedin-version"]).toBeUndefined()
})

it("a post naming a photo whose bytes never arrived is refused by the fake, as LinkedIn has no image to show", async () => {
  const service = fakeLinkedIn()
  const started = await service.fetch("https://api.linkedin.com/rest/images?action=initializeUpload", {
    method: "POST",
    headers: {
      authorization: `Bearer ${FAKE_POST_TOKEN}`,
      "linkedin-version": POSTS_VERSION,
      "x-restli-protocol-version": "2.0.0",
    },
    body: JSON.stringify({ initializeUploadRequest: { owner: FAKE_AUTHOR } }),
  })
  const image = ((await started.json()) as { value: { image: string } }).value.image
  const draft = { visibility: "connections", media: { kind: "image" as const, path: fileOf("a.png", png()) } }
  const refused = await failure(() =>
    publisherOver(service).publish({ ...draft, media: { ...draft.media, externalId: image } }, operation),
  )
  expect(refused).toMatchObject({ details: { status: 400, linkedin_code: "MEDIA_ASSET_WAITING_UPLOAD" } })
})

it("a delete whose answer is lost or failed is an unknown outcome, and a repeat confirms it", async () => {
  const service = fakeLinkedIn()
  const made = await publisherOver(service).publish({ body: "x", visibility: "public" }, operation)
  for (const status of [502, 408]) {
    service.failNext(status)
    expect(await failure(() => publisherOver(service).remove(made.externalId, operation))).toMatchObject({
      code: "outcome_unknown",
      details: { status },
    })
  }
  service.loseNextAnswer()
  expect(await failure(() => publisherOver(service).remove(made.externalId, operation))).toMatchObject({
    code: "outcome_unknown",
  })
  expect(service.posts.size).toBe(0)
  await publisherOver(service).remove(made.externalId, operation)
})

it("a 408 on create may have landed: it is not a refusal", async () => {
  const service = fakeLinkedIn()
  service.failNext(408)
  const error = await failure(() => publisherOver(service).publish({ body: "x", visibility: "public" }, operation))
  expect(error).toMatchObject({ code: "provider_error", details: { status: 408 } })
})
