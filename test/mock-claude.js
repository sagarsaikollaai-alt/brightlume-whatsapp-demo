// Fake Claude Messages API for offline tests. Run: node test/mock-claude.js
// Returns realistic responses (thinking block + tool calls + text) and checks that
// every conversation is append-only and that requests carry the expected fields.
const http = require('http');
const PORT = +process.env.MOCK_PORT || 9911;
const convos = new Map();
const problems = [];
let count = 0;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let toolN = 0;
const tid = () => 'toolu_mock_' + (++toolN);
const thinking = () => ({ type: 'thinking', thinking: '', signature: 'sig_' + Math.random().toString(36).slice(2) });

function lastSlots(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const c = messages[i].content;
    if (!Array.isArray(c)) continue;
    for (const b of c) if (b.type === 'tool_result') {
      try { const r = JSON.parse(b.content); if (r.open_slots) return r; } catch (e) {}
    }
  }
  return null;
}

function respond(body) {
  const m = body.messages, last = m[m.length - 1];
  const msg = (content, stop) => ({ id: 'msg_mock_' + count, type: 'message', role: 'assistant', model: body.model, content, stop_reason: stop, usage: { input_tokens: 1000, output_tokens: 80 } });
  if (typeof last.content === 'string') {
    const t = last.content.toLowerCase();
    if (t.includes('book') || t.includes('please')) {
      const s = lastSlots(m);
      const slot = s ? `${s.open_slots[0].date}T${s.open_slots[0].times[0]}` : '2099-01-01T09:30';
      return msg([thinking(), { type: 'tool_use', id: tid(), name: 'book_appointment', input: { patient_name: 'Sarah Ahmed', service: 'Emergency check-up', slot_start: slot, new_patient: true, notes: 'Tooth pain since yesterday' } }], 'tool_use');
    }
    return msg([thinking(), { type: 'text', text: 'Sorry to hear that! Let me check our openings.' }, { type: 'tool_use', id: tid(), name: 'get_available_slots', input: { service: 'emergency check-up' } }], 'tool_use');
  }
  const tr = last.content.find(b => b.type === 'tool_result');
  const r = JSON.parse(tr.content);
  if (r.open_slots) {
    const d = r.open_slots[0];
    return msg([thinking(), { type: 'text', text: `I'm Bright Smile's virtual assistant. Our earliest openings are ${d.day} at ${d.times.slice(0, 2).join(' or ')}. Which suits you?` }], 'end_turn');
  }
  if (r.status === 'confirmed') return msg([thinking(), { type: 'text', text: `You're booked for ${r.slot_start.replace('T', ' at ')} (ref ${r.booking_ref}). See you at ${r.address}!` }], 'end_turn');
  return msg([thinking(), { type: 'text', text: 'That time was just taken, let me find another.' }], 'end_turn');
}

function check(req, body) {
  const need = (ok, what) => { if (!ok) problems.push(`request ${count}: ${what}`); };
  need(req.headers['anthropic-version'] === '2026-10-21', 'anthropic-version header');
  need((req.headers['anthropic-beta'] || '').includes('server-side-fallback-2026-07-01'), 'fallback beta header');
  need(body.model && body.max_tokens >= 1000, 'model / max_tokens');
  need(body.thinking && body.thinking.type === 'adaptive', 'adaptive thinking');
  need(body.fallbacks === 'default', 'fallbacks');
  need(Array.isArray(body.tools) && body.tools.length === 3, 'tools');
  need(typeof body.system === 'string' && body.system.length > 500, 'system prompt');
  need(!('temperature' in body) && !('top_p' in body), 'no sampling params');
  need(body.messages[0].role === 'user', 'first message is user');
  const key = JSON.stringify(body.messages[0]);
  const prev = convos.get(key);
  if (prev) {
    need(same(body.messages.slice(0, prev.sys ? Infinity : prev.messages.length), prev.messages) || !prev, 'history is append-only');
    need(same(body.system, prev.system) && same(body.tools, prev.tools), 'system and tools unchanged');
  }
}

http.createServer((req, res) => {
  if (req.url === '/stats') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ requests: count, problems })); }
  let raw = '';
  req.on('data', d => raw += d);
  req.on('end', () => {
    count++;
    let body;
    try { body = JSON.parse(raw); } catch (e) { problems.push(`request ${count}: invalid JSON`); res.statusCode = 400; return res.end('{}'); }
    const lastText = typeof body.messages.at(-1).content === 'string' ? body.messages.at(-1).content : '';
    if (lastText.includes('FORCE_ERROR')) { res.statusCode = 500; return res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'mock failure' } })); }
    check(req, body);
    const out = respond(body);
    convos.set(JSON.stringify(body.messages[0]), { messages: [...body.messages, { role: 'assistant', content: out.content }], system: body.system, tools: body.tools });
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(out));
  });
}).listen(PORT, () => console.log('mock Claude on', PORT));
