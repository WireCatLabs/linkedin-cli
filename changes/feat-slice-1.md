### Added

- `lnkd <profile> session start|status|end` signs in with an access token from your own LinkedIn app (Member Data
  Portability API (Member), scope `r_dma_portability_self_serve`). It says first that LinkedIn offers this only to
  members in the EEA and Switzerland, then the setup steps; it checks the token with `memberAuthorizations` and keeps
  the member's id as the account. An expired or revoked token is `session.expired`, with the steps to make a new one.
- `lnkd <profile> api member-authorizations|member-snapshot-data|member-change-logs`: LinkedIn's three read-only DMA
  calls, with `api list` and `api show`. Nothing writes to LinkedIn.
