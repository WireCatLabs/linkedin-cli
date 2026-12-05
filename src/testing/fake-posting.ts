import type { FakeCall } from "./fake-linkedin.js"

// The posting side of the fake: /v2/userinfo, /rest/posts, /rest/images, /rest/videos and the upload host. Each refusal
// names its source: LinkedIn's page, or the owner's live tests of 2026-12-04 (FIND-2997, FIND-2998, FIND-2999) and
// 2026-12-05 (FIND-3004, a video post).

export interface Answer {
  status: number
  body: unknown
  headers?: Record<string, string>
}

const POSTS_VERSION = "202611"
const PART = 4 * 1024 * 1024

const error = (status: number, code: string, message: string): Answer => ({
  status,
  body: { code, message, serviceErrorCode: 100, status },
})

// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api: a token without
// w_member_social; live, the same answer for a read of a post (FIND-2998).
const ACCESS_DENIED = (what: string) => error(403, "ACCESS_DENIED", `Not enough permissions to access: ${what}`)

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}

// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema
const VISIBILITIES = new Set(["PUBLIC", "CONNECTIONS", "LOGGED_IN", "CONTAINER"])
const REQUIRED = ["author", "commentary", "visibility", "distribution", "lifecycleState"]

export interface FakePostingOptions {
  author: string
  uploadHost?: string
  videoNotReady?: boolean
  videoProcessing?: number
  videoFails?: boolean
  videoStatusDenied?: boolean
}

