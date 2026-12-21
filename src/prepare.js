// ===== Node: Prepare conversation =====
// Takes the WhatsApp event, adds the customer's message to their conversation
// and builds the request for Claude.
const store = $getWorkflowStaticData('global');
store.convos = store.convos || {};
store.seen = store.seen || [];
const nowMs = Date.now();

const ev = $input.all().map(i => i.json).find(e => Array.isArray(e.messages) && e.messages.length);
if (!ev) return [];
const msg = ev.messages[0];

// WhatsApp can deliver the same webhook twice; answer each message once.
if (store.seen.includes(msg.id)) return [];
store.seen.push(msg.id);
if (store.seen.length > 300) store.seen.splice(0, store.seen.length - 300);

const ctx = {
  from: msg.from,
  phoneNumberId: ev.metadata && ev.metadata.phone_number_id,
  name: (ev.contacts && ev.contacts[0] && ev.contacts[0].profile && ev.contacts[0].profile.name) || '',
};

let text = '';
if (msg.type === 'text') text = msg.text && msg.text.body;
else if (msg.type === 'button') text = msg.button && msg.button.text;
else if (msg.type === 'interactive') {
  const it = msg.interactive || {};
  text = (it.button_reply && it.button_reply.title) || (it.list_reply && it.list_reply.title) || '';
}
if (!text) {
  return [{ json: { ...ctx, done: true, reply: "Thanks for your message! I can only read text here, so could you type your question? 😊" } }];
}

let convo = store.convos[ctx.from];
if (!convo || nowMs - convo.updated > CFG.resetAfterHours * 3600e3 || convo.messages.length >= CFG.maxMessages) {
  convo = { messages: [] };
}
// The history is only ever appended to. Claude's earlier replies are kept
// exactly as received (thinking blocks included); editing them breaks later turns.
convo.messages.push({ role: 'user', content: text });
convo.updated = nowMs;
store.convos[ctx.from] = convo;

return [{ json: { ...ctx, done: false, body: buildBody(convo.messages) } }];
