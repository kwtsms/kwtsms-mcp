/**
 * FILE:      src/version.js
 * WHAT:      The package version, one place (also used in the User-Agent token kwtsms-mcp/<version>).
 * WHY:       package.json, server.json and the MCP server info must agree; test/version.test.js checks it.
 * USAGE:     import { VERSION } from './version.js'
 * DEPENDS:   nothing.
 */
export const VERSION = '0.5.0';
