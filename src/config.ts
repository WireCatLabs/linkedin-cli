import {
  type Configuration,
  commandPermissions,
  type ServiceApiPermissionsInput,
  serviceApiPermissions,
  settingsFor,
} from "@wirecat/cli-core"
import { IDENTITY, SERVICE } from "./identity.js"
import { MANIFEST } from "./linkedin/manifest.js"

/** LinkedIn's three DMA reads as the `api` group; each command is checked against its own path (`api.member-snapshot-data`). */
export const API = {
  manifest: MANIFEST,
  service: SERVICE,
  limits: { effects: ["read"] },
} satisfies ServiceApiPermissionsInput & { service: string }

export const permissions = commandPermissions(serviceApiPermissions(API))

export const configuration: Configuration = settingsFor(IDENTITY, { permissions })
