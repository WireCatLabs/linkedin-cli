### Fixed

- **lnkd names its own MCP port for WireCat Desktop.** The manifest (`lnkd --wcat-describe`) now gives the MCP
  server's port, 8749. Desktop took it from the site's list of tools before, and that list no longer keeps it.
