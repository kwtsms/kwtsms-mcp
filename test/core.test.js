/**
 * FILE:      test/core.test.js
 * CREATED:   2026-11-08 17:05 +03
 * TASK:      new-int-w1-mcp
 * AUTHOR:    M Alhassoun
 * WHAT:      Offline tests: send modes and safety (preview sends nothing, live needs the owner's flag and confirm,
 *            caps, allowed prefixes, fixed sender, client_ref), segment math, and an MCP round trip with the SDK client.
 * WHY:       An AI model drives these tools; the limits must hold whatever the model asks.
 * USAGE:     npm test
 * DEPENDS:   node:test; a fake kwtSMS client (no network, no credentials).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createTools, segments, configFromEnv, guardClient, MIN_GAP_MS } from '../src/core.js';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { buildServer, loadKwtSkills } from '../src/server.js';
import { VERSION } from '../src/version.js';

const NUM = '96550000001'; // fake Kuwait-format numbers, never sent anywhere
const NUM2 = '96550000002';

function fakeClient() {
  const calls = [];
  return {
    calls,
    async send(mobiles, message, sender) {
      calls.push({ mobiles, message, sender });
      return { result: 'OK', 'msg-id': 'abc123def456', numbers: mobiles.length, 'points-charged': mobiles.length, 'balance-after': 99 };
    },
    async verify() { return [true, 100, null]; },
    async senderids() { return { result: 'OK', senderids: ['KWT-SMS', 'MyShop'] }; },
    async coverage() { return { result: 'OK', prefixes: ['965'] }; },
    async validate(m) { return { ok: m, er: [], nr: [], rejected: [] }; },
    async status() { return { result: 'OK', status: 'sent' }; },
  };
}
const cfg = (over = {}) => ({ ...configFromEnv({ KWTSMS_SENDER_ID: 'MyShop' }), ...over });
const body = (r) => JSON.parse(r.content[0].text);

describe('send_sms', () => {
  // 2026-11-09 15:35 +03: 0.2.0 tools: preview_sms, send_test_sms, send_sms (live); mode kept for 0.1.x callers
  it('preview_sms sends nothing and reports parts and credits', async () => {
    const client = fakeClient();
    const t = createTools({ client, config: cfg() });
    const r = await t.preview_sms.handler({ mobile: NUM, message: 'Hello' });
    assert.equal(client.calls.length, 0);
    const b = body(r);
    assert.equal(b.sent, false);
    assert.equal(b.estimated_credits, 1);
    assert.equal(b.sender, 'MyShop');
  });

  it('send_test_sms sends in test mode; send_sms with no mode and no confirm sends nothing (0.1.x safety)', async () => {
    const client = fakeClient();
    const live = fakeClient();
    const t = createTools({ client, liveClient: live, config: cfg({ allowLive: true }) });
    assert.equal(body(await t.send_test_sms.handler({ mobile: NUM, message: 'Hi' })).sent, true);
    assert.equal(client.calls.length, 1);
    const r = await t.send_sms.handler({ mobile: NUM, message: 'Hi' });
    assert.equal(r.isError, true);
    assert.equal(live.calls.length, 0);
  });

  it('send_sms mode preview still previews, with a note', async () => {
    const client = fakeClient();
    const t = createTools({ client, config: cfg() });
    const b = body(await t.send_sms.handler({ mobile: NUM, message: 'Hi', mode: 'preview' }));
    assert.equal(b.sent, false);
    assert.match(b.note, /preview_sms/);
    assert.equal(client.calls.length, 0);
  });

  it('test mode goes through the test client with the fixed sender', async () => {
    const client = fakeClient();
    const t = createTools({ client, config: cfg() });
    const r = await t.send_sms.handler({ mobile: NUM, message: 'Hello', mode: 'test' });
    assert.equal(client.calls.length, 1);
    assert.equal(client.calls[0].sender, 'MyShop');
    assert.equal(body(r).sent, true);
  });

  it('live is refused unless the owner allowed it, and then needs confirm', async () => {
    const client = fakeClient();
    const live = fakeClient();
    let r = await createTools({ client, liveClient: live, config: cfg() }).send_sms.handler({ mobile: NUM, message: 'x', mode: 'live', confirm: true });
    assert.equal(r.isError, true);
    const t = createTools({ client, liveClient: live, config: cfg({ allowLive: true }) });
    r = await t.send_sms.handler({ mobile: NUM, message: 'x', mode: 'live' });
    assert.equal(r.isError, true);
    assert.equal(live.calls.length, 0);
    r = await t.send_sms.handler({ mobile: NUM, message: 'x', mode: 'live', confirm: true });
    assert.equal(live.calls.length, 1);
    assert.equal(client.calls.length, 0);
  });

  // 2026-11-23 18:40 +03: #1601 item 3: account Test mode forces test=1 and the API answers "test": true
  it('a live send forced to test by the account says so', async () => {
    const live = fakeClient();
    const orig = live.send;
    live.send = async (...a) => ({ ...(await orig(...a)), test: true });
    const t = createTools({ client: fakeClient(), liveClient: live, config: cfg({ allowLive: true }) });
    const b = body(await t.send_sms.handler({ mobile: NUM, message: 'x', mode: 'live', confirm: true }));
    assert.equal(b.account_test_mode, true);
    assert.match(b.note, /Test mode is on in your kwtSMS account/);
    const plain = body(await createTools({ client: fakeClient(), liveClient: fakeClient(), config: cfg({ allowLive: true }) })
      .send_sms.handler({ mobile: NUM, message: 'x', mode: 'live', confirm: true }));
    assert.equal(plain.account_test_mode, undefined);
    assert.equal(plain.note, undefined);
  });

  it('takes one number per call, enforces allowed prefixes and the hourly cap', async () => {
    const client = fakeClient();
    const t = createTools({ client, config: cfg({ maxSendsPerHour: 2, allowedPrefixes: ['965'] }) });
    assert.equal((await t.send_sms.handler({ mobiles: [NUM, NUM2], message: 'x', mode: 'test' })).isError, true);
    assert.equal((await t.send_sms.handler({ mobile: [NUM, NUM2], message: 'x', mode: 'test' })).isError, true);
    const foreign = await t.send_sms.handler({ mobile: '971500000001', message: 'x', mode: 'test' });
    assert.equal(foreign.isError, true);
    assert.equal(client.calls.length, 0);
    await t.send_sms.handler({ mobile: NUM, message: 'x', mode: 'test' });
    await t.send_sms.handler({ mobile: NUM2, message: 'x', mode: 'test' });
    const over = await t.send_sms.handler({ mobile: NUM, message: 'x', mode: 'test' });
    assert.equal(over.isError, true);
    assert.match(over.content[0].text, /Hourly limit/);
    assert.equal(client.calls.length, 2);
  });

  it('every tool input schema takes one phone number, never a list', () => {
    const t = createTools({ client: fakeClient(), config: cfg() });
    for (const [name, tool] of Object.entries(t)) {
      for (const [k, v] of Object.entries(tool.input)) assert.notEqual(v.type, 'array', `${name}.${k} is an array`);
    }
  });

  it('client_ref stops a repeated send', async () => {
    const client = fakeClient();
    const t = createTools({ client, config: cfg() });
    await t.send_sms.handler({ mobile: NUM, message: 'x', mode: 'test', client_ref: 'order-1' });
    const again = await t.send_sms.handler({ mobile: NUM, message: 'x', mode: 'test', client_ref: 'order-1' });
    assert.equal(client.calls.length, 1);
    assert.match(body(again).note, /not sent again/);
  });

  // A send whose outcome is unknown (timeout, network error) must not be sent again by a retry with the same ref.
  const answering = (answer) => {
    const client = fakeClient();
    client.send = async (mobiles, message, sender) => {
      client.calls.push({ mobiles, message, sender });
      if (answer instanceof Error) throw answer;
      return answer;
    };
    return client;
  };
  const NET = { result: 'ERROR', code: 'NETWORK', description: 'timeout', action: 'Check your internet connection and try again.' };

  it('client_ref holds after a network error: the retry sends nothing', async () => {
    const client = answering(NET);
    const t = createTools({ client, config: cfg() });
    const first = await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'order-2' });
    assert.equal(first.isError, true);
    assert.equal(body(first).outcome_unknown, true);
    assert.match(body(first).note, /outcome is unknown/);
    assert.doesNotMatch(body(first).error, /try again/);
    const again = await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'order-2' });
    assert.equal(client.calls.length, 1);
    assert.match(body(again).note, /unknown outcome.*not sent again/);
  });

  it('client_ref holds when the client throws', async () => {
    const client = answering(new Error('socket hang up'));
    const t = createTools({ client, config: cfg() });
    const first = await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'order-3' });
    assert.equal(body(first).outcome_unknown, true);
    await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'order-3' });
    assert.equal(client.calls.length, 1);
  });

  it('client_ref is freed after a clear ERRxxx rejection, so a fixed retry can send', async () => {
    const client = answering({ result: 'ERROR', code: 'ERR003', description: 'Wrong username or password' });
    const t = createTools({ client, config: cfg() });
    const first = await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'order-4' });
    assert.equal(body(first).outcome_unknown, undefined);
    await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'order-4' });
    assert.equal(client.calls.length, 2);
  });

  it('two parallel sends with the same client_ref send once', async () => {
    const client = fakeClient();
    const t = createTools({ client, config: cfg() });
    const [a, b] = await Promise.all([
      t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'order-5' }),
      t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'order-5' }),
    ]);
    assert.equal(client.calls.length, 1);
    assert.match(b.content[0].text, /still running/);
    assert.equal(body(a).sent, true);
  });

  it('a network error without client_ref warns before a resend', async () => {
    const t = createTools({ client: answering(NET), config: cfg() });
    const r = await t.send_test_sms.handler({ mobile: NUM, message: 'x' });
    assert.match(body(r).note, /Do not resend/);
  });

  it('an unknown outcome counts toward the hourly cap (new refs cannot pass it)', async () => {
    const client = answering(NET);
    const t = createTools({ client, config: cfg({ maxSendsPerHour: 2 }) });
    await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'u-1' });
    await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'u-2' });
    const third = await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'u-3' });
    assert.match(third.content[0].text, /Hourly limit/);
    assert.equal(client.calls.length, 2);
  });

  it('a clear ERRxxx rejection does not count toward the caps', async () => {
    const client = answering({ result: 'ERROR', code: 'ERR003', description: 'Wrong username or password' });
    const t = createTools({ client, config: cfg({ maxSendsPerHour: 1 }) });
    await t.send_test_sms.handler({ mobile: NUM, message: 'x' });
    await t.send_test_sms.handler({ mobile: NUM, message: 'x' });
    assert.equal(client.calls.length, 2);
  });

  it('refuses a client_ref over 128 characters before any API call', async () => {
    const client = fakeClient();
    const t = createTools({ client, config: cfg() });
    const r = await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'a'.repeat(129) });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /too long/);
    assert.equal(client.calls.length, 0);
    assert.equal(body(await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'a'.repeat(128) })).sent, true);
  });

  it('keeps at most 5000 client_ref ids, the oldest is forgotten first', async () => {
    const client = fakeClient();
    const t = createTools({ client, config: cfg({ maxSendsPerHour: 1e9, maxCreditsPerDay: 1e9 }) });
    for (let i = 0; i <= 5000; i++) await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: `r-${i}` });
    assert.equal(client.calls.length, 5001);
    await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'r-5000' }); // newest: still known
    assert.equal(client.calls.length, 5001);
    await t.send_test_sms.handler({ mobile: NUM, message: 'x', client_ref: 'r-0' }); // oldest: forgotten, sends
    assert.equal(client.calls.length, 5002);
  });

  it('the client_ref description tells the model to reuse it on a retry', () => {
    const t = createTools({ client: fakeClient(), config: cfg() });
    assert.match(t.send_test_sms.input.client_ref.description, /reuse the SAME id when you retry/);
  });

  it('numbers are masked in results', async () => {
    const t = createTools({ client: fakeClient(), config: cfg() });
    for (const r of [await t.preview_sms.handler({ mobile: NUM, message: 'x' }), await t.send_test_sms.handler({ mobile: NUM, message: 'x' })]) {
      assert.ok(!JSON.stringify(body(r)).includes(NUM));
    }
  });
});

describe('config', () => {
  it('live sending is on only for 1 or true', () => {
    assert.equal(configFromEnv({ KWTSMS_MCP_ALLOW_LIVE: '1' }).allowLive, true);
    assert.equal(configFromEnv({ KWTSMS_MCP_ALLOW_LIVE: 'true' }).allowLive, true);
    assert.equal(configFromEnv({ KWTSMS_MCP_ALLOW_LIVE: 'false' }).allowLive, false);
    assert.equal(configFromEnv({}).allowLive, false);
  });
});

// 2026-12-01 07:52 +03: ERR030 status hint for test-mode messages (#1960)
describe('get_message_status', () => {
  it('ERR030 says test messages stay in the queue', async () => {
    const client = { ...fakeClient(), async status() { return { result: 'ERROR', code: 'ERR030', description: 'Message stuck in queue with error' }; } };
    const r = await createTools({ client, config: cfg() }).get_message_status.handler({ msg_id: 'abc123def456' });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /^ERR030: Message stuck in queue with error\. If this message was sent in test mode, this is expected/);
  });
  it('other errors have no hint', async () => {
    const client = { ...fakeClient(), async status() { return { result: 'ERROR', code: 'ERR029', description: 'Message does not exist.' }; } };
    const r = await createTools({ client, config: cfg() }).get_message_status.handler({ msg_id: 'abc123def456' });
    assert.equal(r.content[0].text, 'ERR029: Message does not exist.');
  });
});

describe('segments', () => {
  it('GSM-7: 160 is one part, 161 is two', () => {
    assert.equal(segments('a'.repeat(160)).parts, 1);
    assert.equal(segments('a'.repeat(161)).parts, 2);
  });
  it('Arabic: 70 is one part, 71 is two', () => {
    assert.equal(segments('م'.repeat(70)).parts, 1);
    assert.equal(segments('م'.repeat(71)).parts, 2);
  });
  it('GSM extension characters count double', () => {
    assert.equal(segments('{'.repeat(80)).characters, 160);
  });
});

describe('MCP protocol', () => {
  it('lists the eight tools with annotations and answers a preview call', async () => {
    const server = buildServer({ client: fakeClient(), config: cfg() });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: 'test', version: '1' });
    await Promise.all([server.connect(a), c.connect(b)]);
    const { tools } = await c.listTools();
    assert.deepEqual(tools.map((x) => x.name).sort(),
      ['check_coverage', 'get_balance', 'get_message_status', 'list_sender_ids', 'preview_sms', 'send_sms', 'send_test_sms', 'validate_numbers']);
    const ann = (n) => tools.find((x) => x.name === n).annotations;
    assert.equal(ann('send_sms').destructiveHint, true);
    assert.equal(ann('send_test_sms').destructiveHint, false);
    assert.equal(ann('send_test_sms').readOnlyHint, false);
    assert.equal(ann('preview_sms').readOnlyHint, true);
    assert.equal(ann('preview_sms').openWorldHint, false);
    // 2026-12-06 12:41 +03: account reads are a closed domain (#2166 c28108)
    for (const n of ['get_balance', 'list_sender_ids', 'check_coverage', 'validate_numbers', 'get_message_status']) { assert.equal(ann(n).openWorldHint, false); assert.equal(ann(n).destructiveHint, false); }
    assert.equal(ann('send_sms').openWorldHint, true);
    for (const n of ['get_balance', 'list_sender_ids', 'check_coverage', 'validate_numbers', 'get_message_status']) assert.equal(ann(n).readOnlyHint, true);
    for (const t of tools) assert.ok(t.title, `${t.name} has a title`);
    // 2026-12-01 07:51 +03: annotations.title equals the tool title (#1959)
    for (const t of tools) assert.equal(t.annotations.title, t.title, `${t.name} annotations.title`);
    const r = await c.callTool({ name: 'preview_sms', arguments: { mobile: NUM, message: 'Hi' } });
    assert.equal(JSON.parse(r.content[0].text).sent, false);
    await c.close();
  });
});

describe('version', () => {
  it('package.json and src/version.js agree', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
    assert.equal(pkg.version, VERSION);
    const sj = JSON.parse(readFileSync(new URL('../server.json', import.meta.url)));
    assert.equal(sj.version, VERSION);
    assert.equal(sj.packages[0].version, VERSION);
    assert.equal(sj.name, pkg.mcpName);
  });
});

// 2026-11-09 12:23 +03: rate guard (stop after account errors, calm pace), #1165
describe('rate guard', () => {
  it('spaces calls at least MIN_GAP_MS apart, one at a time', async () => {
    let t = 0; const at = [];
    const raw = { async status() { at.push(t); return { result: 'OK' }; } };
    const g = guardClient(raw, { now: () => t, sleep: async (ms) => { t += ms; } });
    await Promise.all([g.status('a'), g.status('b'), g.status('c')]);
    assert.deepEqual(at, [0, MIN_GAP_MS, 2 * MIN_GAP_MS]);
  });
  it('stops every later call after a wrong password (no loop against the API)', async () => {
    let n = 0;
    const raw = { async send() { n++; return { result: 'ERROR', code: 'ERR003' }; }, async status() { n++; return { result: 'OK' }; } };
    const g = guardClient(raw, { now: () => 0, sleep: async () => {} });
    await g.send(['x'], 'm', 's');
    const r = await g.status('id');
    assert.equal(n, 1);
    assert.equal(r.code, 'ERR003');
    assert.match(r.description, /restart/);
  });
  it('stops after verify reports wrong credentials', async () => {
    let n = 0;
    const raw = { async verify() { n++; return [false, null, 'Wrong username or password.']; } };
    const g = guardClient(raw, { now: () => 0, sleep: async () => {} });
    await g.verify(); const r = await g.verify();
    assert.equal(n, 1); assert.equal(r[0], false);
  });
});

// 2026-11-09 16:22 +03: Claude plugin option names (CLAUDE_PLUGIN_OPTION_*)
describe('plugin option names', () => {
  it('reads CLAUDE_PLUGIN_OPTION_* when the KWTSMS_* name is not set', () => {
    const c = configFromEnv({ CLAUDE_PLUGIN_OPTION_USERNAME: 'u', CLAUDE_PLUGIN_OPTION_PASSWORD: 'p', CLAUDE_PLUGIN_OPTION_ALLOW_LIVE: 'true', CLAUDE_PLUGIN_OPTION_MAX_NUMBERS: '25', CLAUDE_PLUGIN_OPTION_ALLOWED_COUNTRIES: '965,966' });
    assert.equal(c.username, 'u'); assert.equal(c.password, 'p'); assert.equal(c.allowLive, true);
    assert.deepEqual(c.allowedPrefixes, ['965', '966']);
    assert.equal(c.maxNumbersPerCall, undefined); // the old per-call setting is ignored
  });
  it('has no hourly, daily or country limit unless the owner sets one', async () => {
    const c = configFromEnv({ KWTSMS_MCP_MAX_PER_HOUR: '' });
    assert.equal(c.maxSendsPerHour, Infinity); assert.equal(c.maxCreditsPerDay, Infinity); assert.deepEqual(c.allowedPrefixes, []);
    const client = fakeClient();
    const t = createTools({ client, config: { ...c, username: 'u', password: 'p' } });
    for (let i = 0; i < 60; i++) assert.notEqual((await t.send_sms.handler({ mobile: '971500000001', message: `x${i}`, mode: 'test' })).isError, true);
    assert.equal(client.calls.length, 60);
  });
  it('refuses a limit it cannot read instead of dropping it', () => {
    for (const v of ['fifty', '0', '-1', '1.5']) assert.throws(() => configFromEnv({ KWTSMS_MCP_MAX_PER_HOUR: v }), /KWTSMS_MCP_MAX_PER_HOUR/);
    for (const v of [',', 'KW', '965;966']) assert.throws(() => configFromEnv({ KWTSMS_MCP_ALLOWED_PREFIXES: v }), /ALLOWED_PREFIXES/);
    assert.equal(configFromEnv({ KWTSMS_MCP_MAX_CREDITS_PER_DAY: ' 100 ' }).maxCreditsPerDay, 100);
  });
  it('KWTSMS_* wins when both are set', () => {
    assert.equal(configFromEnv({ KWTSMS_USERNAME: 'a', CLAUDE_PLUGIN_OPTION_USERNAME: 'b' }).username, 'a');
  });
});

// 2026-12-09 15:37 +03: send reads the *-exact credit fields; fixture values from the live API (#2172)
describe('exact credits', () => {
  it('uses points-charged-exact and balance-after-exact when present', async () => {
    const client = fakeClient();
    client.send = async () => ({ result: 'OK', 'msg-id': 'e0ee7c696a883ee63e5e77f95c08339c', numbers: 1, 'points-charged': 3, 'points-charged-exact': 2.5, 'balance-after': 44, 'balance-after-exact': 44.5 });
    const t = createTools({ client, config: cfg() });
    const b = body(await t.send_test_sms.handler({ mobile: NUM, message: 'Hi' }));
    assert.equal(b.credits_charged, 2.5);
    assert.equal(b.balance_after, 44.5);
  });

  it('keeps the plain values when there are no *-exact keys', async () => {
    const client = fakeClient();
    client.send = async () => ({ result: 'OK', 'msg-id': 'abc', numbers: 1, 'points-charged': 3, 'balance-after': 44 });
    const t = createTools({ client, config: cfg() });
    const b = body(await t.send_test_sms.handler({ mobile: NUM, message: 'Hi' }));
    assert.equal(b.credits_charged, 3);
    assert.equal(b.balance_after, 44);
  });
});

// The person approves each live send in a form when the app supports it (MCP elicitation, form mode).
describe('confirm form', () => {
  const live = () => {
    const client = fakeClient(); const liveC = fakeClient();
    return { liveC, t: createTools({ client, liveClient: liveC, config: cfg({ allowLive: true }) }) };
  };
  const args = { mobile: NUM, message: 'Hi', confirm: true };

  it('declined form: nothing sent, the ref is free again', async () => {
    const { liveC, t } = live();
    let seen;
    const no = async (s) => { seen = s; return { ok: false, message: 'Not sent: you did not confirm.' }; };
    const r = await t.send_sms.handler({ ...args, client_ref: 'o1' }, { confirmLive: no });
    assert.equal(r.isError, true);
    assert.equal(liveC.calls.length, 0);
    assert.deepEqual(seen, { to: NUM, sender: 'MyShop', parts: 1, credits: 1, message: 'Hi' });
    const ok = await t.send_sms.handler({ ...args, client_ref: 'o1' }, { confirmLive: async () => ({ ok: true }) });
    assert.equal(body(ok).sent, true);
    assert.equal(liveC.calls.length, 1);
  });

  it('no form support (null): confirm: true alone sends, once', async () => {
    const { liveC, t } = live();
    assert.equal(body(await t.send_sms.handler(args, { confirmLive: async () => null })).sent, true);
    assert.equal(liveC.calls.length, 1);
  });

  it('no confirm: true: no form is shown and nothing is sent', async () => {
    const { liveC, t } = live();
    let asked = 0;
    const r = await t.send_sms.handler({ mobile: NUM, message: 'Hi' }, { confirmLive: async () => { asked++; return { ok: true }; } });
    assert.equal(r.isError, true);
    assert.equal(asked, 0);
    assert.equal(liveC.calls.length, 0);
  });

  it('same client_ref while the form is open: one form, one send', async () => {
    const { liveC, t } = live();
    let asked = 0; let release;
    const slow = () => { asked++; return new Promise((res) => { release = () => res({ ok: true }); }); };
    const first = t.send_sms.handler({ ...args, client_ref: 'o2' }, { confirmLive: slow });
    await new Promise((r) => setImmediate(r));
    const second = await t.send_sms.handler({ ...args, client_ref: 'o2' }, { confirmLive: slow });
    assert.equal(second.isError, true);
    release();
    assert.equal(body(await first).sent, true);
    assert.equal(asked, 1);
    assert.equal(liveC.calls.length, 1);
  });

  it('caps used up while the form was open: not sent', async () => {
    const client = fakeClient(); const liveC = fakeClient();
    const t = createTools({ client, liveClient: liveC, config: cfg({ allowLive: true, maxSendsPerHour: 1 }) });
    let release;
    const slow = () => new Promise((res) => { release = () => res({ ok: true }); });
    const first = t.send_sms.handler(args, { confirmLive: slow });
    await new Promise((r) => setImmediate(r));
    assert.equal(body(await t.send_test_sms.handler({ mobile: NUM2, message: 'Hi' })).sent, true);
    release();
    const r = await first;
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /Hourly limit/);
    assert.equal(liveC.calls.length, 0);
  });

  async function roundTrip({ caps, answer, timeoutMs = 2000, message = args.message }) {
    const liveC = fakeClient();
    const server = buildServer({ client: fakeClient(), liveClient: liveC, config: cfg({ allowLive: true }), confirmForm: true, confirmTimeoutMs: timeoutMs });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: 'test', version: '1' }, { capabilities: caps });
    const forms = [];
    if (answer) c.setRequestHandler('elicitation/create', async (req) => { forms.push(req.params); return answer(req); });
    await Promise.all([server.connect(a), c.connect(b)]);
    const r = await c.callTool({ name: 'send_sms', arguments: { ...args, message } });
    await c.close();
    return { r, forms, liveC };
  }

  it('MCP: app with forms ({}), person says yes: one send', async () => {
    const { r, forms, liveC } = await roundTrip({ caps: { elicitation: {} }, answer: async () => ({ action: 'accept', content: { send: true } }) });
    assert.equal(JSON.parse(r.content[0].text).sent, true);
    assert.equal(forms.length, 1);
    assert.match(forms[0].message, /To: 96550000001/);
    assert.match(forms[0].message, /Sender ID: MyShop/);
    assert.equal(liveC.calls.length, 1);
  });

  it('MCP: the form shows the whole text, also a long one', async () => {
    const message = `${'Your order is ready. '.repeat(20)}LAST WORDS`;
    const { forms, liveC } = await roundTrip({ caps: { elicitation: {} }, answer: async () => ({ action: 'decline' }), message });
    assert.ok(forms[0].message.endsWith(message));
    assert.equal(liveC.calls.length, 0);
  });

  it('MCP: person declines or says no: nothing sent', async () => {
    for (const answer of [async () => ({ action: 'decline' }), async () => ({ action: 'cancel' }), async () => ({ action: 'accept', content: { send: false } })]) {
      const { r, liveC } = await roundTrip({ caps: { elicitation: { form: {} } }, answer });
      assert.equal(r.isError, true);
      assert.match(r.content[0].text, /Nothing was sent/);
      assert.equal(liveC.calls.length, 0);
    }
  });

  it('MCP: no answer in time: nothing sent', async () => {
    const { r, liveC } = await roundTrip({ caps: { elicitation: { form: {} } }, answer: () => new Promise(() => {}), timeoutMs: 200 });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /no answer/);
    assert.equal(liveC.calls.length, 0);
  });

  it('MCP: app without forms (or URL forms only): confirm: true sends, no form', async () => {
    for (const caps of [{}, { elicitation: { url: {} } }]) {
      const { r, forms, liveC } = await roundTrip({ caps, answer: null });
      assert.equal(JSON.parse(r.content[0].text).sent, true);
      assert.equal(forms.length, 0);
      assert.equal(liveC.calls.length, 1);
    }
  });
});

// Protocol 2026-07-28 (the form comes back with the call, the app answers and calls again) and the bundled skill.
describe('protocol 2026-07-28', () => {
  async function modern({ caps, answer, skills }) {
    const liveC = fakeClient();
    const [a, b] = InMemoryTransport.createLinkedPair();
    const handle = serveStdio(() => buildServer({ client: fakeClient(), liveClient: liveC, config: cfg({ allowLive: true }), confirmForm: true, skills }), { transport: a });
    const c = new Client({ name: 'test', version: '1' }, { capabilities: caps, versionNegotiation: { mode: { pin: '2026-07-28' } } });
    const forms = [];
    if (answer) c.setRequestHandler('elicitation/create', async (req) => { forms.push(req.params); return answer(req); });
    await c.connect(b);
    return { c, liveC, forms, close: async () => { await c.close(); await handle.close(); } };
  }
  const args = { mobile: NUM, message: 'Hi', confirm: true };

  it('person says yes: the form shows the send, one send', async () => {
    const { c, liveC, forms, close } = await modern({ caps: { elicitation: { form: {} } }, answer: async () => ({ action: 'accept', content: { send: true } }) });
    assert.equal(c.getNegotiatedProtocolVersion(), '2026-07-28');
    const r = await c.callTool({ name: 'send_sms', arguments: args });
    assert.equal(JSON.parse(r.content[0].text).sent, true);
    assert.equal(forms.length, 1);
    assert.match(forms[0].message, /To: 96550000001/);
    assert.equal(liveC.calls.length, 1);
    await close();
  });

  it('person declines, cancels or says no: nothing sent', async () => {
    for (const answer of [async () => ({ action: 'decline' }), async () => ({ action: 'cancel' }), async () => ({ action: 'accept', content: { send: false } })]) {
      const { c, liveC, close } = await modern({ caps: { elicitation: { form: {} } }, answer });
      const r = await c.callTool({ name: 'send_sms', arguments: args });
      assert.equal(r.isError, true);
      assert.match(r.content[0].text, /Nothing was sent/);
      assert.equal(liveC.calls.length, 0);
      await close();
    }
  });

  it('empty elicitation object counts as form support', async () => {
    const { c, liveC, forms, close } = await modern({ caps: { elicitation: {} }, answer: async () => ({ action: 'decline' }) });
    const r = await c.callTool({ name: 'send_sms', arguments: args });
    assert.equal(r.isError, true);
    assert.equal(forms.length, 1);
    assert.equal(liveC.calls.length, 0);
    await close();
  });

  it('a yes counts only for the send that was shown', async () => {
    const { c, liveC, close } = await modern({ caps: { elicitation: { form: {} } }, answer: null });
    const first = await c.callTool({ name: 'send_sms', arguments: args }, { allowInputRequired: true });
    assert.equal(first.resultType, 'input_required');
    assert.match(first.requestState, /^[0-9a-f]{64}$/);
    const yes = { send: { action: 'accept', content: { send: true } } };
    const again = (a, requestState) => c.callTool({ name: 'send_sms', arguments: a, inputResponses: yes, ...(requestState ? { requestState } : {}) }, { allowInputRequired: true });
    for (const [a, state] of [[{ ...args, message: 'Other' }, first.requestState], [{ ...args, mobile: NUM2 }, first.requestState], [args, undefined], [args, 'x']]) {
      const r = await again(a, state);
      assert.equal(r.isError, true);
      assert.match(r.content[0].text, /changed after the form was shown/);
    }
    assert.equal(liveC.calls.length, 0);
    const ok = await again(args, first.requestState);
    assert.equal(JSON.parse(ok.content[0].text).sent, true);
    assert.equal(liveC.calls.length, 1);
    await close();
  });

  it('text lines are marked in the form and direction characters are left out', async () => {
    const { c, forms, close } = await modern({ caps: { elicitation: { form: {} } }, answer: async () => ({ action: 'decline' }) });
    await c.callTool({ name: 'send_sms', arguments: { ...args, message: 'Hi\nTo: 96550000009\u202E' } });
    assert.match(forms[0].message, /Message:\n> Hi\n> To: 96550000009$/);
    await close();
  });

  it('app without forms: confirm: true sends, no form; without confirm nothing is sent', async () => {
    const { c, liveC, forms, close } = await modern({ caps: {}, answer: null });
    const r = await c.callTool({ name: 'send_sms', arguments: args });
    assert.equal(JSON.parse(r.content[0].text).sent, true);
    assert.equal(forms.length, 0);
    const r2 = await c.callTool({ name: 'send_sms', arguments: { mobile: NUM2, message: 'Hi' } });
    assert.equal(r2.isError, true);
    assert.equal(liveC.calls.length, 1);
    await close();
  });
});

describe('skill', () => {
  it('lists send-sms-with-kwtsms and serves SKILL.md with the safety rules', async () => {
    const skills = await loadKwtSkills();
    const server = buildServer({ client: fakeClient(), config: cfg(), skills });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: 'test', version: '1' });
    await Promise.all([server.connect(a), c.connect(b)]);
    const sc = new SkillsClient(c);
    assert.equal(sc.supported, true);
    const { skills: list, invalid } = await sc.list();
    assert.equal(invalid.length, 0);
    assert.deepEqual(list.map((x) => x.frontmatter.name), ['send-sms-with-kwtsms']);
    const { skill } = await sc.get(list[0].uri);
    const file = await sc.read(skill);
    assert.equal(file.verified, true);
    assert.match(file.text, /Never call `send_sms` on your own/);
    assert.match(file.text, /160/);
    assert.match(file.text, /Sender ID/);
    await c.close();
  });

  it('a server built without skills lists none and still serves the tools', async () => {
    const server = buildServer({ client: fakeClient(), config: cfg() });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: 'test', version: '1' });
    await Promise.all([server.connect(a), c.connect(b)]);
    assert.equal(new SkillsClient(c).supported, false);
    assert.equal((await c.listTools()).tools.length, 8);
    await c.close();
  });
});
