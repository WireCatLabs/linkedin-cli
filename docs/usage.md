# Use it

Run your first command, read the answer from a script, and give your agent the same commands. Each command names
the account it works on, and your agent can do only what the profile's permissions allow.

## The profile comes first

A profile is a name you choose for one account. It is the first word of every command that uses an account:

```sh
lnkd personal config show
```

`WCLNKD_PROFILE=personal` does the same for one shell session. No profile is ever assumed, not even the only one: a
command without one stops with exit code 2 and lists the profiles on this computer.

## Output for scripts

Every command except `mcp serve` on stdin and stdout takes `--json`, and prints one JSON value on stdout. Errors
are JSON on stderr, with a code to branch on. The [command reference](commands.md) lists the codes.

## Agents

`lnkd skill install` puts the tool's skill where Claude Code, Codex, Gemini CLI and OpenClaw look for it.
`lnkd skill install --for hermes` also adds that folder to Hermes Agent's own settings, so a bare `skill install`
leaves Hermes out. `lnkd personal mcp serve` serves the profile's commands over MCP, on stdin and stdout, and
`mcp add` registers it with an agent:

```sh
lnkd personal mcp add claude-code   # or: codex
lnkd personal mcp config            # the entry for any other MCP client
```

`mcp add` says that two tools may write, `store recover run` and `store migrate`, and that `lnkd config set writes off`
turns writes off. Both repair or migrate the store on this computer, and neither writes to LinkedIn.

The server offers every command, the ones that write included, except `posts create` and `posts delete`: only a
person at a terminal publishes or deletes a LinkedIn post. The profile's permissions decide what runs, as
[settings](configuration.md#permissions) explains.

For ChatGPT and Claude in the browser,
`lnkd personal mcp serve --http --public-url https://laptop.example.ts.net` serves on `127.0.0.1` (port 8765, or
`--port`) behind your own tunnel. A browser app logs in with a one-time code that the command prints;
`lnkd personal mcp revoke` ends every login. `lnkd personal mcp server start` runs the same
server in the background, `mcp server status` shows its port, the login code and the apps logged in, and
`mcp server stop` ends it.
