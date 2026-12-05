### Added

- `lnkd <profile> posts create` publishes a post on LinkedIn through Share on LinkedIn: text from `--text` or
  `--text-file`, `--visibility connections|public` (required), and one `--link` with `--title`, one `--photo` with
  `--photo-alt`, or one `--video`. It asks before it publishes, and `--dry-run` sends nothing. A post whose answer is
  lost is `outcome_unknown` and never sent again.
- `lnkd <profile> posts delete <post> --allow-delete` deletes a post for good. `posts list` and `posts show` read
  the posts this profile made, with their whole text, from the local copy.
- Posting is a second profile with a token of a second LinkedIn app (Share on LinkedIn and OpenID Connect).
  `session start` tells the two tokens apart and keeps the posting token's author beside it. `sync` and `api` on a
  posting profile refuse with `session.posting-only`, `posts create` on a data portability profile with
  `session.not-posting`.
- `session status` and `session list` answer the profile's `account`: the author for a posting profile, `null` for
  a data portability profile.
- Posting commands are never MCP tools. The skill teaches agents to write the text and hand the owner the command.
- The README states LinkedIn's API terms on posting (sections 2.2 and 3.1).
- A post's photo or video goes to `www.linkedin.com`, the only upload host `lnkd` accepts. An upload address on any
  other host is refused before a byte or the token leaves.
