### Changed — may break callers

- **Rename `LNKD_*` to `WCLNKD_*`.** From this release lnkd reads only the `WCLNKD_` names (`WCLNKD_PROFILE`,
  `WCLNKD_TOKEN`, `WCLNKD_READ_ONLY`, `WCLNKD_CONFIG_DIR`, `WCLNKD_STATE_DIR`, `WCLNKD_CACHE_DIR`,
  `WCLNKD_NO_UPDATE_CHECK`); the old `LNKD_*` names do nothing. Rename them in your shell profile, scripts, CI, cron
  jobs and systemd units. Restart a running `mcp serve` or `mcp server`.
