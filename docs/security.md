# Security

Know where `lnkd` keeps your token and settings, what a run record holds, and how to end every login.
The keyring, the permissions and the MCP rules that every WireCat tool shares are on the
[shared security page](https://wirecat.dev/en/docs/security).

`lnkd` keeps its settings in `config.json` and its state in the folders `lnkd doctor` shows. It reads from
`api.linkedin.com`. A posting profile also publishes and deletes posts there, and sends a post's photo or video to
`www.linkedin.com`, the only upload host it accepts. `session start` keeps your LinkedIn access token in the OS
keyring, or in a private file where no keyring works; the token goes only into the request's Authorization header,
never into an address, an answer or a run record. The token comes from your own LinkedIn app. To end it on LinkedIn, remove that
app under Settings & Privacy, Data privacy,
[Permitted Services](https://www.linkedin.com/psettings/permitted-services).
`lnkd personal session end` deletes the copy that `session start` kept on this computer.

## What `session end` deletes, and how to delete your LinkedIn data

`lnkd personal session end` deletes only the token: from the keyring, or from its private file. It keeps two things:

- the member id `session start` recorded for the profile, in the state folder's `accounts/personal.json` (readable
  by you only). `sync` and `status` use it to find the profile's copy;
- what `lnkd personal sync` copied into the shared WireCat store: your messages, connections, invitations and profile
  as LinkedIn's snapshot had them, the fresh messages of LinkedIn's changelog, and the changelog's bookkeeping
  (its position, the LinkedIn member ids it has tied to profile pages, the ids of messages it has finished; no
  message text).

Something you delete on LinkedIn leaves the copy too. A fresh message goes at the next changelog read that brings
its deletion. Anything else goes once two whole snapshot rounds in a row no longer list it, so a snapshot LinkedIn
cut short deletes nothing. Until then it stays in the copy.

To delete both, run `lnkd personal account remove --delete-data`. It signs the profile out, deletes the member id
file and the profile's settings, and deletes the profile's records from the store. `--dry-run` lists what it would
delete first; `--keep-data` deletes the sign-in but keeps the copy searchable. Run it when you leave LinkedIn's API
or when you ask for your data to be deleted: LinkedIn's terms for this API ask an app to delete a member's data on
request. Remove the app under Permitted Services on LinkedIn as well.

`--keep-data` also deletes the member id file, so a later `account remove --delete-data` on that profile refuses: it
no longer knows whose copy to delete. To delete the kept copy, run `lnkd personal session start` again with a token
of the same LinkedIn member, then `lnkd personal account remove --delete-data`.

While a sync round runs, LinkedIn's raw snapshot pages wait in the state folder, in
`checkpoints/personal/sync-pages/`, one file per page, readable by you only. The round's position is beside them in
`checkpoints/personal/sync.json`. When the round's last page is in, the pages become records in the store and the
folder is removed. `account remove` deletes the whole `checkpoints/personal` folder, with `--delete-data` and with
`--keep-data`, so no raw page stays behind. A round of another LinkedIn member is dropped at the next sync, and pages
that an earlier version of `lnkd` kept in the store are deleted at the member's next sync.

`LNKD_TOKEN` is for CI only. When it is set, it wins over the keyring and the file, and it serves every profile.
`session end` does not clear it: unset the variable yourself, and remove the app on LinkedIn.

`lnkd personal mcp serve --http` listens on `127.0.0.1` only, for browser apps that reach it through your own
tunnel. Each app logs in with a one-time code, and the server keeps a hash of each login it gives, in the state
folder, readable by you only. `lnkd personal mcp revoke` forgets every one of them.

A run record keeps the command line as you typed it, so `lnkd runs show` tells you what was run. A secret is still
stored as `[redacted]`: an option named like a token or password, a password in a link, a long opaque string. A
phone number is replaced by `[redacted]` inside the word you typed, message text included: one written with its "+" and
country code, or 11 to 15 digits in a row, so a long id of that length is hidden as well. To keep none of the words
you type, run `lnkd personal config set record_input false`.

A secret is also found by what it looks like, in a run record and in a kept error message: a token in a known
format (GitHub, OpenAI, Slack, AWS, Stripe, npm and the like), a `Bearer` credential, a random-looking string of 20 or
more characters, and a random-looking run of 20 or more lower-case hex characters, such as a hex key or a full commit
hash. The value after a secret name is hidden too, whether it follows `=`, `:` or a space: `password=`, `API_TOKEN=`,
`password hunter2`, `pin 1234`. Some secrets look like ordinary words and stay: a value of letters only after a
secret name and a space (`pin this message` stays), a hex key in upper case, a short commit hash or a UUID, a short
password typed without a secret name before it, and a secret inside a link or a file path unless it is in a known
format or after a secret name.

`config.json` is saved readable by you only (`0600`), and its folder is created for you only (`0700`). A file or
folder made by an older version may be open to other users of the computer: `lnkd doctor` lists each under
`files.problems` and prints the `chmod` that fixes it. Windows is not checked. Report a vulnerability as [SECURITY.md](https://github.com/WireCatLabs/linkedin-cli/blob/main/SECURITY.md)
says.
