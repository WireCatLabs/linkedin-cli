### Fixed

- **Times show in your computer's time zone, with the offset** (`2026-01-15 00:30 +01:00`), from cli-core 3.9.0 and
  cli-base 3.2.1. `--json` keeps the UTC fields and adds a `<field>_local` field beside each, plus `meta.timezone`.
- **`lnkd --help` is shorter.** The list of other WireCat tools is replaced by `wcat search all` and `wcat --help`,
  and the line for agents (`lnkd skill show`) comes first.
