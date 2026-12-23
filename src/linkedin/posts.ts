import { readFileSync } from "node:fs"
import { CliError, isCliError, realSleep, type SleepLike, singleLine } from "@wirecat/cli-base"
import type { FetchLike } from "@wirecat/cli-base/http"
import type { ContentDraft, ContentPost, ContentPublisher } from "@wirecat/cli-core"
import { checkImage, checkVideo, partOf } from "./media.js"

// LinkedIn's posts wire format lives here and nowhere else: the requests of Share on LinkedIn's member posts, images
// and videos, and LinkedIn's refusals of them.
// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api

const API = "https://api.linkedin.com"

/**
 * Posts, images and videos take a version of the versioned Marketing APIs, unlike the data portability reads (202312,
 * http.ts), which LinkedIn sunset for these: https://learn.microsoft.com/en-us/linkedin/marketing/versioning
 */
export const POSTS_VERSION = "202611"

/**
 * Where LinkedIn's upload URLs point: www.linkedin.com in the owner's live image upload (FIND-2997) and video upload
 * (FIND-3004). An upload URL on any other host is refused before a byte or the token leaves.
 */
export const UPLOAD_HOSTS: readonly string[] = ["www.linkedin.com"]

/** Share on LinkedIn's limit per member, reset at midnight UTC (https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin). */
export const DAILY_LIMIT = 150

const VISIBILITY: Readonly<Record<string, string>> = { connections: "CONNECTIONS", public: "PUBLIC" }

/**
 * `commentary` is "little text": every reserved character is escaped, used in an element or not.
 * https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format
 * Live (FIND-2999): an escaped `#word` still shows as a hashtag; escaped brackets show as plain text.
 */
