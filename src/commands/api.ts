import { retrying } from "@wirecat/cli-base/http"
import { hostsFetch, Pacer, pacePathFor, serviceApiCall, serviceApiCommand } from "@wirecat/cli-core"
import type { Command } from "commander"
import { API, configuration } from "../config.js"
import { contextOf, PACE, type ServiceEnvironment, tokenOf } from "../context.js"
import { DESKTOP, IDENTITY } from "../identity.js"
import { LINKEDIN_HEADERS, LINKEDIN_VERSION, linkedinFailure } from "../linkedin/http.js"
import { EXCLUDED } from "../linkedin/manifest.js"

/** The service's hosts and nothing else (WC-CMD-32), over the test's fake when it gives one. */
export const serviceFetch = (environment: ServiceEnvironment) => hostsFetch(DESKTOP.hosts, environment.fetch)

/** The profile's pace and cli-base's retry of reads, which waits out a 429's `Retry-After`. */
export const linkedinFetch = (command: Command) => {
  const { environment, env, profile } = contextOf(command)
  return retrying(serviceFetch(environment), { pacer: new Pacer(pacePathFor(IDENTITY, profile, env), PACE) })
}

/**
 * LinkedIn's three DMA reads, through cli-core's shared group: `api list`, `api show` and one command per read, with
 * the profile's token, pace and permissions. No schemas: the manifest is written by hand and its parameters are
 * checked from their own nodes.
 */
export const API_OPTIONS = {
  ...API,
  app: IDENTITY,
  configuration,
  spec: "LinkedIn's Member Data Portability pages; LinkedIn publishes no API description",
  fetch: linkedinFetch,
  token: tokenOf,
  headers: () => LINKEDIN_HEADERS,
  failure: linkedinFailure,
  excluded: EXCLUDED,
  shown: { linkedin_version: LINKEDIN_VERSION },
  schemas: async () => ({}),
  definitions: async () => ({}),
}

export const apiCommand = (): Command => serviceApiCommand(API_OPTIONS)

/** The same reads from code (the session's check, and the sync later), with a token the caller holds. */
export const linkedinCall = (command: Command, token: () => string, fetch = API_OPTIONS.fetch(command)) =>
  serviceApiCall({
    manifest: API.manifest,
    service: API.service,
    fetch,
    token,
    headers: API_OPTIONS.headers,
    failure: API_OPTIONS.failure,
  })
