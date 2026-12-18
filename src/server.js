/**
 * FILE:      src/server.js
 * WHAT:      Builds the MCP server: registers every tool from src/core.js with its input schema and annotations.
 * WHY:       Shared by the stdio entry (src/stdio.js) and a later Streamable HTTP entry.
 * USAGE:     const server = buildServer({ client, liveClient, config }); await server.connect(transport)
 * DEPENDS:   @modelcontextprotocol/sdk, zod.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

// Public brand icon (same file as the kwtSMS plugin icon).
export const ICON_URL = 'https://raw.githubusercontent.com/kwtsms/kwtsms-ai/main/plugins/kwtsms/assets/kwtsms-icon.png';
import { z } from 'zod';
import { createTools } from './core.js';
import { VERSION } from './version.js';

/** Turns the plain input description in core.js into a zod shape for the SDK. */
function toZod(input) {
  const shape = {};
  for (const [name, spec] of Object.entries(input)) {
    let t;
    if (spec.type === 'array') t = z.array(z.string());
    else if (spec.type === 'boolean') t = z.boolean();
    else if (spec.enum) t = z.enum(spec.enum);
    else t = z.string();
    t = t.describe(spec.description || name);
    shape[name] = spec.required ? t : t.optional();
  }
  return shape;
}

/**
 * Asks the person, not the model, to approve one live send in a form (MCP elicitation, form mode).
 * Returns null when the app cannot show forms (then confirm: true alone decides), { ok: true } to send,
 * or { ok: false, message } not to send. Decline, cancel, no answer and errors all mean not sent.
 */
async function askToSend(lowServer, extra, s, timeout) {
  if (!lowServer.getClientCapabilities()?.elicitation?.form) return null;
  const msg = s.message.length > 200 ? `${s.message.slice(0, 200)}...` : s.message;
  const notSent = 'Nothing was sent and no credits were used.';
  try {
    const r = await lowServer.elicitInput({
      mode: 'form',
      message: `Send this SMS?\nTo: ${s.to}\nSender ID: ${s.sender}\nParts: ${s.parts} (${s.credits} credit${s.credits === 1 ? '' : 's'})\nMessage: ${msg}`,
      requestedSchema: {
        type: 'object',
        properties: { send: { type: 'boolean', title: 'Yes, send now', default: false } },
        required: ['send'],
      },
    }, { relatedRequestId: extra?.requestId, signal: extra?.signal, timeout });
    if (r.action === 'accept' && r.content?.send === true) return { ok: true };
    return { ok: false, message: `Not sent: you did not confirm. ${notSent}` };
  } catch (e) {
    return { ok: false, message: `Not sent: the confirmation form got no answer (${e?.message || 'error'}). ${notSent}` };
  }
}

/**
 * confirmForm: ask the person in a form before every live send when the app supports it (stdio entry).
 * Off by default: the hosted HTTP entry is not tested with forms yet.
 */
export function buildServer({ client, liveClient, config, now, confirmForm = false, confirmTimeoutMs = 120000 }) {
  // Brand icon, title and website in serverInfo (MCP 2025-11-25 icons), so clients that render
  // server icons show the kwtSMS logo.
  const server = new McpServer({
    name: 'kwtsms',
    title: 'kwtSMS',
    version: VERSION,
    websiteUrl: 'https://www.kwtsms.com',
    icons: [{ src: ICON_URL, mimeType: 'image/png', sizes: ['192x192'] }],
  });
  const tools = createTools({ client, liveClient, config, now });
  for (const [name, tool] of Object.entries(tools)) {
    server.registerTool(
      name,
      // Title also in annotations.title (connector directories ask for it).
      { title: tool.title, description: tool.description, inputSchema: toZod(tool.input), annotations: { title: tool.title, ...tool.annotations } },
      async (args, extra) => {
        try {
          const confirmLive = confirmForm ? (s) => askToSend(server.server, extra, s, confirmTimeoutMs) : null;
          return await tool.handler(args || {}, { confirmLive });
        } catch (e) {
          // never echo request bodies: they carry the API password
          return { isError: true, content: [{ type: 'text', text: `kwtSMS tool failed: ${e?.message || 'unknown error'}` }] };
        }
      },
    );
  }
  return server;
}
