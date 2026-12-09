// FILE:    scripts/live-test.mjs
// CREATED: 2026-12-09 14:08 +03
// TASK:    #2172 (release check, manager c31035)
// WHAT:    Release live check: get_balance + send_test_sms through the server's own tools (test client only).
// USAGE:   run by .github/workflows/live-test.yml only (needs KWTSMS_USERNAME, KWTSMS_PASSWORD, KWTSMS_TEST_NUMBER).
import { KwtSMS } from 'kwtsms';
import { configFromEnv, createTools } from '../src/core.js';

const config = configFromEnv(process.env);
const client = new KwtSMS(config.username, config.password, { senderId: config.senderId, logFile: '', testMode: true });
const tools = createTools({ client, liveClient: null, config });
const bal = await tools.get_balance.handler();
console.log('get_balance:', JSON.stringify(bal.content ?? bal));
const res = await tools.send_test_sms.handler({
  mobiles: [process.env.KWTSMS_TEST_NUMBER],
  message: 'kwtSMS MCP release live test',
});
console.log('send_test_sms:', JSON.stringify(res.content ?? res));
if (res.isError) process.exit(1);
