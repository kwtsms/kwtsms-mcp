/**
 * FILE:      src/core.js
 * WHAT:      The kwtSMS MCP tool layer: tool definitions, input checks, send safety (modes, caps, allowed prefixes,
 *            fixed sender, client_ref de-duplication) and SMS segment math. No transport code here.
 * WHY:       One tool layer for every transport: stdio now (src/stdio.js), Streamable HTTP later (hosted server).
 * USAGE:     const tools = createTools({ client, config }); tools.send_sms.handler({...})
 * DEPENDS:   kwtsms (kwtsms-js) for phone normalisation and message cleaning; a KwtSMS-like client object.
 */

import { cleanMessage, validatePhoneInput } from 'kwtsms';

/** GSM 03.38 basic and extension characters (an SMS with only these uses 160/153 characters per part). */
const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€';

/** Parts and encoding of an SMS text, the way operators bill it. */
export function segments(text) {
  let gsm = true;
  let units = 0;
  for (const ch of text) {
    if (GSM_BASIC.includes(ch)) units += 1;
    else if (GSM_EXT.includes(ch)) units += 2;
    else { gsm = false; break; }
  }
  if (gsm) {
    return { encoding: 'GSM-7', characters: units, parts: units <= 160 ? 1 : Math.ceil(units / 153) };
  }
  const length = [...text].reduce((n, ch) => n + (ch.codePointAt(0) > 0xffff ? 2 : 1), 0);
  return { encoding: 'UCS-2 (Unicode, Arabic)', characters: length, parts: length <= 70 ? 1 : Math.ceil(length / 67) };
}

/** Reads the operator's settings from the environment; nothing here can be changed by the AI model. */
// Plugin hosts pass settings with the PLUGIN_OPTION_<KEY> names (see withPluginOptions); the
// KWTSMS_* names keep working for every other client. A KWTSMS_* value wins when both are set.
const PLUGIN_NAMES = {
  KWTSMS_USERNAME: 'USERNAME', KWTSMS_PASSWORD: 'PASSWORD', KWTSMS_SENDER_ID: 'SENDER_ID', KWTSMS_MCP_ALLOW_LIVE: 'ALLOW_LIVE',
  KWTSMS_MCP_MAX_PER_HOUR: 'MAX_PER_HOUR',
  KWTSMS_MCP_MAX_CREDITS_PER_DAY: 'MAX_CREDITS_PER_DAY', KWTSMS_MCP_ALLOWED_PREFIXES: 'ALLOWED_COUNTRIES',
};
export function withPluginOptions(env) {
  const out = { ...env };
  for (const [ours, key] of Object.entries(PLUGIN_NAMES)) {
    const v = env[`CLAUDE_PLUGIN_OPTION_${key}`];
    if (!out[ours] && v !== undefined && v !== '') out[ours] = v;
  }
  return out;
}

export function configFromEnv(rawEnv = process.env) {
  const env = withPluginOptions(rawEnv);
  // A limit that was set but cannot be read must not turn into "no limit".
  const limit = (name) => {
    const v = String(env[name] ?? '').trim();
    if (!v) return Infinity;
    if (!/^[1-9]\d*$/.test(v)) throw new Error(`${name} must be a whole number of 1 or more, or not set for no limit.`);
    return Number(v);
  };
  const prefixes = String(env.KWTSMS_MCP_ALLOWED_PREFIXES ?? '').trim();
  const allowedPrefixes = prefixes.split(',').map((s) => s.trim()).filter(Boolean);
  if (prefixes && (!allowedPrefixes.length || !allowedPrefixes.every((s) => /^\d+$/.test(s)))) {
    throw new Error('KWTSMS_MCP_ALLOWED_PREFIXES must be country codes, comma separated, for example 965,966.');
  }
  return {
    username: env.KWTSMS_USERNAME || '',
    password: env.KWTSMS_PASSWORD || '',
    senderId: env.KWTSMS_SENDER_ID || 'KWT-SMS',
    allowLive: ['1', 'true'].includes(String(env.KWTSMS_MCP_ALLOW_LIVE || '').toLowerCase()), // 'true' comes from plugin settings
    maxSendsPerHour: limit('KWTSMS_MCP_MAX_PER_HOUR'),
    maxCreditsPerDay: limit('KWTSMS_MCP_MAX_CREDITS_PER_DAY'),
    allowedPrefixes,
  };
}

