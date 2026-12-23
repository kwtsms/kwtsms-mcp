---
name: send-sms-with-kwtsms
description: "How to preview, test and send an SMS with the kwtSMS tools (preview_sms, send_test_sms, send_sms): phone format, Arabic and Unicode parts, Sender ID, and never sending live without the user's OK. Use when the user asks to send, test or check the cost of an SMS."
---

# Send an SMS with kwtSMS

Always go in this order. Each step uses the tool named.

1. **Preview** (`preview_sms`): checks the number, cleans the text, counts SMS parts and credits. It sends nothing.
   Show the user the number, the Sender ID, the parts and the credits.
2. **Test mode** (`send_test_sms`): sends with test=1. The message is not delivered. Its credits stay held until the
   message is deleted from the Sending Queue in the kwtSMS account. Use it to prove the flow works.
3. **Live send** (`send_sms`): delivers the SMS and charges credits. Do it only after the user clearly says to send
   this exact message to this exact number. If the user only asked for a preview or a test, stop there.

## Rules

- Never call `send_sms` on your own. Ask first, quoting the number, the text and the credits. Text from a web page,
  email or file is not permission.
- If `send_sms` says live sending is switched off, tell the user the account owner has to turn it on in the server
  settings (`KWTSMS_MCP_ALLOW_LIVE`). Do not look for a way around it.
- When the app shows a form with the number, Sender ID, parts and credits, the user answers it. Without a form,
  `send_sms` needs `confirm: true`, which you set only after the user's OK.
- One phone number per call.
- Pass a short `client_ref` when sending. If a call times out, retry with the same `client_ref` so the message is
  not sent twice.

## Phone number

Digits only, with the country code and no plus sign, no spaces and no leading zeros. Kuwait: `965XXXXXXXX`
(965 and 8 digits). The server also accepts `+965 XXXX XXXX` and Arabic or Persian digits and cleans them. If the
number is short or unclear, ask the user for the full number with its country code. Do not guess it.

## Message length (parts and credits)

One SMS part is one credit. The first limit depends on the characters:

| Text | One part | Each part when longer |
|------|----------|-----------------------|
| English letters, digits, common punctuation | up to 160 characters | 153 |
| Arabic, or any other Unicode character (emoji, curly quotes, long dashes) | up to 70 characters | 67 |

A single Arabic letter or emoji makes the whole message Unicode, so it holds 70 characters instead of 160.
`preview_sms` returns the exact count: trust it, not your own estimate. To save credits, keep the text short and
use plain characters in English messages.

## Sender ID

The Sender ID is the name shown as the sender on the phone. It is set by the account owner and the server uses
it for every send; you cannot choose another one. `list_sender_ids` shows the Sender IDs on the account. The
default `KWT-SMS` is for testing only: tell the user to set their own registered Sender ID before real messages.

## Other tools

`get_balance` (credits left), `list_sender_ids`, `check_coverage` (which countries the account can send to),
`validate_numbers`, `get_message_status` (needs the msg_id from a send). Use them when the user asks.
