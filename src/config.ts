import {
  type Configuration,
  commandPermissions,
  type ServiceApiPermissionsInput,
  serviceApiPermissions,
  settingsFor,
} from "@wirecat/cli-core"
import { IDENTITY, SERVICE } from "./identity.js"
import { MANIFEST } from "./linkedin/manifest.js"

export const API = {
  manifest: MANIFEST,
  service: SERVICE,
  limits: { effects: ["read"] },
} satisfies ServiceApiPermissionsInput & { service: string }

export const permissions = commandPermissions(serviceApiPermissions(API))

export const configuration: Configuration = settingsFor(IDENTITY, { permissions })
