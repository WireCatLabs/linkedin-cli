import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// Synthetic files for posts: never a real photo or video (WC-TEST-8).

const box = (type: string, body: Buffer) => {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(8 + body.length, 0)
  header.write(type, 4, "latin1")
  return Buffer.concat([header, body])
}

/** An mvhd box of version 0: the movie's time scale and duration, the rest zero. */
const mvhd = (seconds: number) => {
  const body = Buffer.alloc(100)
  body.writeUInt32BE(1000, 12)
  body.writeUInt32BE(Math.round(seconds * 1000), 16)
  return box("mvhd", body)
}

export interface VideoShape {
  bytes?: number
  seconds?: number
  brand?: string
  /** Leave the moov box out, as a cut file would. */
  noLength?: boolean
}

/** An MP4 lnkd's checks take: ftyp, mdat padded to the size, then moov with mvhd, as many encoders write it. */
export const mp4 = ({ bytes = 100_000, seconds = 4, brand = "isom", noLength }: VideoShape = {}): Buffer => {
  const ftyp = box("ftyp", Buffer.concat([Buffer.from(brand, "latin1"), Buffer.alloc(4), Buffer.from("isommp41")]))
  const moov = noLength ? Buffer.alloc(0) : box("moov", mvhd(seconds))
  const mdat = box("mdat", Buffer.alloc(Math.max(bytes - ftyp.length - moov.length - 8, 0), 7))
  return Buffer.concat([ftyp, mdat, moov])
}

/** The PNG signature and a little more: enough for a check that reads the type from the first bytes. */
export const png = (): Buffer =>
  Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)])

/** Writes a file into a fresh folder of this test's temp dir and answers its path. */
export const fileOf = (name: string, bytes: Buffer): string => {
  const path = join(mkdtempSync(join(tmpdir(), "lnkd-file-")), name)
  writeFileSync(path, bytes)
  return path
}
