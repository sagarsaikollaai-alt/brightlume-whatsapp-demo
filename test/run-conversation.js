// Runs the Prepare / Handle Code nodes outside n8n, the way n8n would, against the
// mock Claude API. Plays a full conversation and prints what the customer sees.
// Run: node test/mock-claude.js & node test/run-conversation.js
const fs = require('fs');
const path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const shared = src('shared.js');
const URL = process.env.MOCK_URL || 'http://127.0.0.1:9911/v1/messages';
const staticData = {}; // what $getWorkflowStaticData('global') keeps between executions

function codeNode(file, { input, nodeOutputs, runIndex }) {
  const fn = new Function('$input', '$getWorkflowStaticData', '$', '$runIndex', shared + '\n' + src(file));
  return fn(
    { all: () => input.map(j => ({ json: j })), first: () => ({ json: input[0] }) },
    () => staticData,
    name => ({ first: () => ({ json: nodeOutputs[name] }) }),
    runIndex,
  );
}

async function askClaude(body) {
  try {
    const r = await fetch(URL, { method: 'POST', headers: { 'content-type': 'application/json', 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01', 'x-api-key': 'test' }, body: JSON.stringify(body) });
    const j = await r.json();
    return r.ok ? j : { error: { status: r.status, body: j } }; // like n8n "continue on error"
  } catch (e) { return { error: { message: e.message } }; }
}

// One webhook = one n8n execution
async function execution(event) {
  const prepared = codeNode('prepare.js', { input: [event], nodeOutputs: {} });
  if (!prepared.length) return '(no reply: duplicate or empty)';
  let item = prepared[0].json, runIndex = 0;
  const nodeOutputs = { 'Prepare conversation': item };
  while (!item.done) {
    const res = await askClaude(item.body);
    item = codeNode('process.js', { input: [res], nodeOutputs, runIndex: runIndex++ })[0].json;
  }
  return item.reply;
}

let n = 0;
const ev = (body, type = 'text', id) => ({
  messaging_product: 'whatsapp', metadata: { display_phone_number: '15550001111', phone_number_id: '123456789012345' },
  contacts: [{ profile: { name: 'Sarah' }, wa_id: '971500000001' }], field: 'messages',
  messages: [type === 'text' ? { from: '971500000001', id: id || `wamid.${++n}`, timestamp: '1766300000', type: 'text', text: { body } } : { from: '971500000001', id: `wamid.${++n}`, timestamp: '1766300000', type: 'image', image: { id: 'img1' } }],
});

(async () => {
  const steps = [
    ['Customer', ev('Hi, I have tooth pain since yesterday. Can I come tomorrow?', 'text', 'wamid.first')],
    ['Customer', ev('The first one please. I am Sarah Ahmed, new patient.')],
    ['Customer (WhatsApp resends the first message)', ev('Hi, I have tooth pain since yesterday. Can I come tomorrow?', 'text', 'wamid.first')],
    ['Customer sends a photo', ev(null, 'image')],
    ['Customer (API fails)', ev('FORCE_ERROR test')],
    ['Customer (after the failure)', ev('Hello again, can I book a cleaning?')],
  ];
  for (const [who, e] of steps) {
    const text = e.messages[0].text ? e.messages[0].text.body : '[photo]';
    console.log(`\n${who}: ${text}`);
    console.log(`Assistant: ${await execution(e)}`);
  }
  console.log('\nBookings stored:', JSON.stringify(staticData.bookings, null, 1));
  const stats = await (await fetch(URL.replace('/v1/messages', '/stats'))).json();
  console.log('\nMock API: requests', stats.requests, '| problems:', stats.problems.length ? stats.problems : 'none');
  console.log('Conversation length now:', staticData.convos['971500000001'].messages.length, 'messages');
})();
