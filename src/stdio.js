#!/usr/bin/env node
/**
 * FILE:      src/stdio.js
 * WHAT:      `kwtsms-mcp` command: runs the kwtSMS MCP server over stdio for Claude Desktop, Claude Code, Cursor and
 *            any MCP client. Settings come only from environment variables (see README).
 * WHY:       AI assistants start local MCP servers as a process and talk JSON-RPC over stdin/stdout.
 * USAGE:     KWTSMS_USERNAME=... KWTSMS_PASSWORD=... npx -y kwtsms-mcp     |    kwtsms-mcp --help
 * DEPENDS:   kwtsms, @modelcontextprotocol/server (v2).
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { KwtSMS } from 'kwtsms';
import { buildServer, loadKwtSkills } from './server.js';
import { configFromEnv, guardClient } from './core.js';
import { VERSION } from './version.js';

const HELP = `kwtsms-mcp ${VERSION}: kwtSMS SMS gateway as an MCP server (stdio).

Environment:
  KWTSMS_USERNAME, KWTSMS_PASSWORD   kwtSMS API username and password (required; use an API user, not your login)
  KWTSMS_SENDER_ID                   sender ID used for every send (default KWT-SMS, for testing only)
  KWTSMS_MCP_ALLOW_LIVE=1 (or true)  allow send_sms (real delivery); without it only preview_sms and send_test_sms work.
                                     Apps that show forms ask you to approve each send_sms first (2 minutes to answer).
  KWTSMS_MCP_MAX_PER_HOUR            most numbers per hour (default: no limit)
  KWTSMS_MCP_MAX_CREDITS_PER_DAY     most credits per day (default: no limit)
  KWTSMS_MCP_ALLOWED_PREFIXES        comma list of allowed country codes (default: every country your account covers)
  KWTSMS_LOG_FILE                    JSONL log of API calls, password masked (default: no log)

Tools: preview_sms, send_test_sms, send_sms, get_balance, list_sender_ids, check_coverage, validate_numbers, get_message_status.
`;

if (process.argv.includes('-h') || process.argv.includes('--help')) {
  process.stdout.write(HELP);
  process.exit(0);
}
if (process.argv.includes('--version')) {
  process.stdout.write(VERSION + '\n');
  process.exit(0);
}

let config;
try {
  config = configFromEnv();
} catch (e) {
  process.stderr.write(`kwtsms-mcp: ${e.message}\n`);
  process.exit(1);
}
if (!config.username || !config.password) {
  process.stderr.write('kwtsms-mcp: set KWTSMS_USERNAME and KWTSMS_PASSWORD (see kwtsms-mcp --help)\n');
  process.exit(1);
}
const options = { senderId: config.senderId, logFile: process.env.KWTSMS_LOG_FILE || '', appName: `kwtsms-mcp/${VERSION}` };
// Both clients share one rate guard state through a single guarded dispatcher.
const testRaw = new KwtSMS(config.username, config.password, { ...options, testMode: true });
const liveRaw = config.allowLive ? new KwtSMS(config.username, config.password, { ...options, testMode: false }) : null;
const guard = guardClient({
  send: (m, msg, s, live) => (live ? liveRaw : testRaw).send(m, msg, s),
  verify: () => testRaw.verify(), senderids: () => testRaw.senderids(), coverage: () => testRaw.coverage(),
  validate: (m) => testRaw.validate(m), status: (id) => testRaw.status(id),
});
const client = { ...['verify', 'senderids', 'coverage', 'validate', 'status'].reduce((o, k) => ({ ...o, [k]: (...a) => guard[k](...a) }), {}),
  send: (m, msg, s) => guard.send(m, msg, s, false) };
const liveClient = liveRaw ? { send: (m, msg, s) => guard.send(m, msg, s, true) } : null;

// The person approves each live send in a form when the app supports it.
// serveStdio answers both the current protocol (2026-07-28) and the older revisions (initialize).
const skills = await loadKwtSkills();
serveStdio(() => buildServer({ client, liveClient, config, confirmForm: true, skills }));
