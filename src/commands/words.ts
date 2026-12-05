import { CliError, isCliError } from "@wirecat/cli-base"
import { IDENTITY } from "../identity.js"

/** What an adapter's `check` asks the person to run. */
const CHECKS: Readonly<Record<string, (profile: string) => string>> = {
  "session.start": (profile) => `run \`${IDENTITY.command} ${profile} session start\` again`,
}

/**
 * An adapter's refusal in this CLI's words: its `check` becomes the command to run and its `option` the flag
 * (WC-ARCH-16), so a renamed command or flag changes here and nowhere below the commands.
 */
export const worded = <T>(error: T, profile = "<profile>"): T | CliError => {
  if (!isCliError(error)) return error
  const { check, option, ...details } = error.details
  const step = typeof check === "string" ? CHECKS[check]?.(profile) : undefined
  const flag = typeof option === "string" ? `--${option}` : undefined
  if (!step && !flag) return error
  const message = `${error.message}${flag ? ` (${flag})` : ""}${step ? `; ${step}` : ""}`
  return new CliError(error.code, message, { ...details, ...(flag ? { param: flag } : {}) })
}
