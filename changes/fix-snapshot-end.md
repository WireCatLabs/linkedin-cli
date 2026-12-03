### Fixed

- **`sync` reads LinkedIn's snapshot to its real end.** It now reads until LinkedIn answers "No data found for this
  memberId", as LinkedIn's docs say, instead of stopping at `paging.total`, which the same docs say may count too few
  pages. Any other 404 fails the run and the next run reads that page again, a page with no data is refused, and a
  snapshot past 400 pages is refused as incomplete.