// The kwtSMS firewall bans an
// address after repeated FAILED logins (ERR003); successful calls are not counted. So the important part is to stop
// after an account error instead of retrying; spacing the calls (one at a time) is extra care for loops.
export const MIN_GAP_MS = 1500; // one call at a time, a calm pace
const STOP_CODES = new Set(['ERR001', 'ERR002', 'ERR003', 'ERR004', 'ERR005', 'ERR024', 'ERR034']);
const STOP_TEXT = /username or password|authentication error|not have api access|has been blocked|api lockdown|banned proxy|api off|required parameter is missing/i;

/** Wraps a KwtSMS client: one call at a time, MIN_GAP_MS apart, and no calls after an account error. */
export function guardClient(client, { gapMs = MIN_GAP_MS, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let last = -Infinity;
  let queue = Promise.resolve();
  let stopped = null;
  const stopReply = () => ({
    result: 'ERROR',
    code: stopped,
    description: `Stopped after ${stopped}: fix the kwtSMS setting (API username, password, IP or account) and restart this server. Repeated calls can get this address blocked.`,
  });
  const call = (name, args) => {
    const run = async () => {
      if (stopped) return name === 'verify' ? [false, null, stopReply().description] : stopReply();
      const wait = last + gapMs - now();
      if (wait > 0) await sleep(wait);
      last = now();
      const r = await client[name](...args);
      if (Array.isArray(r)) { if (r[0] === false && STOP_TEXT.test(String(r[2] || ''))) stopped = 'ERR003'; }
      else if (r && STOP_CODES.has(r.code)) stopped = r.code;
      return r;
    };
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  };
  return new Proxy(client, {
    get(target, prop) {
      const v = target[prop];
      return typeof v === 'function' && ['send', 'verify', 'senderids', 'coverage', 'validate', 'status'].includes(prop)
        ? (...args) => call(prop, args) : v;
    },
  });
}

const text = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] });
const fail = (message) => ({ isError: true, content: [{ type: 'text', text: message }] });

/** Numbers are shown to the model only partly, so they do not spread through chat logs. */
const mask = (n) => (n.length > 6 ? n.slice(0, 5) + '*'.repeat(n.length - 7) + n.slice(-2) : n);

/**
 * Builds the tools. `client` is a KwtSMS instance (or a test double); `liveClient` is the same account with
 * test mode off, only created when the operator allows live sends.
 */
