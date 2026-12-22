/**
 * FILE:      src/server.js
 * WHAT:      Builds the MCP server: registers every tool from src/core.js with its input schema and annotations.
 * WHY:       Shared by the stdio entry (src/stdio.js) and a later Streamable HTTP entry.
 * USAGE:     const server = buildServer({ client, liveClient, config }); await server.connect(transport)
 * DEPENDS:   @modelcontextprotocol/server (v2), zod 4.
 */

import { McpServer, inputRequired, inputResponse, acceptedContent, CLIENT_CAPABILITIES_META_KEY } from '@modelcontextprotocol/server';
import { loadSkills } from '@modelcontextprotocol/server/ext/skills/node';
import { createHmac, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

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
  return z.object(shape); // SDK v2 wants a z.object, not a raw shape
}

const SEND_FORM = z.object({ send: z.boolean() });

// Ties a yes to the exact send the person saw: an app that calls again with other arguments is refused.
const FORM_KEY = randomBytes(32);
const formState = (s) => createHmac('sha256', FORM_KEY).update(JSON.stringify([s.to, s.sender, s.message])).digest('hex');

/** The text as shown in the form: every line marked, no direction-control characters, so it cannot pass for form lines. */
const quoted = (text) => text.replace(/[\u202A-\u202E\u2066-\u2069]/g, '').split(/\r\n|[\n\r\u2028\u2029]/).map((l) => `> ${l}`).join('\n');

/**
 * Asks the person, not the model, to approve one live send in a form (MCP elicitation, form mode).
 * Returns null when the app cannot show forms (then confirm: true alone decides), { ok: true } to send,
 * { ok: false, message } not to send, or { ask } (protocol 2026-07-28: the call returns the form to the app,
 * which answers and calls again). The form shows the whole text, never a cut one. Decline, cancel, no answer and errors all mean not sent.
 */
async function askToSend(lowServer, ctx, s, timeout) {
  const modern = ctx.mcpReq.envelope?.[CLIENT_CAPABILITIES_META_KEY];
  const caps = modern || lowServer.getClientCapabilities();
  const forms = caps?.elicitation;
  // An empty object means form support in revisions before url mode.
  if (!forms || (!forms.form && Object.keys(forms).length > 0)) return null;
  const notSent = 'Nothing was sent and no credits were used.';
  const params = {
    mode: 'form',
    message: `Send this SMS?\nTo: ${s.to}\nSender ID: ${s.sender}\nParts: ${s.parts} (${s.credits} credit${s.credits === 1 ? '' : 's'})\nMessage:\n${quoted(s.message)}`,
    requestedSchema: {
      type: 'object',
      properties: { send: { type: 'boolean', title: 'Yes, send now', default: false } },
      required: ['send'],
    },
  };
  if (modern) {
    // 2026-07-28: no mid-call request. Ask by returning the form; the answer comes with the repeated call.
    const view = inputResponse(ctx.mcpReq.inputResponses, 'send');
    if (view.kind === 'missing') return { ask: inputRequired({ inputRequests: { send: inputRequired.elicit(params) }, requestState: formState(s) }) };
    if (ctx.mcpReq.requestState() !== formState(s)) return { ok: false, message: `Not sent: the number, Sender ID or text changed after the form was shown. ${notSent}` };
    if (acceptedContent(ctx.mcpReq.inputResponses, 'send', SEND_FORM)?.send === true) return { ok: true };
    return { ok: false, message: `Not sent: you did not confirm. ${notSent}` };
  }
  try {
    const r = await ctx.mcpReq.elicitInput(params, { signal: ctx.mcpReq.signal, timeout });
    if (r.action === 'accept' && r.content?.send === true) return { ok: true };
    return { ok: false, message: `Not sent: you did not confirm. ${notSent}` };
  } catch (e) {
    return { ok: false, message: `Not sent: the confirmation form got no answer (${e?.message || 'error'}). ${notSent}` };
  }
}

/** Loads the bundled skills (one folder per skill under skills/) once; pass the result to buildServer. */
export function loadKwtSkills() {
  return loadSkills(fileURLToPath(new URL('../skills', import.meta.url)));
}

/**
 * confirmForm: ask the person in a form before every live send when the app supports it (stdio entry).
 * Off by default: the hosted HTTP entry is not tested with forms yet.
 */
export function buildServer({ client, liveClient, config, now, confirmForm = false, confirmTimeoutMs = 120000, skills }) {
  // Brand icon, title and website in serverInfo (MCP 2025-11-25 icons), so clients that render
  // server icons show the kwtSMS logo.
  const server = new McpServer({
    name: 'kwtsms',
    title: 'kwtSMS',
    version: VERSION,
    websiteUrl: 'https://www.kwtsms.com',
    icons: [{ src: ICON_URL, mimeType: 'image/png', sizes: ['192x192'] }],
  }, skills ? { extensions: [skills] } : undefined);
  const tools = createTools({ client, liveClient, config, now });
  for (const [name, tool] of Object.entries(tools)) {
    server.registerTool(
      name,
      // Title also in annotations.title (connector directories ask for it).
      { title: tool.title, description: tool.description, inputSchema: toZod(tool.input), annotations: { title: tool.title, ...tool.annotations } },
      async (args, ctx) => {
        try {
          const confirmLive = confirmForm ? (s) => askToSend(server.server, ctx, s, confirmTimeoutMs) : null;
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
