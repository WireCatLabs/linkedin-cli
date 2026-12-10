### Changed — may break callers

- **An MCP refusal by a permission level keeps its reason** (cli-core 3.20.2). A command refused over MCP by its
  permission level now answers with reason `permission.level` and names the setting, where it answered
  `access.denied` before.

### Fixed

- **cli-core 3.20.9** (from 3.20.0).
  - Contacts never list the owner as a contact of their own.
  - `search all` no longer runs past its deadline or drops a lane on a busy computer, its person lane no longer takes
    a bot, a service account or an organization for the person a question names, and its contacts lookup no longer
    reads every chat for each contact.
  - Fewer "database is locked" waits on a slow disk, and working out people's kinds no longer holds the write lock
    for seconds.
  - A person's past names no longer include an empty one.
  - The shared store moves to version 92: every other WireCat CLI that opens it needs a version that speaks it
    (`<cli> upgrade`).