export const littleText = (text: string): string => text.replace(/[|{}@[\]()<>#\\*_~]/g, (one) => `\\${one}`)

const NEW_TOKEN =
  "make a new token in LinkedIn's OAuth Token Generator for your posting app (scopes openid profile w_member_social)"

const readJson = async (response: Response): Promise<unknown> => {
  const text = await response.text()
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const said = (answer: unknown): string => {
  const record = recordOf(answer)
  const message = typeof record.message === "string" ? singleLine(record.message).slice(0, 300) : ""
  return message ? `: ${message}` : ""
}

/** LinkedIn's word for a refusal, such as FIELD_LENGTH_TOO_LONG, when its answer names one. */
const codeOf = (answer: unknown): string | undefined => {
  const { code } = recordOf(answer)
  return typeof code === "string" && /^[A-Z_]{1,64}$/.test(code) ? code : undefined
}

/**
 * LinkedIn's refusals of a posting request, each with its status so a 4xx reads as nothing posted and a 5xx as a post
 * that may be out. https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling
 */
export const postingFailure = async (response: Response, what: string): Promise<CliError> => {
  const { status } = response
  const answer = await readJson(response)
  const text = said(answer)
  if (status === 401)
    return new CliError("authentication_error", `LinkedIn refused the token: it expired or was revoked; ${NEW_TOKEN}`, {
      status,
      reason: "session.expired",
      check: "session.start",
    })
  if (status === 403)
    return new CliError(
      "permission_error",
      `LinkedIn refused ${what}${text}. The token needs the scope w_member_social of Share on LinkedIn; ${NEW_TOKEN}`,
      { status, reason: "posts.access-denied", check: "session.start" },
    )
  if (status === 426)
    return new CliError("provider_error", `LinkedIn no longer serves API version ${POSTS_VERSION}; update lnkd`, {
      status,
      reason: "linkedin.version-refused",
    })
  if (status === 429)
    return new CliError(
      "rate_limited",
      `LinkedIn limits posting to ${DAILY_LIMIT} requests a day per member, reset at midnight UTC${text}`,
      { status, retryable: true },
    )
  // A timeout may come after the request was carried out, as a 5xx may.
  if (status >= 500 || status === 408)
    return new CliError("provider_error", `LinkedIn failed ${what} with ${status}${text}`, { status, retryable: true })
  const code = codeOf(answer)
  return new CliError("validation_error", `LinkedIn refused ${what} with ${status}${code ? ` ${code}` : ""}${text}`, {
    status,
    reason: "posts.refused",
    ...(code ? { linkedin_code: code } : {}),
  })
}

const headersFor = (token: string) => ({
  authorization: `Bearer ${token}`,
  "linkedin-version": POSTS_VERSION,
  "x-restli-protocol-version": "2.0.0",
})

const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}

const unreadable = (what: string) =>
  new CliError("invalid_response", `LinkedIn's answer to ${what} is not the shape its documentation gives`, {
    reason: "posts.unreadable",
  })

/** An upload URL LinkedIn answered, refused unless it is https on a declared upload host (SEC-211). */
const uploadUrlOf = (value: unknown): URL => {
  const url = typeof value === "string" && URL.canParse(value) ? new URL(value) : undefined
  if (url?.protocol !== "https:" || !UPLOAD_HOSTS.includes(url.host))
    throw new CliError(
      "invalid_response",
      `LinkedIn answered an upload address on ${url?.host ?? "no host"}, which lnkd does not send files or the token to`,
      { reason: "posts.upload-host", sent: false },
    )
  return url
}

export interface Poster {
  /** `urn:li:person:<sub>`, the author of every post. */
  author: string
  name?: string
}

/**
 * Who a posting token belongs to: OpenID Connect's `sub` from /v2/userinfo is the person id posts take as author.
 * https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2
 */
export const posterOf = async (fetch: FetchLike, token: string): Promise<Poster> => {
  const response = await fetch(`${API}/v2/userinfo`, { headers: { authorization: `Bearer ${token}` } })
  if (response.status === 403)
    throw new CliError(
      "permission_error",
      "LinkedIn did not say whose token this is: /v2/userinfo needs the scopes openid and profile of Sign In with " +
        "LinkedIn using OpenID Connect",
      { status: 403, reason: "posts.access-denied" },
    )
  if (!response.ok) throw await postingFailure(response, "the token's member (/v2/userinfo)")
  const answer = recordOf(await readJson(response))
  if (typeof answer.sub !== "string" || answer.sub === "") throw unreadable("/v2/userinfo")
  return {
    author: `urn:li:person:${answer.sub}`,
    ...(typeof answer.name === "string" && answer.name ? { name: answer.name } : {}),
  }
}

export interface LinkedinPublisherOptions {
  fetch: FetchLike
  token: () => string
  author: string
  now?: () => number
  sleep?: SleepLike
  /** Ends the wait for a video when the run stops, so no status read outlives it. */
  signal?: AbortSignal
}

const VIDEO_WAIT_MS = 5000
/** How long a video may take after its finalize: about 10 s live (FIND-3004), so two minutes leaves room. */
const VIDEO_WAIT_TOTAL_MS = 120_000
const VIDEO_READS = VIDEO_WAIT_TOTAL_MS / VIDEO_WAIT_MS + 1

/**
 * Share on LinkedIn as cli-core's write-only channel: a post goes out on create, is deleted for good, and is never
 * read back, as a token with only w_member_social cannot read posts, images or videos (403 live, FIND-2998).
 */
export const linkedinPublisher = ({
  fetch,
  token,
  author,
  now = Date.now,
  sleep = realSleep,
  signal,
}: LinkedinPublisherOptions): ContentPublisher => {
  const post = async (path: string, body: unknown, what: string) => {
    const response = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { ...headersFor(token()), "content-type": "application/json" },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw await postingFailure(response, what)
    return response
  }

  const uploadImage = async (path: string): Promise<string> => {
    const answer = recordOf(
      await readJson(
        await post(
          "/rest/images?action=initializeUpload",
          { initializeUploadRequest: { owner: author } },
          "the image upload",
        ),
      ),
    )
    const value = recordOf(answer.value)
    if (typeof value.image !== "string") throw unreadable("the image upload")
    const url = uploadUrlOf(value.uploadUrl)
    // The owner's live upload sent the token with the bytes and got 201 (FIND-2997).
    const put = await fetch(url, {
      method: "PUT",
      headers: { authorization: `Bearer ${token()}` },
      body: readFileSync(path),
    })
    if (!put.ok) throw await postingFailure(put, "the image's bytes")
    return value.image
  }

  // Live, the video was AVAILABLE about 10 s after the finalize, and the post sent then took it (FIND-3004). A post sent
  // earlier may be refused, and a second try uploads the whole video again, so the status is read first.
  const waitForVideo = async (video: string): Promise<void> => {
    for (let read = 1; ; read += 1) {
      signal?.throwIfAborted()
      const response = await fetch(`${API}/rest/videos/${encodeURIComponent(video)}`, {
        headers: headersFor(token()),
        ...(signal ? { signal } : {}),
      })
      // A token that may not read it: the post goes out as before, and LinkedIn's own refusal still applies.
      if (response.status === 403) return
      if (!response.ok) throw await postingFailure(response, "the video's status")
      const { status } = recordOf(await readJson(response))
      if (typeof status !== "string") throw unreadable("the video's status")
      if (status === "AVAILABLE") return
      if (status === "PROCESSING_FAILED")
        throw new CliError("validation_error", "LinkedIn could not process the video; nothing was posted", {
          reason: "posts.video-failed",
          sent: false,
        })
      if (read >= VIDEO_READS)
        throw new CliError(
          "provider_error",
          "LinkedIn was still processing the video after two minutes; nothing was posted. Running the command " +
            "again uploads the video again",
          { reason: "posts.video-processing", sent: false, retryable: true },
        )
      await sleep(VIDEO_WAIT_MS, signal)
    }
  }

  // https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api: initialize, one PUT
  // per part with the bytes the part names, finalize with each part's ETag in part order, then wait until LinkedIn has
  // processed it. The owner's live run took each step (FIND-3004).
  const uploadVideo = async (path: string): Promise<string> => {
    const { size } = checkVideo(path)
    const answer = recordOf(
      await readJson(
        await post(
          "/rest/videos?action=initializeUpload",
          {
            initializeUploadRequest: {
              owner: author,
              fileSizeBytes: size,
              uploadCaptions: false,
              uploadThumbnail: false,
            },
          },
          "the video upload",
        ),
      ),
    )
    const value = recordOf(answer.value)
    const instructions = Array.isArray(value.uploadInstructions) ? value.uploadInstructions.map(recordOf) : []
    if (typeof value.video !== "string" || instructions.length === 0) throw unreadable("the video upload")
    const parts = instructions.map((one) => {
      const { firstByte, lastByte } = one
      if (typeof firstByte !== "number" || typeof lastByte !== "number" || lastByte < firstByte)
        throw unreadable("the video upload")
      return { url: uploadUrlOf(one.uploadUrl), firstByte, lastByte }
    })
    const etags: string[] = []
    for (const part of parts) {
      // Live, the upload address took each part without the token (FIND-3004), so none is sent.
      const put = await fetch(part.url, {
        method: "PUT",
        headers: { "content-type": "application/octet-stream" },
        body: partOf(path, part.firstByte, part.lastByte),
      })
      if (!put.ok) throw await postingFailure(put, "a part of the video")
      const etag = put.headers.get("etag")
      if (!etag) throw unreadable("a part of the video")
      etags.push(etag.replace(/^(W\/)?"|"$/g, ""))
    }
    await post(
      "/rest/videos?action=finalizeUpload",
      {
        finalizeUploadRequest: {
          video: value.video,
          uploadToken: typeof value.uploadToken === "string" ? value.uploadToken : "",
          uploadedPartIds: etags,
        },
      },
      "the video's last step",
    )
    await waitForVideo(value.video)
    return value.video
  }

  const contentOf = (draft: ContentDraft) => {
    if (draft.link) return { article: { source: draft.link.url, title: draft.link.title } }
    if (draft.media?.externalId)
      return {
        media: {
          id: draft.media.externalId,
          ...(draft.media.alt === undefined ? {} : { altText: draft.media.alt }),
        },
      }
    return undefined
  }

  return {
    provider: "linkedin",
    check(draft) {
      // LinkedIn reads no page for a link's card (posts-api: "does not support URL scraping"): the card has the title
      // lnkd sends, or none.
      if (draft.link && !draft.link.title)
        throw new CliError("validation_error", "a link's card shows only what is sent: add its title", {
          reason: "content.attachment",
          option: "title",
        })
      if (draft.media?.kind === "image") checkImage(draft.media.path)
      if (draft.media?.kind === "video") checkVideo(draft.media.path)
    },
    async prepare(draft) {
      if (!draft.media) return draft
      const externalId =
        draft.media.kind === "image" ? await uploadImage(draft.media.path) : await uploadVideo(draft.media.path)
      return { ...draft, media: { ...draft.media, externalId } }
    },
    async publish(draft) {
      const visibility = VISIBILITY[draft.visibility ?? ""]
      if (!visibility)
        throw new CliError("validation_error", "the audience is connections or public", {
          reason: "content.visibility",
          option: "visibility",
          sent: false,
        })
      if (draft.media && !draft.media.externalId)
        throw new CliError("validation_error", "the file was not uploaded before the post", { sent: false })
      const content = contentOf(draft)
      let response: Response
      try {
        response = await post(
          "/rest/posts",
          {
            author,
            commentary: littleText(draft.body ?? ""),
            visibility,
            distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
            ...(content ? { content } : {}),
            lifecycleState: "PUBLISHED",
            isReshareDisabledByAuthor: false,
          },
          "the post",
        )
      } catch (error) {
        // Not seen live, where the post waited for AVAILABLE: the Videos API lists these codes for a video LinkedIn has
        // not finished, which a token that cannot read the status may still meet. Nothing was posted.
        const code = isCliError(error) ? error.details.linkedin_code : undefined
        if (isCliError(error) && typeof code === "string" && code.startsWith("MEDIA_ASSET_"))
          throw new CliError(
            "validation_error",
            `${error.message}. LinkedIn may still be processing the video. Nothing was posted. Running the command ` +
              "again in a minute uploads the video again, which counts against the 150 requests a day",
            error.details,
          )
        throw error
      }
      const id = response.headers.get("x-restli-id")
      if (!id)
        throw new CliError(
          "outcome_unknown",
          "LinkedIn took the post but named no id for it, so lnkd cannot delete it",
          { status: response.status },
        )
      const at = now()
      return {
        externalId: id,
        status: "published",
        createdAt: at,
        publishedAt: at,
        ...(draft.body ? { body: draft.body } : {}),
        visibility: draft.visibility ?? null,
        ...(draft.link?.title ? { title: draft.link.title } : {}),
      } satisfies ContentPost
    },
    async remove(externalId) {
      const unknown = (details: Record<string, unknown>) =>
        new CliError(
          "outcome_unknown",
          "LinkedIn did not confirm the delete, so the post may be gone; the same delete again is safe and confirms it",
          details,
        )
      const response = await fetch(`${API}/rest/posts/${encodeURIComponent(externalId)}`, {
        method: "DELETE",
        headers: { ...headersFor(token()), "x-restli-method": "DELETE" },
      }).catch((error: unknown) => {
        throw isCliError(error) && error.details.sent === false ? error : unknown({})
      })
      // A second delete answers 404 live (FIND-2998): the post is already gone.
      if (response.ok || response.status === 404) return
      if (response.status >= 500 || response.status === 408) throw unknown({ status: response.status })
      throw await postingFailure(response, "the delete")
    },
  }
}
