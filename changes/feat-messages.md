### Added

- `lnkd <profile> chats list|show`, `messages list|show|context` and `search messages <query>` read the LinkedIn
  messages in the local copy, with the same words and filters as the other WireCat messenger tools (`from:me`,
  `-from:me`, `chat:`, `date:>=7d`). They never call LinkedIn and mount no command that writes.
- `sync` reads LinkedIn's Member Changelog first, at most once an hour, so a new message is in the copy within about
  an hour instead of when LinkedIn next rebuilds its snapshot. The snapshot's copy of the same message replaces it
  later, so one message stays one record. A sender the changelog names only by id shows as "LinkedIn member #1",
  "#2"…, one number per person, until a snapshot round names them.
- `sync` deletes from the copy what LinkedIn no longer lists, after two whole snapshot rounds in a row both lack
  it, row by row. The answer shows the sweep per table and why a round deleted nothing (`deletions.held`). `--allow-deletions <count>`
  lets a table the store holds back drop that many records.
- A `messages` permission key: `config set permissions.messages deny` stops `chats`, `messages`, `search messages`,
  `sync`, `api member-snapshot-data` and `api member-change-logs`.
- `status` shows the changelog's last read and the fresh messages that wait for the snapshot.
- Error reasons: `changes.not-enabled`, `changes.unreadable`, `changes.stuck`, `changes.failed`, `snapshot.no-owner`.

### Changed — may break callers

- A new snapshot round starts at most once a day; a round in progress still goes on, and `--rescan` starts one now.
