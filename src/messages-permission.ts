/** One key over every command that reads or fetches the member's messages (WC-PERM-4). */
export const MESSAGES = "messages"

/**
 * The commands `messages` stops beyond those cli-core already checks it for (`messages …`, `search messages`): the
 * conversations, the sync that fetches them, and the two api reads that carry message text. config.ts lists the key
 * as also checked for them, and cli-core refuses a `deny` on it in discovery, over MCP and at the terminal.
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
