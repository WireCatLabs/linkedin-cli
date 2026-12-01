# Start with lnkd

Your agent answers questions about your own LinkedIn data in your own words: your messages, connections,
invitations and profile. You run the same commands in a terminal or a script, and you decide for each profile what
an agent may run.

`lnkd` is the command-line tool that does this. It reads LinkedIn's official Member Data Portability API, which
LinkedIn opens only to members in the EEA and Switzerland, with a token from your own LinkedIn app. It only reads.

`lnkd doctor` shows what is set up, and the [command reference](commands.md) lists every command: the shared ones
such as `config` and `mcp`, `session` to sign in, and `api` for LinkedIn's three reads.

Start with [installation](installation.md), then [usage](usage.md).
