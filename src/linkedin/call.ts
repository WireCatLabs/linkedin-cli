import { type FetchLike, retrying } from "@wirecat/cli-base/http"
import { hostsFetch, Pacer, pacePathFor, serviceApiCall } from "@wirecat/cli-core"
import type { Command } from "commander"
import { API } from "../config.js"
import { contextOf, PACE, type ServiceEnvironment } from "../context.js"
import { DESKTOP, IDENTITY } from "../identity.js"
import { LINKEDIN_HEADERS, linkedinFailure } from "./http.js"

export const serviceFetch = (environment: ServiceEnvironment) => hostsFetch(DESKTOP.hosts, environment.fetch)

/** How the `api` group and every other read reach LinkedIn: the profile's pace, the retry of reads, the headers. */
export const REQUESTS = {
  fetch: (command: Command): FetchLike => {
    const { environment, env, profile } = contextOf(command)
    return retrying(serviceFetch(environment), {
      pacer: new Pacer(pacePathFor(IDENTITY, profile, env), PACE),
      ...(environment.sleep ? { sleep: environment.sleep } : {}),
    })
  },
  headers: () => LINKEDIN_HEADERS,
  failure: linkedinFailure,
}

export const linkedinCall = (options: { fetch: FetchLike; token: () => string; failure: typeof linkedinFailure }) =>
  serviceApiCall({ manifest: API.manifest, service: API.service, headers: REQUESTS.headers, ...options })