export function createTools({ client, liveClient = null, config, now = () => Date.now() }) {
  const sentLog = []; // { at, numbers, credits } for the hourly and daily caps
  const refs = new Map(); // client_ref -> earlier result, oldest first
  const MAX_REFS = 5000; // memory bound: the oldest id is forgotten first

  // One phone number per call: the tools never take a list of recipients.
  function prepare(mobile, message) {
    const raw = typeof mobile === 'number' ? String(mobile) : mobile;
    if (typeof raw !== 'string' || !raw.trim()) return { error: 'Give one phone number.' };
    const valid = [];
    const invalid = [];
    const [ok, err, normalized] = validatePhoneInput(raw);
    if (!ok) invalid.push({ input: raw, error: err });
    else if (config.allowedPrefixes.length && !config.allowedPrefixes.some((p) => normalized.startsWith(p))) {
      invalid.push({ input: raw, error: `country not allowed (allowed: ${config.allowedPrefixes.join(', ')})` });
    } else valid.push(normalized);
    const cleaned = cleanMessage(String(message || ''));
    if (!cleaned.trim()) return { error: 'The message is empty after cleaning (emoji and hidden characters are removed).' };
    const seg = segments(cleaned);
    return { valid, invalid, cleaned, seg, credits: seg.parts * valid.length };
  }

  function capsBlock(numbers, credits) {
    const t = now();
    const hour = sentLog.filter((s) => t - s.at < 3600e3).reduce((n, s) => n + s.numbers, 0);
    const day = sentLog.filter((s) => t - s.at < 86400e3).reduce((n, s) => n + s.credits, 0);
    if (hour + numbers > config.maxSendsPerHour) return `Hourly limit reached (${config.maxSendsPerHour} numbers an hour).`;
    if (day + credits > config.maxCreditsPerDay) return `Daily credit limit reached (${config.maxCreditsPerDay} credits a day).`;
    return null;
  }

  // Directory rules (read and write in separate tools; descriptions state facts only):
  // preview_sms is read-only and local, send_test_sms delivers nothing, send_sms is the live send. send_sms still
  // accepts the 0.1.x `mode` argument (preview, test) so older prompts keep working; it says so in its result.
  const NOTE_TEST = 'Test send: not delivered; its credits are held until you delete it from the Sending Queue in your kwtSMS account.';
  const NOTE_OLD = 'mode is from kwtsms-mcp 0.1; use preview_sms or send_test_sms.';
  // The send answer carries "test": true when the account's own
  // Test mode setting forced test=1; then a live send was NOT delivered and the user must be told why.
  const NOTE_ACCOUNT_TEST = 'Test mode is on in your kwtSMS account: this SMS was queued as a test and not delivered. ' +
    'Its credits are held until you delete it from the Sending Queue. Turn Test mode off in your kwtSMS account to deliver.';
  // A timeout or network error says nothing about whether kwtSMS got the request: never invite a blind resend.
  const NOTE_UNKNOWN = 'The outcome is unknown: the request may have reached kwtSMS and the SMS may be sent. ' +
    'Do not resend with a new client_ref before checking the Sending Queue or reports in your kwtSMS account; ' +
    'a retry with the same client_ref is safe and sends nothing.';
  const NOTE_REF_UNKNOWN = 'The first send with this client_ref ended with an unknown outcome (timeout or network error); not sent again. ' +
    'Check the Sending Queue or reports in your kwtSMS account.';
  const PENDING = Symbol('pending');

  function summaryOf(p, kind) {
    return {
      kind,
      sender: config.senderId,
      recipients: p.valid.map(mask),
      invalid: p.invalid.map((i) => ({ input: mask(i.input), error: i.error })),
      message: p.cleaned,
      encoding: p.seg.encoding,
      characters: p.seg.characters,
      parts_per_number: p.seg.parts,
      estimated_credits: p.credits,
    };
  }

  async function doSend(kind, { mobile, message, client_ref: ref }, extraNote, confirmLive = null) {
    if (ref && String(ref).length > 128) return fail('client_ref is too long (at most 128 characters). Nothing was sent.');
    if (ref && refs.has(ref)) {
      const earlier = refs.get(ref);
      if (earlier === PENDING) return fail('A send with this client_ref is still running. Wait for its result; nothing was sent again.');
      return text({ ...earlier, note: earlier.outcome_unknown ? NOTE_REF_UNKNOWN : 'Already sent with this client_ref; not sent again.' });
    }
    const p = prepare(mobile, message);
    if (p.error) return fail(p.error);
    const summary = summaryOf(p, kind);
    if (p.valid.length === 0) return fail('No valid numbers to send to.');
    const blocked = capsBlock(p.valid.length, p.credits);
    if (blocked) return fail(blocked);
    const api = kind === 'live' ? liveClient : client;
    // Hold the ref before the request: a retry or a parallel call with the same ref must not send twice.
    if (ref) {
      refs.set(ref, PENDING);
      if (refs.size > MAX_REFS) refs.delete(refs.keys().next().value);
    }
    // The person approves exactly what is sent (server-cleaned text, normalized number); the ref stays held meanwhile.
    if (confirmLive) {
      const c = await confirmLive({ to: p.valid[0], sender: config.senderId, parts: p.seg.parts, credits: p.credits, message: p.cleaned });
      if (c?.ask) { // the app answers a form first (protocol 2026-07-28) and calls again: nothing is held meanwhile
        if (ref) refs.delete(ref);
        return c.ask;
      }
      const late = c?.ok ? capsBlock(p.valid.length, p.credits) : null; // other sends may have used the caps while the form was open
      if ((c && !c.ok) || late) {
        if (ref) refs.delete(ref);
        return fail(late || c.message);
      }
    }
    let r;
    try {
      r = await api.send(p.valid, p.cleaned, config.senderId);
    } catch (e) {
      r = { result: 'ERROR', code: 'NETWORK', description: String(e?.message || e) };
    }
    // Prefer the *-exact credit fields; the plain key gets the exact value.
    if (r) for (const k of ['points-charged', 'balance-after']) if (typeof r[`${k}-exact`] === 'number') r[k] = r[`${k}-exact`];
    const ok = r && (r.result === 'OK' || r.result === 'PARTIAL');
    const accountTest = ok && kind === 'live' && r.test === true; // the account's own Test mode forced test=1
    // kwtSMS answered with an ERRxxx code: nothing was sent. Any other failure (timeout, network) may have sent it.
    const unknown = !ok && !/^ERR\d+$/.test(String(r?.code || ''));
    // An unknown outcome may have sent: it counts toward the hourly and daily caps too.
    while (sentLog.length && now() - sentLog[0].at > 86400e3) sentLog.shift();
    if (ok || unknown) sentLog.push({ at: now(), numbers: p.valid.length, credits: ok ? Number(r['points-charged'] ?? p.credits) : p.credits });
    const note = [kind === 'test' ? NOTE_TEST : '', accountTest ? NOTE_ACCOUNT_TEST : '', unknown ? NOTE_UNKNOWN : '', extraNote || '']
      .filter(Boolean).join(' ') || undefined;
    const out = {
      ...summary,
      sent: ok,
      result: r?.result,
      msg_id: r?.['msg-id'],
      credits_charged: r?.['points-charged'],
      balance_after: r?.['balance-after'],
      account_test_mode: accountTest || undefined,
      error: ok ? undefined : [r?.code, r?.description, unknown ? undefined : r?.action].filter(Boolean).join(': '),
      outcome_unknown: unknown || undefined,
      note,
    };
    if (ref) {
      if (ok || unknown) refs.set(ref, out);
      else refs.delete(ref); // a clear rejection: the caller may fix the input and retry with the same ref
    }
    return ok ? text(out) : { isError: true, content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
  }

  const SEND_INPUT = {
    mobile: { type: 'string', required: true, description: 'One phone number in international format, for example 965XXXXXXXX' },
    message: { type: 'string', required: true, description: 'SMS text, Arabic or English' },
  };
  const REF_INPUT = {
    client_ref: {
      type: 'string',
      description: 'Id for this send, for example an order number. Give one on every send and reuse the SAME id when you retry: ' +
        'a repeated id returns the first result and sends nothing, also after a timeout or network error. ' +
        'At most 128 characters; the last 5000 ids are remembered until the server restarts.',
    },
  };

  return {
    preview_sms: {
      title: 'Preview SMS',
      description:
        'Checks and normalizes one phone number, cleans the message, and counts SMS parts and credits. Sends nothing ' +
        'and makes no network call. Shows the Sender ID that sending uses.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      input: { ...SEND_INPUT },
      async handler({ mobile, message }) {
        const p = prepare(mobile, message);
        if (p.error) return fail(p.error);
        return text({ ...summaryOf(p, 'preview'), sent: false });
      },
    },

    send_test_sms: {
      title: 'Send test SMS',
      description:
        'Sends the SMS to one phone number through kwtSMS in test mode (test=1): it is not delivered. Its credits are held ' +
        'until the message is deleted from the Sending Queue in the kwtSMS account. Hourly and daily limits apply.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      input: { ...SEND_INPUT, ...REF_INPUT },
      async handler(args) {
        return doSend('test', args);
      },
    },

    send_sms: {
      title: 'Send SMS',
      description:
        'Sends the SMS to one phone number through kwtSMS and charges credits. Works only when the account owner switched ' +
        'live sending on (KWTSMS_MCP_ALLOW_LIVE) and requires confirm: true. In apps that show forms, the person also ' +
        'approves each send in a form first. The Sender ID is the one the owner set. ' +
        'Hourly and daily limits apply.',
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
      input: {
        ...SEND_INPUT,
        confirm: { type: 'boolean', description: 'Must be true to send' },
        ...REF_INPUT,
        mode: { type: 'string', enum: ['preview', 'test', 'live'], description: 'Deprecated (0.1.x): preview and test map to preview_sms and send_test_sms' },
      },
      async handler({ mode, confirm = false, ...args }, { confirmLive = null } = {}) {
        if (mode === 'preview') {
          const p = prepare(args.mobile, args.message);
          if (p.error) return fail(p.error);
          return text({ ...summaryOf(p, 'preview'), sent: false, note: NOTE_OLD });
        }
        if (mode === 'test') return doSend('test', args, NOTE_OLD);
        if (mode !== undefined && mode !== 'live') return fail('mode must be preview, test or live (deprecated; use the separate tools).');
        if (!config.allowLive || !liveClient) {
          return fail('Live sending is switched off by the account owner (KWTSMS_MCP_ALLOW_LIVE). send_test_sms sends without delivering.');
        }
        if (confirm !== true) return fail('Not sent: send_sms requires confirm: true.');
        return doSend('live', args, undefined, confirmLive);
      },
    },

    get_balance: {
      title: 'Get balance',
      description: 'Returns the credit balance of the kwtSMS account.',
      // Bounded private account read: openWorldHint false, destructiveHint false.
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      input: {},
      async handler() {
        const [ok, balance, error] = await client.verify();
        return ok ? text({ balance }) : fail(`Could not read the balance: ${error}`);
      },
    },

    list_sender_ids: {
      title: 'List sender IDs',
      description: 'Lists the Sender IDs registered on the kwtSMS account and shows which one this server sends with.',
      // Bounded private account read: openWorldHint false, destructiveHint false.
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      input: {},
      async handler() {
        const r = await client.senderids();
        return r?.result === 'OK' ? text({ sender_ids: r.senderids || [], configured: config.senderId }) : fail(`${r?.code}: ${r?.description}`);
      },
    },

    check_coverage: {
      title: 'Check coverage',
      description: 'Lists the country codes the kwtSMS account can send to, and the ones the account owner allows for this server.',
      // Bounded private account read: openWorldHint false, destructiveHint false.
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      input: {},
      async handler() {
        const r = await client.coverage();
        if (r?.result !== 'OK') return fail(`${r?.code}: ${r?.description}`);
        const { result, ...rest } = r;
        return text({ ...rest, allowed_by_owner: config.allowedPrefixes.length ? config.allowedPrefixes : 'all covered countries' });
      },
    },

    validate_numbers: {
      title: 'Validate a number',
      description: 'Checks one phone number with the kwtSMS API and returns it as valid, invalid or not covered. Sends nothing.',
      // Bounded private account read: openWorldHint false, destructiveHint false.
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      input: { mobile: { type: 'string', required: true, description: 'One phone number in international format' } },
      async handler({ mobile }) {
        const raw = typeof mobile === 'number' ? String(mobile) : mobile;
        if (typeof raw !== 'string' || !raw.trim()) return fail('Give one phone number.');
        const r = await client.validate([raw]);
        const m = (list) => (Array.isArray(list) ? list.map((n) => mask(String(n))) : list);
        // An API failure is an error result (actionable errors).
        if (r?.error || r?.result === 'ERROR') return fail(`Could not validate: ${[r?.code, r?.description || r?.error].filter(Boolean).join(': ')}`);
        return text({ ok: m(r.ok), er: m(r.er), nr: m(r.nr), rejected: r.rejected });
      },
    },

    get_message_status: {
      title: 'Get message status',
      description: 'Returns the status of a sent message by its msg_id. Kuwait numbers have a send status, not a delivery report.',
      // Bounded private account read: openWorldHint false, destructiveHint false.
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      input: { msg_id: { type: 'string', required: true, description: 'msg_id returned by send_sms or send_test_sms' } },
      async handler({ msg_id: id }) {
        if (!/^[A-Za-z0-9_-]{6,64}$/.test(String(id || ''))) return fail('msg_id looks wrong.');
        const r = await client.status(String(id));
        if (r?.result === 'OK') return text(r);
        // ERR030 on a test send is expected (test messages stay in the queue); say so.
        const hint = r?.code === 'ERR030'
          ? ' If this message was sent in test mode, this is expected: test messages stay in the queue and are never delivered. Delete it from the queue in your kwtSMS account to get the credits back.'
          : '';
        const desc = String(r?.description ?? '');
        return fail(`${r?.code}: ${desc}${hint && !/[.!?]$/.test(desc) ? '.' : ''}${hint}`);
      },
    },
  };
}
