### Changed — may break callers

- **`sync`'s answer has the same keys in every state.** It now says `provider` and `complete`, `round` is renamed
  `round_started_at`, and `stopped`, `synced` and `receipt` are `null` when they do not apply instead of left out. The
  prose `hint` is gone: `next` says what to run, and a run that read no page says so with the issue
  `sync.no-progress`.
- **`status` of a profile that never synced says "not started"** instead of "0 — partial".

### Fixed

- **A sync resumed after LinkedIn rebuilt its snapshot no longer keeps a row twice and misses another.** A resumed
  round first reads its last page again. When LinkedIn's pages moved, the round starts over from the first page in
  the same run, and the answer says `restarted: true`. When that happens twice before a round ends, the answer
  adds the issue `snapshot.restarting` and says how to get a round through.
- **The snapshot's raw pages no longer wait in the shared WireCat store.** While a round runs they wait in the
  profile's own state folder, readable by you only, and `account remove` deletes them with `--delete-data` and with
  `--keep-data`. Pages an earlier version kept in the store are deleted at the next sync. A profile that signs in as
  another LinkedIn member drops the first member's unfinished round.
- **A very large LinkedIn table is stored, cut to the store's size**, instead of refused.
- **`session end` and the security page say where to end the token on LinkedIn**: remove your app under
  [Permitted Services](https://www.linkedin.com/psettings/permitted-services).
