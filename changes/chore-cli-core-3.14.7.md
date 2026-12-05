### Added

- **`lnkd posts search` finds your own posts in the copy**, by the words of their title and text, and by meaning once
  `wcat sync` built their vectors. `--exact` matches the words as written. Each hit says how it was found
  (`found_by`). From cli-core 3.14.7.

### Fixed

- **The search hint names commands that exist.** When messages or posts are found by words only, the answer now
  says `wcat models download <model>`, then `wcat sync`. Before, it named `lnkd conversations rebuild` and
  `lnkd models download`, which lnkd does not have.
