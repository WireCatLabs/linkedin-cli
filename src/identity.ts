import type { ManifestIdentity } from "@wirecat/cli-base/wcat/manifest"
import type { AppIdentity } from "@wirecat/cli-core"
import { REASONS } from "./reasons.js"
import { VERSION } from "./version.js"

export const SERVICE = "LinkedIn"

export const PACKAGE = "@wirecat/linkedin-cli"

export const IDENTITY: AppIdentity = {
  command: "lnkd",
  appName: "linkedin-cli",
  envPrefix: "LNKD",
  description:
    "your own LinkedIn data (messages, connections, invitations, profile) through LinkedIn's official data " +
    "portability API, read-only, for agents",
  version: VERSION,
  issues: "https://github.com/WireCatLabs/linkedin-cli/issues/new",
  messenger: false,
  contentLanguages: ["en", "ru", "es"],
  errors: { reasons: REASONS, details: [] },
}

// What `wcat` and WireCat Desktop show before the tool is installed. The bin passes it to wcatStart before anything else
// loads; src/wcat.ts adds the permission keys.
export const DESKTOP = {
  ...IDENTITY,
  docs: "https://github.com/WireCatLabs/linkedin-cli#readme",
  hosts: ["api.linkedin.com"],
  tagline: "Your LinkedIn messages and contacts, read-only",
  // Desktop takes 40 characters here.
  syncs: "messages, contacts, invitations, profile",
  signIn: {
    gives:
      "Lets your agent read your own LinkedIn data through LinkedIn's official data portability API: messages, " +
      "connections, invitations and profile. It never writes to LinkedIn. Only for members in the EEA and Switzerland.",
    asks: "An access token from your own LinkedIn developer app, with the Member Data Portability API (Member).",
    // Desktop signs in from this alone: it asks for the token in its window and sends it on stdin.
    methods: [
      {
        id: "token",
        label: "LinkedIn access token",
        words: ["{profile}", "session", "start", "--json"],
        stdin: true,
      },
    ],
  },
} satisfies ManifestIdentity

export const SKILL = new URL("../skills/linkedin-cli/SKILL.md", import.meta.url)
