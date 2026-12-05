import { closeSync, fstatSync, openSync, readSync } from "node:fs"
import { CliError } from "@wirecat/cli-base"

// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api: JPG, GIF and PNG.
const IMAGE_TYPES: readonly [name: string, magic: readonly number[]][] = [
  ["JPG", [0xff, 0xd8, 0xff]],
  ["PNG", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ["GIF", [0x47, 0x49, 0x46, 0x38]],
]

// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api: MP4, "between 75kb and
// 500MB", 3 seconds to 30 minutes. The page names no unit base, so each bound takes its looser reading: a file
// LinkedIn might take is never refused here, and LinkedIn still refuses one at the very edge.
export const VIDEO_LIMITS = {
  smallest: 75_000,
  largest: 500 * 1024 * 1024,
  shortest: 3,
  longest: 30 * 60,
}

const refuse = (message: string, param: string) =>
  new CliError("validation_error", message, { reason: "content.attachment", param, sent: false })

const withFile = <T>(path: string, read: (fd: number, size: number) => T): T => {
  const fd = openSync(path, "r")
  try {
    return read(fd, fstatSync(fd).size)
  } finally {
    closeSync(fd)
  }
}

const bytesAt = (fd: number, at: number, length: number): Buffer => {
  const buffer = Buffer.alloc(length)
  const got = readSync(fd, buffer, 0, length, at)
  return buffer.subarray(0, got)
}

/** Refuses an image LinkedIn does not take, by its first bytes, not its name. */
export const checkImage = (path: string): void => {
  const head = withFile(path, (fd) => bytesAt(fd, 0, 8))
  if (!IMAGE_TYPES.some(([, magic]) => magic.every((byte, at) => head[at] === byte)))
    throw refuse(`LinkedIn takes a JPG, GIF or PNG image; ${path} is none of them`, "--photo")
}

interface Box {
  type: string
  start: number
  /** Where the box's content starts, after its header. */
  body: number
  end: number
}

const boxAt = (fd: number, at: number, limit: number): Box | undefined => {
  const header = bytesAt(fd, at, 16)
  if (header.length < 8) return undefined
  const size32 = header.readUInt32BE(0)
  const type = header.toString("latin1", 4, 8)
  if (size32 === 1) {
    if (header.length < 16) return undefined
    const size = Number(header.readBigUInt64BE(8))
    return { type, start: at, body: at + 16, end: at + size }
  }
  return { type, start: at, body: at + 8, end: size32 === 0 ? limit : at + size32 }
}

const childNamed = (fd: number, type: string, from: number, to: number): Box | undefined => {
  let at = from
  while (at < to) {
    const box = boxAt(fd, at, to)
    if (!box || box.end <= box.start || box.end > to) return undefined
    if (box.type === type) return box
    at = box.end
  }
  return undefined
}

/** The movie's length in seconds from its `mvhd` box (ISO/IEC 14496-12), or undefined when the file has none. */
const durationOf = (fd: number, size: number): number | undefined => {
  const moov = childNamed(fd, "moov", 0, size)
  const mvhd = moov && childNamed(fd, "mvhd", moov.body, moov.end)
  if (!mvhd) return undefined
  const fields = bytesAt(fd, mvhd.body, 32)
  const version = fields[0]
  if (version === 1 && fields.length >= 32)
    return Number(fields.readBigUInt64BE(24)) / Math.max(fields.readUInt32BE(20), 1)
  if (version === 0 && fields.length >= 20) return fields.readUInt32BE(16) / Math.max(fields.readUInt32BE(12), 1)
  return undefined
}

/** Refuses a video LinkedIn would not take, before anything is uploaded: not MP4, too small or large, short or long. */
export const checkVideo = (path: string): { size: number } =>
  withFile(path, (fd, size) => {
    const first = boxAt(fd, 0, size)
    const brand = first?.type === "ftyp" ? bytesAt(fd, first.body, 4).toString("latin1") : undefined
    // QuickTime files carry an ftyp box too, with the brand "qt  ".
    if (brand === undefined || brand === "qt  ")
      throw refuse(`LinkedIn takes an MP4 video; ${path} is not one`, "--video")
    if (size < VIDEO_LIMITS.smallest || size > VIDEO_LIMITS.largest)
      throw refuse(`LinkedIn takes a video from 75 KB to 500 MB; ${path} is ${size} bytes`, "--video")
    const seconds = durationOf(fd, size)
    if (seconds === undefined)
      throw refuse(`${path} names no length (no mvhd box), so it is not a whole MP4`, "--video")
    if (seconds < VIDEO_LIMITS.shortest || seconds > VIDEO_LIMITS.longest)
      throw refuse(
        `LinkedIn takes a video from 3 seconds to 30 minutes; ${path} runs ${Math.round(seconds)} seconds`,
        "--video",
      )
    return { size }
  })

/** One part of a file, as LinkedIn's upload instructions name it: `firstByte` to `lastByte`, both included. */
export const partOf = (path: string, firstByte: number, lastByte: number): Buffer =>
  withFile(path, (fd) => bytesAt(fd, firstByte, lastByte - firstByte + 1))
