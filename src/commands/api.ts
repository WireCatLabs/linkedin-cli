import { serviceApiCommand } from "@wirecat/cli-core"
import type { Command } from "commander"
import { API, configuration } from "../config.js"
import { tokenOf } from "../context.js"
import { IDENTITY } from "../identity.js"
import { REQUESTS } from "../linkedin/call.js"
import { LINKEDIN_VERSION } from "../linkedin/http.js"
import { EXCLUDED } from "../linkedin/manifest.js"
import { worded } from "./words.js"

/** No schemas: the manifest is written by hand and its parameters are checked from their own nodes. */
export const apiCommand = (): Command =>
  serviceApiCommand({
    ...API,
    ...REQUESTS,
    failure: (status, answer, operation) => worded(REQUESTS.failure(status, answer, operation)),
    app: IDENTITY,
    configuration,
    spec: "LinkedIn's Member Data Portability pages; LinkedIn publishes no API description",
    token: tokenOf,
    excluded: EXCLUDED,
    shown: { linkedin_version: LINKEDIN_VERSION },
    schemas: async () => ({}),
    definitions: async () => ({}),
  })
