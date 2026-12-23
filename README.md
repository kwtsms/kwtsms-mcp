<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/kwtsms/kwtsms-mcp/main/.github/assets/readme-header-dark.png">
  <img alt="kwtSMS: SMS gateway for Kuwait" src="https://raw.githubusercontent.com/kwtsms/kwtsms-mcp/main/.github/assets/readme-header-light.png">
</picture>

# kwtSMS MCP server

[![npm](https://img.shields.io/npm/v/kwtsms-mcp)](https://www.npmjs.com/package/kwtsms-mcp)
[![CI](https://github.com/kwtsms/kwtsms-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/kwtsms/kwtsms-mcp/actions/workflows/ci.yml)
[![Node](https://img.shields.io/badge/Node-18%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![MCP Registry](https://img.shields.io/badge/MCP%20Registry-io.github.kwtsms%2Fkwtsms--mcp-blue)](https://registry.modelcontextprotocol.io)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![kwtsms/kwtsms-mcp MCP server](https://glama.ai/mcp/servers/kwtsms/kwtsms-mcp/badges/score.svg)](https://glama.ai/mcp/servers/kwtsms/kwtsms-mcp)

Send SMS from your AI assistant, through kwtSMS, the Kuwaiti SMS gateway. Tell Claude, Cursor, VS Code or any MCP
client what to send and to whom, in English or Arabic: it writes the message, fixes the number, shows you the cost,
and sends when you say yes. Free and open source.

kwtSMS delivers to Zain, Ooredoo, STC and Virgin in Kuwait and to about 200 countries, with your own Sender ID,
free API testing and credits that do not expire.

## What you can do with it

- **Notify a customer.** "Text the customer on order 1042 that it is ready." "Send this client a payment reminder in
  Arabic." The assistant writes the text, fixes the number, shows how many SMS parts and credits it will use, and sends
  when you approve. One number per send.
- **Alert yourself.** "When the build finishes, text me." "If the tests fail, send me an SMS." An agent that runs on a
  schedule can text you the morning sales total or a server warning.
- **Write better messages.** Ask for a version that fits in one SMS, or an Arabic and an English version. Arabic fits
  70 characters in one SMS and English 160: the assistant counts it for you.
- **Run your account by asking.** "What is my balance?" "Which Sender IDs do I have?" "Can I send to Saudi numbers?"
  "Did my last message arrive?"
- **Build and test.** Developers try their SMS flows in test mode, straight from the editor, without delivering
  anything.

## Features

- **Plain language in, correct request out.** No code, no JSON, no API manual.
- **Number fixed for you.** Arabic and Persian digits, `+`, `00`, spaces and an extra `0` after the country code are
  corrected, and an invalid number is refused with the reason before anything is sent. Same rules as our
  official [JavaScript library](https://github.com/kwtsms/kwtsms-js).
- **Clean messages.** Emoji, hidden characters and HTML that make a message fail or cost more are removed first.
- **Cost before sending.** Every send starts as a preview: number, SMS parts and credits.
- **Safe by default.** Live sending is off until you, the account owner, switch it on (see [Safety](#safety)).

## Tools

| Tool | What it does |
|---|---|
| `preview_sms` | Checks the number, cleans the message, counts SMS parts and credits. Sends nothing |
| `send_test_sms` | Test send (test=1): not delivered to any phone |
| `send_sms` | Real SMS to one number per call, only when live sending is on |
| `get_balance` | Your credit balance |
| `list_sender_ids` | Sender IDs on your account |
| `check_coverage` | Countries your account can send to |
| `validate_numbers` | Checks a number without sending |
| `get_message_status` | Status of a sent message |

## Skill

The server ships one skill, `send-sms-with-kwtsms`: a short guide that teaches the assistant to preview, test and
send an SMS with these tools in the right order. It covers the phone number format (digits with country code, such
as 965XXXXXXXX), Arabic and Unicode message length (70 and 67 characters per part, against 160 and 153), your Sender
ID, and never sending a live SMS without your OK.

- **Apps that support MCP skills** load it automatically from the server (see the
  [MCP client matrix](https://modelcontextprotocol.io/extensions/client-matrix)). On team plans an owner may need to
  allow skills for the organization.
- **Other apps** ignore it and use the tools as before. Nothing else changes.

## Get started in 3 steps

1. **Open a free account** at https://www.kwtsms.com/cportal/signup/?utm_source=mcp&utm_medium=readme&utm_campaign=integrations (free test account, no papers).
2. **Copy your API username and API password** from the API Information page of your kwtSMS account. They are not
   your mobile number or your account login.
3. **Install** for your AI tool (below) and ask: "What is my kwtSMS balance?"

Your first sends run in test mode: they are not delivered, and nothing reaches a phone.

## Requirements

- A kwtSMS account (free test account, no papers): https://www.kwtsms.com/cportal/signup/?utm_source=mcp&utm_medium=readme&utm_campaign=integrations
- Node.js 20 or newer (not needed for the desktop extension, kwtsms-mcp.mcpb, which runs on the Node.js built
  into the desktop app)
- Any MCP client: Claude Desktop, Claude Code, Cursor, VS Code and others

## Installation

**Claude Desktop (easiest).** Download `kwtsms-mcp.mcpb` from the
[latest release](https://github.com/kwtsms/kwtsms-mcp/releases/latest) and open it with Claude Desktop (macOS or
Windows). An install window asks for your API username and password. Nothing else to install.

**Claude Code (easiest).** One command installs the kwtSMS plugin, which adds this server and a kwtSMS skill:

```bash
claude plugin install kwtsms --marketplace kwtsms/kwtsms-ai
```

Inside Claude Code: `/plugin install kwtsms --marketplace kwtsms/kwtsms-ai`, then `/plugin configure kwtsms@kwtsms` to
enter your API username and password. Needs Claude Code 2.1.292 or newer; older versions:
`claude plugin marketplace add kwtsms/kwtsms-ai`, then `claude plugin install kwtsms@kwtsms`.

Or add the server only:

```bash
claude mcp add kwtsms --env KWTSMS_USERNAME=your_api_username --env KWTSMS_PASSWORD=your_api_password \
  --env KWTSMS_SENDER_ID=YOUR-SENDER -- npx -y kwtsms-mcp
```

**Claude Desktop, by hand** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "kwtsms": {
      "command": "npx",
      "args": ["-y", "kwtsms-mcp"],
      "env": {
        "KWTSMS_USERNAME": "your_api_username",
        "KWTSMS_PASSWORD": "your_api_password",
        "KWTSMS_SENDER_ID": "YOUR-SENDER"
      }
    }
  }
}
```

**Cursor, VS Code and other MCP clients.** Add a server with the command `npx -y kwtsms-mcp` and the same environment
variables, in the MCP settings of your tool.

### Hosted server (nothing to install)

Remote MCP URL: `https://mcp.kwtsms.com/mcp` (Streamable HTTP, OAuth sign-in).

Add it as a remote or custom connector in any MCP client that supports remote servers with OAuth (claude.ai, Claude
Desktop, Claude Code `claude mcp add --transport http kwtsms https://mcp.kwtsms.com/mcp`, and others). A kwtSMS sign-in
page opens: enter your API username and password and pick your Sender ID. Live sending is off until you turn it on
there. Your AI tool gets a sign-in token, never your password.

### AI agent platforms

| Platform | How to use kwtSMS there |
|---|---|
| [Zapier MCP](https://zapier.com/mcp/kwtsms) | Uses the kwtSMS app on Zapier |
| [Pipedream](https://pipedream.com/apps/kwtsms) | Uses the kwtSMS app on Pipedream |
| MCP gateways | Add `https://mcp.kwtsms.com/mcp` as a remote server, if the gateway supports OAuth sign-in |

Zapier and Pipedream connect through their own kwtSMS apps, so the test mode, limits and preview of this server do not
apply there. Test with your own number first.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `KWTSMS_USERNAME`, `KWTSMS_PASSWORD` | required | kwtSMS API username and password |
| `KWTSMS_SENDER_ID` | `KWT-SMS` | Sender ID for every send (KWT-SMS is for testing only) |
| `KWTSMS_MCP_ALLOW_LIVE` | off | `1` or `true` allows live sending |
| `KWTSMS_MCP_MAX_PER_HOUR` | no limit | Most numbers per hour |
| `KWTSMS_MCP_MAX_CREDITS_PER_DAY` | no limit | Most credits per day |
| `KWTSMS_MCP_ALLOWED_PREFIXES` | all covered | Allowed country codes, comma separated, for example `965` for Kuwait only |
| `KWTSMS_LOG_FILE` | off | Log file of API calls (password masked) |

Run `npx -y kwtsms-mcp --help` for the same list.

## Safety

An AI model can be tricked by a web page or an email it reads. The server, not the model, enforces these rules:

- **Preview first.** `preview_sms` only checks the number and counts parts and credits; it makes no network call.
- **Test mode** (`send_test_sms`) sends with test=1: the message is never delivered, and its credits are held until you
  delete it from the Sending Queue in your kwtSMS account.
- **Live sending** (`send_sms`) works only when you set `KWTSMS_MCP_ALLOW_LIVE=1`. It is marked as an action that
  changes things, so your AI tool asks you before each real send.
- **You approve each live send** in apps that show forms (MCP elicitation): the server shows the number, Sender ID,
  parts and credits, and sends only after you tick "Yes, send now". No answer in 2 minutes means not sent. In apps
  without forms, the model's `confirm: true` and your AI tool's own approval prompt are the checks.
- **Limits**: one number per call, to the countries your account covers. You can also set your own hourly, daily and
  country limits in [Settings](#settings); do this when an agent runs without you watching.
- **Your Sender ID** is fixed in your settings; the model cannot choose another one.
- **No double sends**: a repeated `client_ref` returns the first result, also when the first send ended in a timeout or network error. The last 5,000 ids (up to 128 characters each) are kept in memory until the server restarts.
- **Protects your server's address**: repeated wrong-password calls from one address get that address blocked, so
  after a wrong password or another account error the server stops calling the API until you fix it and restart,
  instead of retrying in a loop. Calls are also sent one at a time, at a calm pace.
- Your password is never logged or shown, and phone numbers are masked in results.

Use a dedicated kwtSMS API user for AI tools, not your main login.

Why an MCP server and not a script: this is the safest way for an AI tool to send SMS (no shell needed, the AI never
sees your password, test mode and limits enforced). Add the [kwtSMS skill](https://github.com/kwtsms/kwtsms-ai) next to
it so the AI also knows the API rules. For terminal agents and cron jobs, [kwtsms-cli](https://github.com/kwtsms/kwtsms-cli)
is the alternative. Raw `curl` examples in the API docs are for developers writing code, not for agents.

## Example

> "Send 'Your order is ready' to 965XXXXXXXX"

The assistant previews first: one number, 1 part, 1 credit, Sender ID YOUR-SENDER. You approve, and it sends in test
or live mode, as you allowed.

## Arabic

أرسل رسائل SMS من مساعد الذكاء الاصطناعي. اكتب لـ Claude أو Cursor أو أي برنامج يدعم MCP ما تريد إرساله ولمن، بالعربي
أو الإنجليزي، فيكتب الرسالة ويصحح الأرقام ويعرض لك عدد النقاط قبل الإرسال عبر kwtSMS.

- التسويق لعملائك: "هذه قائمة عملائي، اكتب عرضاً قصيراً بالعربي وأرسله للجميع".
- إشعار العملاء: طلب جاهز، تذكير بموعد، تذكير بالدفع، من جدولك مباشرة.
- تنبيهك أنت: "أرسل لي رسالة عندما ينتهي العمل" أو ملخص المبيعات كل صباح.
- إدارة حسابك بالسؤال: الرصيد، اسم المرسل، الدول المتاحة، حالة الرسالة.

البداية: افتح حساباً مجانياً على https://www.kwtsms.com/cportal/signup/?utm_source=mcp&utm_medium=readme&utm_campaign=integrations ثم انسخ اسم المستخدم وكلمة المرور من صفحة
تفاصيل البوابة في حسابك. الأرقام تُصحح تلقائياً (الأرقام العربية، 00، +، المسافات) وتُحذف المكررة. الوضع الافتراضي
معاينة فقط دون إرسال. الإرسال التجريبي لا يصل إلى الهاتف، وتبقى نقاطه محجوزة حتى تحذفه من طابور الارسال. الإرسال
الفعلي لا يعمل إلا إذا فعّله صاحب الحساب بالإعداد `KWTSMS_MCP_ALLOW_LIVE=1`، وفي التطبيقات التي تعرض النماذج
يطلب الخادم موافقتك على كل رسالة قبل إرسالها.

## FAQ

**Which username do I use?** The API username and password from the API Information page of your kwtSMS account, not
your mobile number or account login.

**Why do test messages not arrive?** Test mode queues messages without delivering them. Set
`KWTSMS_MCP_ALLOW_LIVE=1` when you are ready to send for real.

**What is a Sender ID?** The name shown as the sender on the phone. See the
[Sender ID help](https://www.kwtsms.com/sender-id-help.html).

**Can the AI send without me?** Not by default. Live sending must be switched on by you, every live send needs a
confirmation, and any hourly and daily limits you set apply.

**The API stopped answering after a wrong password.** Repeated wrong-password calls from one address get that
address blocked. Fix the API username and password, then contact [kwtSMS support](https://www.kwtsms.com/support.html)
to unblock it.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## Support

Help: https://www.kwtsms.com/support.html | FAQ: https://www.kwtsms.com/faq/ |
API: [developers](https://www.kwtsms.com/developers.html), [API reference](https://www.kwtsms.com/api-documentation.html) |
[Issues](https://github.com/kwtsms/kwtsms-mcp/issues)

## Security

See [SECURITY.md](SECURITY.md).

## License

MIT, (c) kwtSMS (BoxLink Center).
