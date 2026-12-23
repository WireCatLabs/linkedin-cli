### Added

- **`--credential-storage` works on every command** (cli-core 3.21.6), and `WIRECAT_CREDENTIAL_STORAGE` says the same for
  every WireCat CLI on the computer. `file` is for a computer with no keyring.

### Changed — may break callers

- **A locked or unreachable keyring is `provider_unavailable` with reason `credentials.unreachable`** (exit 12; cli-core
  3.22.0, cli-base 3.8.0). It was `configuration_error` with `keyring.unreachable` (exit 3). Watch for: a script that
  matched the old reason or exit 3 must match the new ones.
- **`--credential-storage keyring` means the keyring only** (cli-base 3.7.1). A locked keyring is then an error, and
  nothing goes to the file. Leave the option out for the keyring with the file behind it.

### Fixed

- **`session end` with a locked keyring is an error** (cli-core 3.23.0). It answered that no token was
  stored and exited 0, and the token was there again after the unlock.
- **`chats list <word>` finds a chat by its title** (cli-core 3.21.0).
- **Search by meaning reads about a quarter of the bytes** (cli-core 3.21.1, store version 95). The store's migration is
  one way: other WireCat CLIs that open the same store need a version that knows it (`<cli> upgrade`).
- **`store recover` stopped half way no longer leaves you without a store** (cli-core 3.23.0).
