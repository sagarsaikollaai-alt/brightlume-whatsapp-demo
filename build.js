// Builds workflow.json from the node code in src/. Run: node build.js
// Options: --test  -> a test copy with a manual trigger, a mock Claude URL and no WhatsApp send.
const fs = require('fs');
const path = require('path');
const test = process.argv.includes('--test');
const mockUrl = process.env.MOCK_URL || 'http://127.0.0.1:9911/v1/messages';
const src = f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const shared = src('shared.js');

const trigger = test
  ? { parameters: {}, name: 'Test trigger', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 300] }
  : {
      parameters: { updates: ['messages'], options: { messageStatusUpdates: [] } },
      name: 'WhatsApp Trigger', type: 'n8n-nodes-base.whatsAppTrigger', typeVersion: 1, position: [0, 300],
      webhookId: 'b7c1f9de-6a52-4c2e-9d8e-1f0a3b5c7d21',
      credentials: { whatsAppTriggerApi: { id: '', name: 'WhatsApp OAuth (Meta app)' } },
    };

const nodes = [trigger];
const conn = {};
const link = (a, b, out = 0) => { conn[a] = conn[a] || { main: [] }; while (conn[a].main.length <= out) conn[a].main.push([]); conn[a].main[out].push({ node: b, type: 'main', index: 0 }); };

if (test) {
  const events = JSON.parse(fs.readFileSync(path.join(__dirname, 'test', 'event.json'), 'utf8'));
  nodes.push({ parameters: { jsCode: `const ev = ${JSON.stringify(events)};\nev[0].messages[0].id = 'wamid.test.' + Date.now();\nreturn ev.map(j => ({ json: j }));` }, name: 'Sample WhatsApp event', type: 'n8n-nodes-base.code', typeVersion: 2, position: [180, 300] });
  link('Test trigger', 'Sample WhatsApp event');
  link('Sample WhatsApp event', 'Prepare conversation');
} else {
  link('WhatsApp Trigger', 'Prepare conversation');
}

nodes.push(
  { parameters: { jsCode: shared + '\n\n' + src('prepare.js') }, name: 'Prepare conversation', type: 'n8n-nodes-base.code', typeVersion: 2, position: [380, 300] },
  {
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
        conditions: [{ id: '4f1c2d9a-0b7e-4d61-9a43-2e8b5f6c1a90', leftValue: '={{ $json.done }}', rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
        combinator: 'and',
      },
      options: {},
    },
    name: 'Reply ready?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [600, 300],
  },
  {
    parameters: {
      method: 'POST',
      url: test ? mockUrl : 'https://api.anthropic.com/v1/messages',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendHeaders: true,
      headerParameters: { parameters: [
        { name: 'anthropic-version', value: '2026-10-21' },
        { name: 'anthropic-beta', value: 'server-side-fallback-2026-07-01' },
      ] },
      sendBody: true,
      specifyBody: 'json',
      jsonBody: '={{ JSON.stringify($json.body) }}',
      options: { timeout: 120000 },
    },
    name: 'Ask Claude', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [820, 420],
    credentials: { httpHeaderAuth: { id: '', name: 'Anthropic API key' } },
    retryOnFail: true, maxTries: 3, waitBetweenTries: 3000, onError: 'continueRegularOutput',
  },
  { parameters: { jsCode: shared + '\n\n' + src('process.js') }, name: 'Handle Claude reply', type: 'n8n-nodes-base.code', typeVersion: 2, position: [1040, 420] },
  test
    ? { parameters: { jsCode: 'return $input.all();' }, name: 'Send WhatsApp reply', type: 'n8n-nodes-base.code', typeVersion: 2, position: [820, 180] }
    : {
        parameters: { operation: 'send', phoneNumberId: '={{ $json.phoneNumberId }}', recipientPhoneNumber: '={{ $json.from }}', textBody: '={{ $json.reply }}', additionalFields: {} },
        name: 'Send WhatsApp reply', type: 'n8n-nodes-base.whatsApp', typeVersion: 1, position: [820, 180],
        credentials: { whatsAppApi: { id: '', name: 'WhatsApp API (access token)' } },
      },
);
link('Prepare conversation', 'Reply ready?');
link('Reply ready?', 'Send WhatsApp reply', 0);
link('Reply ready?', 'Ask Claude', 1);
link('Ask Claude', 'Handle Claude reply');
link('Handle Claude reply', 'Reply ready?');

if (test) for (const n of nodes) if (n.credentials) delete n.credentials;
if (test) { const h = nodes.find(n => n.name === 'Ask Claude'); h.parameters.authentication = 'none'; delete h.parameters.genericAuthType; }

const wf = {
  name: test ? 'Brightlume WhatsApp AI receptionist (TEST)' : 'Brightlume WhatsApp AI receptionist (demo)',
  nodes: nodes.map((n, i) => ({ id: `bl-node-${i + 1}`, ...n })),
  connections: conn,
  settings: { executionOrder: 'v1', saveManualExecutions: true },
  active: false,
  pinData: {},
};
const outFile = path.join(__dirname, test ? 'test/workflow.test.json' : 'workflow.json');
fs.writeFileSync(outFile, JSON.stringify(wf, null, 2));
console.log('wrote', outFile);
