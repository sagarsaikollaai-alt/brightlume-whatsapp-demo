# Brightlume WhatsApp AI receptionist (demo)

An n8n workflow that answers WhatsApp messages for a sample Dubai dental clinic in seconds, asks the right questions, checks open appointment slots and books one. It's your live demo for sales calls and your Featured video.

```
WhatsApp message ─▶ Prepare conversation ─▶ Reply ready? ──yes──▶ Send WhatsApp reply
                                              │ no      ▲
                                              ▼         │
                                         Ask Claude ─▶ Handle Claude reply
                                         (slots, booking, hand-off happen here)
```

Files:
- `workflow.json`: import this into n8n.
- `src/`: the code inside the two Code nodes (`shared.js` is the top of both).
- `build.js`: rebuilds `workflow.json` from `src/` (`node build.js`).
- `test/`: offline tests with a fake Claude API (`node test/mock-claude.js &` then `node test/run-conversation.js`).

Tested: the full conversation (enquiry → slot lookup → booking), duplicate webhooks, photos, API failures, and a real n8n 2.x run of the whole workflow against a fake API. Not yet tested: real Meta and Claude accounts, which need your keys.

---

## What you need (about 1–2 hours the first time)

| Account | Cost |
|---|---|
| Claude API (console.anthropic.com) | Pay as you go; add about $5 of credit to start |
| Meta for Developers + WhatsApp test number | Free test number; Meta's current pricing doesn't charge for replies sent within 24 hours of a customer's message, but check their pricing page |
| n8n: n8n Cloud trial, or self-hosted | Check n8n.io pricing; self-hosting needs a public HTTPS address so Meta can reach it |

## Step 1: Claude API key

1. Go to console.anthropic.com, sign up, and add a small amount of credit under Billing.
2. Create an API key under API keys. Copy it somewhere safe; you only see it once.

## Step 2: WhatsApp test number (Meta)

1. Go to developers.facebook.com → My Apps → Create app. Choose the Business type.
2. Add the **WhatsApp** product to the app.
3. In WhatsApp → API Setup, note:
   - the **test phone number** Meta gives you,
   - its **Phone number ID**,
   - the **WhatsApp Business Account ID**,
   - a **temporary access token** (expires after 24 hours; see Step 6 for a permanent one).
4. Under "To", add your own phone number and verify it with the code Meta sends. The test number can only message numbers you add here (up to 5).
5. In App settings → Basic, note the **App ID** and **App secret**.

Meta changes its screens often; if a name differs, look for the closest match.

## Step 3: Import the workflow into n8n

1. In n8n: Workflows → Import from file → choose `workflow.json`.
2. Create three credentials and pick them in the nodes:
   - **Ask Claude** node → credential type **Header Auth**: Name `x-api-key`, Value = your Claude API key.
   - **Send WhatsApp reply** node → **WhatsApp API**: Access token + Business Account ID.
   - **WhatsApp Trigger** node → **WhatsApp OAuth API**: Client ID = App ID, Client secret = App secret.
3. In **Send WhatsApp reply**, leave the fields as they are: they read the phone number ID and the customer's number from the incoming message.

## Step 4: Turn it on

1. Save the workflow, then switch it to **Active**. n8n registers the webhook with Meta and verifies it by itself; you don't type a verify token anywhere.
2. Conversations are only remembered while the workflow is Active. Clicking "Execute workflow" in the editor won't keep the conversation memory.

## Step 5: Test it

From your verified phone, message the test number on WhatsApp, for example:
- "Hi, I have tooth pain, can I come tomorrow?"
- then choose a time and give a name.

You should get answers within seconds, real open slots, and a booking confirmation. If you get "Sorry, I couldn't process that just now…", open the failed run in n8n's Executions list and check the **Ask Claude** node: usually the API key or credit.

## Step 6: Before showing it to prospects

- **Permanent WhatsApp token:** the temporary token stops after 24 hours. In Meta Business Settings, create a System User, give it access to the app and the WhatsApp account, and generate a token with WhatsApp permissions. Put it in the WhatsApp API credential.
- **Record your demo video:** screen-record your phone chatting with it (60–90 seconds). That's your pinned Featured video and website video.
- **Personalise it for a prospect:** in the **Prepare conversation** node, edit the `SYSTEM` text (clinic name, address, hours, services, prices). Change `SLOT_TIMES` and the closed day in **Handle Claude reply** if needed. Then message the bot yourself and screen-record "your clinic's own AI receptionist". That's a very strong cold outreach hook.

## The AI model and what it costs

The workflow uses **Claude Opus 5.6** at low effort, with automatic fallback if a request is declined. Opus 5.6 requires Anthropic's standard 30-day data retention.

Rough cost per booking conversation (about 5–10 AI calls): around **$0.15–0.30** on Opus 5.6. That's fine for demos. For a high-volume client you can switch to **Claude Haiku 5.5** by changing one line in the Prepare conversation node (`model: 'claude-haiku-5-5'`), which costs a few cents per conversation or less. Test the quality on real chats before choosing; it's your call per client.

## Good to know

- Each customer's conversation resets after 12 hours of silence or 60 messages.
- Bookings and hand-off requests are stored inside the workflow (n8n "static data"). For real clients, connect Google Calendar and Google Sheets next so the clinic sees bookings live.
- If two messages arrive at the same second from the same person, one reply may be skipped. That's rare and fine for a demo; production versions add a short queue.
- The AI introduces itself as a virtual assistant and never pretends to be human. Keep it that way for clients too.
