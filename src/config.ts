import {
  CONTENT_WRITE_DEFAULTS,
  CONTENT_WRITE_KEYS,
  type Configuration,
  commandPermissions,
  contentAlsoChecks,
  type ServiceApiPermissionsInput,
  serviceApiPermissions,
  settingsFor,
} from "@wirecat/cli-core"
import { IDENTITY, SERVICE } from "./identity.js"
import { MANIFEST } from "./linkedin/manifest.js"
import { MESSAGES, readsMessages } from "./messages-permission.js"

export const API = {
  manifest: MANIFEST,
  service: SERVICE,
  limits: { effects: ["read"] },
} satisfies ServiceApiPermissionsInput & { service: string }

const api = serviceApiPermissions(API)

// A post goes out on create and a delete is for good, so posts create also checks posts.publish and posts delete
// posts.delete.force, each named by --dry-run. The message reads name the messages key the same way
// (src/messages-permission.ts).
export const permissions = commandPermissions({
  extra: [...api.extra, ...CONTENT_WRITE_KEYS],
  alsoChecks: (path) => [
    ...api.alsoChecks(path),
    ...contentAlsoChecks(path, { publishesOnCreate: true }),
    ...(readsMessages(path) ? [MESSAGES] : []),
  ],
  defaults: { ...api.defaults, ...CONTENT_WRITE_DEFAULTS },
})

export const configuration: Configuration = settingsFor(IDENTITY, { permissions })
