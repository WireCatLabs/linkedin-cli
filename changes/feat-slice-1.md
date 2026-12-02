### Added

- `lnkd <profile> session start|status|end` signs in with an access token from your own LinkedIn app (Member Data
  Portability API (Member), scope `r_dma_portability_self_serve`). LinkedIn offers this API only under the EU Digital
  Markets Act, to members in the EEA and Switzerland, and `session start` says so before the setup steps. It checks
  the token with `memberAuthorizations` and keeps the member's id as the account.
- `lnkd <profile> api member-authorizations|member-snapshot-data|member-change-logs`: LinkedIn's three read-only
  calls, with `api list` and `api show`. Nothing writes to LinkedIn.
- Error reasons an agent can act on: `session.expired` (make a new token, then `session start`),
  `session.token-refused` (check the pasted token, its app and scope, and the EEA limit), `session.no-member` (the
  token lacks the portability product), `snapshot.no-data` (the pages ended, or the domain is empty) and
  `linkedin.version-refused` (update lnkd).
