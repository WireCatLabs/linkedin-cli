# Start with lnkd

`lnkd` reads your own LinkedIn data through LinkedIn's official Member Data Portability API: your profile,
connections, invitations and messages, one page at a time, and the changes of the last 28 days. LinkedIn opens this
API only to members in the EEA and Switzerland, with a token from your own LinkedIn app. A second profile, with a
token of a second app that has Share on LinkedIn, publishes the posts you write with `posts create`, each after you
say yes.

This version signs in with `session`, copies LinkedIn's whole snapshot of your data and its fresh messages into the
shared WireCat store on this computer with `sync`, where `wcat search all` finds it, and reads LinkedIn live with
`api`. `chats`, `messages` and `search messages` read your messages from that copy. `status` says how far the copy
is, and `account remove --delete-data` deletes it. You run the commands in a terminal or a script, or let an agent
run them, and you decide for each profile what an agent may run.

`lnkd doctor` shows what is set up, and the [command reference](commands.md) lists every command: the shared ones
such as `config` and `mcp`, `session` to sign in, `sync` and `status` for the copy, `chats`, `messages` and `search`
to read it, `posts` to publish and delete your posts, `account` to remove the copy, and `api` for LinkedIn's three
reads of your data.

Start with [installation](installation.md), then [usage](usage.md).
