// ===== Node: Handle Claude reply =====
// To change the clinic's details or the AI's instructions, edit the
// "Prepare conversation" node. This node only uses SLOT_TIMES and runTool from the block above.
// Saves Claude's reply, runs any tool it asked for (slots, booking, hand-off)
// and either loops back to Claude or passes the final text to WhatsApp.
const store = $getWorkflowStaticData('global');
store.convos = store.convos || {};
const nowMs = Date.now();
const ctx = $('Prepare conversation').first().json;
const res = $input.first().json;
const convo = store.convos[ctx.from];
const out = reply => [{ json: { from: ctx.from, phoneNumberId: ctx.phoneNumberId, name: ctx.name, done: true, reply } }];

// API error, timeout or missing conversation: reset and send a polite fallback.
if (!convo || !res || res.error || !Array.isArray(res.content)) {
  delete store.convos[ctx.from];
  return out(CFG.fallbackReply);
}

// Safety classifiers can decline (and the fallback model may too). Start over.
if (res.stop_reason === 'refusal') {
  delete store.convos[ctx.from];
  return out("I'm not able to help with that here. A member of our team will get back to you.");
}

// Keep Claude's content exactly as returned.
convo.messages.push({ role: 'assistant', content: res.content });
convo.updated = nowMs;

if (res.stop_reason === 'tool_use') {
  if ($runIndex + 1 >= CFG.maxToolRounds) {
    delete store.convos[ctx.from];
    return out(CFG.fallbackReply);
  }
  const results = res.content
    .filter(b => b.type === 'tool_use')
    .map(b => {
      let result;
      try { result = runTool(b.name, b.input || {}, ctx, store, nowMs); }
      catch (e) { result = { status: 'error', message: String(e && e.message || e) }; }
      return { type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(result) };
    });
  convo.messages.push({ role: 'user', content: results });
  // Reuse the exact settings, instructions and tools from "Prepare conversation",
  // so they can only ever be edited in one place.
  return [{ json: { ...ctx, done: false, body: { ...ctx.body, messages: convo.messages } } }];
}

const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
return out(text || CFG.fallbackReply);
