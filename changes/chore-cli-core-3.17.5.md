### Fixed

- **Built on @wirecat/cli-core 3.17.5 and @wirecat/cli-base 3.3.2 (were 3.14.7 and 3.2.8).** Search by meaning uses
  `embeddinggemma-gpu` by default: the same EmbeddingGemma model through llama.cpp, 3-5x faster where a GPU answers,
  and a store moves to it a part per sync. Every WireCat tool that shares the store must be on this core, or it
  embeds the old vectors again. No console window flashes on Windows when a tool starts a program or a schedule
  runs. `mcp add hermes` adds the profile's MCP server to Hermes Agent.
- **A refused write names the line that allows it.** A permission level, a write switch or the read-only lock now
  refuses with the reason `permission.level`, `permission.ceiling` or `permission.read-only-lock` and the command the
  owner runs, with the real profile. A caller that matched the old refusal text sees new words.
