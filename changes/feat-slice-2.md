### Added

- `lnkd <profile> sync` copies LinkedIn's whole snapshot of your data into the shared WireCat store as the `linkedin`
  provider: messages, connections, invitations and profile as records, every other table as a document, searchable
  with `wcat search all`. A run stops before its deadline or `--max-pages`, keeps the pages it read and answers
  `state: "partial"` with the same command as its next step; the next run goes on from there, and `--rescan` starts
  over. The pages become records once the last one is in, so the copy never holds half a snapshot. The same snapshot
  twice changes nothing. The answer carries the import's whole receipt and says `complete: false` with issues when
  the store refused rows. It first checks that the token is the member the profile signed in as.
- `lnkd <profile> status` shows how far the sync is, in pages, and the last whole sync with its rows per table,
  without calling LinkedIn.
- `lnkd <profile> account remove` signs the profile out and forgets it; `--delete-data` also deletes its member id
  file and its records in the store, as LinkedIn's terms ask on a member's request.
- Error reasons: `snapshot.not-enabled` (LinkedIn has not enabled a new app's data yet; run sync again in a few
  hours), `snapshot.empty` (LinkedIn answered no page or no rows; nothing changed), `snapshot.incomplete` (the
  snapshot ended before the pages it announced; nothing changed), `sync.other-member` (the token is another
  member's), `snapshot.unreadable`.
- `api member-snapshot-data --domain` takes `login`, the lower-case name LinkedIn's snapshot uses for the login
  table; the documented `LOGIN` answers 400.
