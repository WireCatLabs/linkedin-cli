import { CliError } from "@wirecat/cli-base"
import { baseContext, type Configuration, levelFor } from "@wirecat/cli-core"
import type { Command } from "commander"

/** One key over every command that reads or fetches the member's messages (WC-PERM-4). */
export const MESSAGES = "messages"

/**
 * The commands `messages` stops beyond those cli-core already checks it for (`messages …`, `search messages`): the
 * conversations, the sync that fetches them, and the two api reads that carry message text.
 */
export const MESSAGE_PATHS: readonly (readonly string[])[] = [
  ["chats", "list"],
  ["chats", "show"],
  ["sync"],
  ["api", "member-snapshot-data"],
  ["api", "member-change-logs"],
]

export const readsMessages = (path: readonly string[]) =>
  MESSAGE_PATHS.some((one) => one.length === path.length && one.every((word, at) => word === path[at]))

const pathOf = (command: Command) => {
  const words: string[] = []
  for (let at: Command | null = command; at?.parent; at = at.parent) words.unshift(at.name())
  return words
}

/**
 * cli-core checks one key per command path, so `deny messages` would leave `chats list`, `sync` and the api reads
 * running. Checked before the action, on the CLI and over MCP alike, before anything reaches LinkedIn or the store.
 */
export const refuseWithoutMessages =
  (resolveSettings: Configuration["resolveSettings"]) => (_: Command, action: Command) => {
    if (!readsMessages(pathOf(action))) return
    const { settings } = baseContext(action, resolveSettings)
    const { level, key } = levelFor(settings.permissions, MESSAGES)
    if (level !== "deny") return
    throw new CliError(
      "permission_error",
      `profile ${settings.profile} denies ${MESSAGES} (permissions.${key} is deny, from the ` +
        `${settings.permissionSources[key ?? ""] ?? "default"})`,
      { permission: MESSAGES },
    )
  }
