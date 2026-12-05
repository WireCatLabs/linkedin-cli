import { join } from "node:path"
import { resolvePaths } from "@wirecat/cli-base"
import {
  appDoctorCommand,
  appMcpCommand,
  appUpdate,
  commandsCommand,
  configCommand,
  createProgram as createSharedProgram,
  type FirstScreen,
  importedReadCommands,
  outputFor,
  ProfileTokenStore,
  type ProgramDefinition,
  type ProgramOptions,
  type RunOptions,
  run as runShared,
  runsCommand,
  skillCommand,
  upgradeCommand,
} from "@wirecat/cli-core"
import type { Command } from "commander"
import { accountCommand } from "./commands/account.js"
import { apiCommand } from "./commands/api.js"
import { postsCommands } from "./commands/posts.js"
import { sessionCommand } from "./commands/session.js"
import { statusCommand } from "./commands/status.js"
import { syncCommand } from "./commands/sync.js"
import { configuration } from "./config.js"
import { IDENTITY, PACKAGE, SERVICE, SKILL } from "./identity.js"
import { refuseWithoutMessages } from "./messages-permission.js"
import { PROVIDER } from "./provider.js"

const messagesGuard = refuseWithoutMessages(configuration.resolveSettings)

const update = appUpdate({
  packageName: PACKAGE,
  command: IDENTITY.command,
  version: IDENTITY.version,
  entry: import.meta.url,
  statePath: (env) =>
    join(resolvePaths({ appName: IDENTITY.appName, prefix: IDENTITY.envPrefix, env }).state, "update-check.json"),
  // biome-ignore lint/plugin/no-own-settings: the update check runs before any command exists to give baseContext
  enabled: (env) => configuration.resolveSettings({}, { env, needsProfile: false }).updateCheck,
  offVariables: [`${IDENTITY.envPrefix}_NO_UPDATE_CHECK`],
})

const mcpCommand = () =>
  appMcpCommand(IDENTITY, configuration, {
    name: SERVICE,
    untrusted: [
      "message text and subjects, which the people who wrote to you wrote",
      "names, headlines, company names and titles that people set on their own profiles",
      "invitation messages from people who invited you",
      "links in that text",
      "whatever else the api group returns from LinkedIn's copy of your data",
    ],
    permissionExample: "api.member-snapshot-data=deny",
    skill: SKILL,
    signedIn: (profile, env, keyring) => new ProfileTokenStore({ app: IDENTITY, env, keyring }).signedIn(profile),
  })

const FIRST_SCREEN: FirstScreen = {
  can: [
    { command: "sync", does: "copy fresh messages and LinkedIn's whole snapshot of your data" },
    { command: "status", does: "the last sync and its rows per domain" },
    { command: "chats list", does: "your conversations, from the copy" },
    { command: "search messages", does: "find messages by words, from:, chat:, date:" },
    { command: "api member-snapshot-data", does: "one page of one domain: --domain INBOX, CONNECTIONS, …" },
    { command: "api member-change-logs", does: "what changed in the last 28 days" },
    { command: "api member-authorizations", does: "whose token it is, and when they consented" },
    { command: "api list", does: "every operation, without calling LinkedIn" },
    { command: "posts create", does: "publish a post with a posting profile, after you say yes" },
  ],
  start: "lnkd personal session start",
}

export const definition = (): ProgramDefinition => ({
  app: IDENTITY,
  firstScreen: FIRST_SCREEN,
  // The daily "a newer version exists" line after a command that succeeded; <PREFIX>_NO_UPDATE_CHECK turns it off.
  update,
  // The whole object: cli-core refuses a command by its key only when it gets the permission table too.
  configuration,
  commands: () => [
    commandsCommand(IDENTITY),
    sessionCommand(),
    syncCommand().hook("preAction", messagesGuard),
    statusCommand(),
    // None of its own: cli-core then reads the member `session start` recorded, the account sync writes under.
    ...importedReadCommands({ app: IDENTITY, provider: PROVIDER.name, configuration, accountOf: () => undefined }).map(
      (group) => group.hook("preAction", messagesGuard),
    ),
    accountCommand(),
    apiCommand().hook("preAction", messagesGuard),
    ...postsCommands(),
    appDoctorCommand(IDENTITY, configuration, { packageName: PACKAGE }),
    skillCommand(IDENTITY, SKILL),
    mcpCommand(),
    upgradeCommand(IDENTITY, PACKAGE, (command) => ({
      ...outputFor(command),
      installer: () => update.installer({}),
      latest: () => update.latest({}),
      install: (argv) => update.runUpdate(argv, {}),
    })),
    configCommand(IDENTITY, configuration),
    runsCommand(IDENTITY),
  ],
})

export const createProgram = (options?: ProgramOptions): Command => createSharedProgram(definition(), options)

export const run = (argv: string[], options?: RunOptions): Promise<number> => runShared(argv, definition(), options)
