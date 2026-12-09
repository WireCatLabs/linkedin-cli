### Fixed

- **cli-core 3.20.8.** Contacts never list the owner as a contact of their own, and a person kind's `chat` tie
  counts a private chat the owner only wrote to. The shared store moves to version 92: every other WireCat CLI that
  opens it needs a version that speaks it (`<cli> upgrade`).