export const fakePosting = ({
  author,
  uploadHost = "www.linkedin.com",
  videoNotReady,
  videoProcessing = 0,
  videoFails,
  videoStatusDenied,
}: FakePostingOptions) => {
  /** The posts out on the fake LinkedIn now, by URN, as their bodies were sent. */
  const posts = new Map<string, Record<string, unknown>>()
  const images = new Map<string, { uploaded: boolean }>()
  const videos = new Map<
    string,
    { parts: { first: number; last: number; etag?: string }[]; finalized: boolean; reads: number }
  >()
  let made = 0

  // https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api: the statuses.
  const videoStatus = (video: { finalized: boolean; reads: number }) => {
    if (!video.finalized) return "WAITING_UPLOAD"
    if (video.reads <= videoProcessing) return "PROCESSING"
    return videoFails ? "PROCESSING_FAILED" : "AVAILABLE"
  }

  const next = () => {
    made += 1
    return made
  }

  /** The versioned posting endpoints; undefined when the path is not one of them. */
  const api = (call: FakeCall): Answer | undefined => {
    const { method, path, query } = call
    const body = record(call.json)
    if (path === "/rest/posts" && method === "POST") {
      const missing = REQUIRED.find((field) => body[field] === undefined)
      if (missing) return error(400, "MISSING_FIELD", `Field /${missing} is required`)
      // The schema page: "PUBLISHED is the only accepted field during creation".
      if (body.lifecycleState !== "PUBLISHED") return error(400, "INVALID_VALUE_FOR_FIELD", "lifecycleState")
      if (!VISIBILITIES.has(String(body.visibility))) return error(400, "INVALID_VALUE_FOR_FIELD", "visibility")
      const media = record(record(body.content).media)
      if (typeof media.id === "string") {
        const image = images.get(media.id)
        const video = videos.get(media.id)
        if (!image && !video) return error(400, "INVALID_URN_ID", `Unknown media ${media.id}`)
        // Assumed, as for a video: images-api names a WAITING_UPLOAD status for an image whose bytes never came.
        if (image && !image.uploaded) return error(400, "MEDIA_ASSET_WAITING_UPLOAD", "The image is not uploaded")
        // The Videos API's own error table; live, the post was sent only once the video was AVAILABLE (FIND-3004).
        if (video && (!video.finalized || videoNotReady))
          return error(400, "MEDIA_ASSET_WAITING_UPLOAD", "The video is not ready")
      }
      // Live: a text post's id is a share (FIND-2998), a video post's a ugcPost (FIND-3004); a photo post was not
      // tried, so it is assumed to be a share.
      const urn = `urn:li:${videos.has(String(media.id)) ? "ugcPost" : "share"}:${7000 + next()}`
      posts.set(urn, body)
      // Live: 201, the id in x-restli-id, no body (FIND-2998).
      return { status: 201, body: "", headers: { "x-restli-id": urn } }
    }
    if (path.startsWith("/rest/posts/")) {
      // Live: a member token cannot read a post (403 partnerApiPostsExternal.GET, FIND-2998).
      if (method === "GET") return ACCESS_DENIED("partnerApiPostsExternal.GET")
      if (method !== "DELETE") return undefined
      // posts-api: the delete is sent with X-RestLi-Method: DELETE.
      if (call.headers["x-restli-method"] !== "DELETE") return error(400, "BAD_REQUEST", "X-RestLi-Method is missing")
      const urn = decodeURIComponent(path.slice("/rest/posts/".length))
      // Live: 204, then 404 for the same post again (FIND-2998).
      if (!posts.delete(urn)) return error(404, "NOT_FOUND", "Post not found")
      return { status: 204, body: "" }
    }
    if (path === "/rest/images" && method === "POST" && query.action === "initializeUpload") {
      const owner = record(body.initializeUploadRequest).owner
      // images-api: "the caller must match the image owner".
      if (owner !== author) return ACCESS_DENIED("the image owner")
      const id = next()
      images.set(`urn:li:image:C${id}`, { uploaded: false })
      return {
        status: 200,
        body: {
          value: {
            uploadUrlExpiresAt: 1767312000000,
            uploadUrl: `https://${uploadHost}/dms-uploads/image/C${id}`,
            image: `urn:li:image:C${id}`,
          },
        },
      }
    }
    if (path === "/rest/videos" && method === "POST" && query.action === "initializeUpload") {
      const request = record(body.initializeUploadRequest)
      // videos-api: "for videos with member URN owners, the caller needs to match the video owner".
      if (request.owner !== author) return error(403, "ACCESS_DENIED", "Accessing this video resource is forbidden")
      const size = request.fileSizeBytes
      if (typeof size !== "number" || !Number.isInteger(size) || size < 1)
        return error(400, "INVALID_VALUE_FOR_FIELD", "fileSizeBytes")
      const id = next()
      const parts = Array.from({ length: Math.ceil(size / PART) }, (_, at) => ({
        first: at * PART,
        last: Math.min((at + 1) * PART, size) - 1,
      }))
      videos.set(`urn:li:video:D${id}`, { parts, finalized: false, reads: 0 })
      return {
        status: 200,
        body: {
          value: {
            uploadUrlsExpireAt: 1767312000000,
            video: `urn:li:video:D${id}`,
            uploadInstructions: parts.map((part, at) => ({
              uploadUrl: `https://${uploadHost}/dms-uploads/video/D${id}/part/${at}`,
              firstByte: part.first,
              lastByte: part.last,
            })),
            uploadToken: "",
          },
        },
      }
    }
    if (path === "/rest/videos" && method === "POST" && query.action === "finalizeUpload") {
      const request = record(body.finalizeUploadRequest)
      const video = videos.get(String(request.video))
      if (!video) return error(400, "INVALID_URN_ID", "Unknown video")
      const ids = Array.isArray(request.uploadedPartIds) ? request.uploadedPartIds : []
      // Assumed, the page names no answer: parts missing or out of order cannot make the file.
      if (ids.length !== video.parts.length || video.parts.some((part, at) => part.etag !== ids[at]))
        return error(400, "INVALID_VALUE_FOR_FIELD", "uploadedPartIds")
      video.finalized = true
      return { status: 200, body: "" }
    }
    // Live, a w_member_social token reads a video's status, AVAILABLE about 10 s after the finalize (FIND-3004).
    if (method === "GET" && path.startsWith("/rest/videos/")) {
      if (videoStatusDenied) return ACCESS_DENIED(path)
      const urn = decodeURIComponent(path.slice("/rest/videos/".length))
      const video = videos.get(urn)
      if (!video) return error(404, "NOT_FOUND", "Video not found")
      video.reads += 1
      return { status: 200, body: { id: urn, owner: author, status: videoStatus(video) } }
    }
    // images-api: "tokens with only w_member_social permissions would be unable to perform a GET call".
    if (method === "GET" && path.startsWith("/rest/images/")) return ACCESS_DENIED(path)
    return undefined
  }

  const isApi = (path: string) =>
    path === "/v2/userinfo" || ["/rest/posts", "/rest/images", "/rest/videos"].some((one) => path.startsWith(one))

  /** A versioned posting call's checks before its route: the version (errors-mkt and versioning pages). */
  const versioned = (call: FakeCall): Answer | undefined => {
    if (call.path === "/v2/userinfo") return undefined
    const version = call.headers["linkedin-version"]
    if (version === undefined) return error(400, "VERSION_MISSING", "A version must be present")
    if (version !== POSTS_VERSION) return error(426, "NONEXISTENT_VERSION", "Requested version is not active")
    return undefined
  }

  const userinfo = (): Answer => ({
    status: 200,
    body: {
      sub: author.slice("urn:li:person:".length),
      name: "Test Poster",
      given_name: "Test",
      family_name: "Poster",
      locale: { country: "ES", language: "en" },
    },
  })

  /** A PUT to the upload host: the bytes of an image, or of one video part, which must be the part's whole range. */
  const upload = (call: FakeCall): Answer => {
    const image = /^\/dms-uploads\/image\/(C\d+)$/.exec(call.path)
    if (image && call.method === "PUT") {
      const known = images.get(`urn:li:image:${image[1]}`)
      if (!known) return error(404, "NOT_FOUND", "Unknown upload")
      known.uploaded = true
      return { status: 201, body: "" }
    }
    const part = /^\/dms-uploads\/video\/(D\d+)\/part\/(\d+)$/.exec(call.path)
    const video = part && videos.get(`urn:li:video:${part[1]}`)
    const range = part && video?.parts[Number(part[2])]
    if (!range || call.method !== "PUT") return error(404, "NOT_FOUND", "Unknown upload")
    if (call.bytes !== range.last - range.first + 1) return error(400, "BAD_REQUEST", "The part has the wrong size")
    range.etag = `etag-${part[1]}-${part[2]}`
    // Live: 200 and the ETag without quotes (FIND-3004).
    return { status: 200, body: "", headers: { etag: range.etag } }
  }

  return { api, isApi, versioned, userinfo, upload, posts, images, videos, uploadHost }
}
