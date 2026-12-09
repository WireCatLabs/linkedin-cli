### Changed — may break callers

- **`mcp add` installs a profile whose tools may write without `--allow-writes`.** It says on stderr how many tools
  may write and how to turn writes off (`lnkd config set writes off`). `--allow-writes` is still accepted and does
  nothing. A script that counted on the refusal checks `potential_writes` in the answer instead.

### Fixed

- **`deny messages` now marks the conversation reads unavailable over MCP.** `chats list`, `chats show`, `sync`,
  `api member-snapshot-data` and `api member-change-logs` were listed as available and refused only when called.
  cli-core now refuses them in discovery, over MCP and on the CLI, and lnkd's own check is gone. The refusal names the
  owner's fix: `lnkd <profile> config set permissions.messages allow`. A caller that matched the old refusal text
  sees new words; the error code stays `permission_error`. The same holds for `deny` on `posts.publish` and
  `posts.delete.force`: `posts create` and `posts delete` are refused in discovery and before the run.
- Built on @wirecat/cli-core 3.20.0 (was 3.19.0).
