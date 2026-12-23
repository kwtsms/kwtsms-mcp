# Changelog

## [0.5.0]

### Added
- A skill, `send-sms-with-kwtsms`, for apps that load MCP skills: how to preview, test and send an SMS with these
  tools, the phone number format, Arabic and Unicode message length, Sender ID, and never sending live without your OK.
- The server also speaks the newest MCP protocol revision (2026-07-28) and still answers older revisions.
- In apps that show forms (MCP elicitation), you approve each live send yourself: the form shows the number,
  Sender ID, parts and credits. Decline or no answer in 2 minutes means nothing is sent.

### Changed
- Needs Node.js 20 or newer (Node.js 18 is no longer supported).
- No default hourly, daily or country limit: numbers in every country your account covers work. To keep the old limits,
  set `KWTSMS_MCP_MAX_PER_HOUR=50`, `KWTSMS_MCP_MAX_CREDITS_PER_DAY=100` and `KWTSMS_MCP_ALLOWED_PREFIXES=965`.

## [0.4.0] - 2026-12-14

### Changed
- Preview, test send, send and validate take one phone number per call (`mobile`, a string). The `mobiles` list and
  the `KWTSMS_MCP_MAX_NUMBERS` setting are removed.
- The client_ref description asks the model to reuse the same id when it retries a send.

### Fixed
- Bug fixes.

## [0.3.0] - 2026-12-09

### Added
- A real send says when your account's Test mode turned it into a test.
- kwtSMS logo and name in MCP clients that show server icons.
- Message status explains test-mode messages (ERR030).
- Tool titles and hints also in the tool annotations.
- The MCP Registry entry lists the optional limit settings.

### Changed
- Credit values use the exact decimal values when the API sends them.

## [0.2.2] - 2026-11-16

### Changed
- The MCP Registry entry now also lists the hosted server (https://mcp.kwtsms.com/mcp), so clients can connect without installing anything.
- The five account read tools (balance, sender IDs, coverage, validate, message status) now mark themselves as read-only, not destructive and limited to your own account, so AI clients treat them as safe reads.

## [0.2.1] - 2026-11-09

### Changed
- Also reads its settings from the standard Claude plugin option names, so the kwtSMS plugin for Claude passes settings the way Anthropic recommends.

## [0.2.0] - 2026-11-09

### Changed
- Three tools instead of one for sending: preview_sms (checks numbers, parts and credits, sends nothing), send_test_sms (not delivered) and send_sms (real SMS, only when live sending is on). Clients can now ask before real sends only.
- send_sms still accepts the old mode setting (preview, test) from 0.1.
- Clearer tool descriptions; a failed number check is reported as an error.

## [0.1.2] - 2026-11-09

### Changed
- New README with a 3-step start.
- Bug fixes.

## [0.1.1] - 2026-11-09

### Added
- Claude Desktop extension: download kwtsms-mcp.mcpb from the GitHub release and open it with Claude Desktop to install; it asks for your API username and password and stores the password securely.

## [0.1.0] - 2026-11-08

### Added
- First release: kwtSMS as an MCP server for AI assistants.
- Tools to send SMS, read the balance, list Sender IDs, check coverage, validate numbers and read message status.
- Safe by default: preview and test mode only until the account owner allows live sending; send limits.
