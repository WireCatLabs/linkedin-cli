### Fixed

- **`sync` reads LinkedIn's snapshot to its real end.** It now reads until LinkedIn answers "No data found for this
  memberId", as LinkedIn's docs say, instead of stopping at `paging.total`, which the same docs say may not match the
  pages. When the end and `total` disagree, or `total` changes during the round, the records are still imported, and
  the answer says the copy may not be whole (`snapshot.unsteady`). Any other 404 fails the run and the next run reads
  that page again. A page with no data, or a snapshot past 400 pages, is refused as incomplete. Past the announced
  `total`, progress shows no total.
