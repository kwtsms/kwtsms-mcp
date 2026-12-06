# Changelog

## [Unreleased]

### Added
- When Test mode is on in your kwtSMS account, a real send now says it was queued as a test and not delivered.
- The server now shows the kwtSMS logo and name in MCP clients that display server icons (Claude Desktop extension icon included).
- Get message status on a test-mode message (ERR030) now explains that test messages stay in the queue and how to get the credits back.
- Each tool now carries its title in its annotations too, so client forms that read the title from there show it.
- The MCP Registry entry now lists the optional limit settings (numbers per send, per hour, credits per day, allowed country codes, log file) that the README already documents.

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
