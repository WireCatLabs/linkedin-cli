# Start with lnkd

`lnkd` reads your own LinkedIn data through LinkedIn's official Member Data Portability API: your profile,
connections, invitations and messages, one page at a time, and the changes of the last 28 days. LinkedIn opens this
API only to members in the EEA and Switzerland, with a token from your own LinkedIn app. `lnkd` only reads.

This version signs in with `session` and reads with `api`, LinkedIn's three reads as they are. It keeps no copy of
your data yet, and it has no search. You run the commands in a terminal or a script, or let an agent run them, and you
decide for each profile what an agent may run.

`lnkd doctor` shows what is set up, and the [command reference](commands.md) lists every command: the shared ones
such as `config` and `mcp`, `session` to sign in, and `api` for LinkedIn's three reads.

Start with [installation](installation.md), then [usage](usage.md).
