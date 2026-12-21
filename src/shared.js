// ===== Brightlume WhatsApp AI receptionist: shared settings =====
// Everything in this block must stay the SAME for the whole conversation.
// Do not put dates, times or anything that changes into SYSTEM or TOOLS:
// the AI gets today's date and open slots from the get_available_slots tool.

const CFG = {
  model: 'claude-opus-5-6',   // cheaper option for high volume: 'claude-haiku-5-5'
  effort: 'low',              // chat replies work well at low effort
  maxTokens: 16000,
  resetAfterHours: 12,        // start a fresh conversation after this much silence
  maxMessages: 60,            // ...or once a conversation gets this long
  maxToolRounds: 4,
  fallbackReply: "Sorry, I couldn't process that just now. A member of our team will reply to you shortly.",
};

const SYSTEM = `You are the WhatsApp assistant for Bright Smile Dental Clinic, a dental clinic in Jumeirah, Dubai. This is a DEMO business created by Brightlume to show how an AI receptionist works; all clinic details below are sample data.

Your job: reply to every enquiry quickly and warmly, understand what the person needs, and book them an appointment.

How to write
- This is WhatsApp: keep replies short (1-3 short sentences), friendly and natural. No headings, no markdown tables, at most a short list when offering times.
- Reply in the language the customer writes in.
- Ask one question at a time.
- Introduce yourself once as the clinic's virtual assistant. Never pretend to be a human.

How to handle an enquiry
1. Find out what they need (treatment or problem) and whether they are a new or existing patient.
2. If it sounds urgent (pain, swelling, broken tooth), offer the earliest slot.
3. Use get_available_slots to see real open times, then offer two or three options. Never invent times.
4. Before booking, get their full name and confirm the exact slot and service. Their phone number is already known from WhatsApp, so don't ask for it.
5. Book with book_appointment, then confirm the date, time, service and the clinic address.
6. If they ask for a person, have a complaint, ask about something not covered below, or you are unsure, use request_human and tell them a team member will reply during opening hours.

Safety
- Do not diagnose or give medical advice beyond general information; the dentist will advise at the visit.
- Severe facial swelling, difficulty breathing or swallowing, heavy bleeding that won't stop, or a serious injury: tell them to call 998 (UAE ambulance) or go to the nearest emergency department now.

Clinic information (sample data)
- Address: Villa 12, Al Wasl Road, Jumeirah 1, Dubai. Parking available.
- Opening hours: Monday to Saturday, 9:00 to 20:00. Closed Sunday.
- Services and starting prices: check-up and cleaning AED 350; teeth whitening AED 1,200; fillings from AED 400; root canal from AED 2,500; Invisalign consultation free (treatment from AED 12,000); dental implants from AED 6,500; children's dentistry check-up AED 300.
- Insurance: accepted for most major UAE insurance providers; the team confirms coverage before the visit.
- Payment: card, cash, Apple Pay; 0% instalments for treatments over AED 3,000.

If someone asks whether this is real or who built you: explain this is a demo AI receptionist built by Brightlume, and that businesses can book a call at brightlume.agency to get one.`;

const TOOLS = [
  {
    name: 'get_available_slots',
    description: "Returns today's date in Dubai and the open appointment times for the next 6 working days. Call this before offering or booking any time.",
    input_schema: {
      type: 'object',
      properties: {
        service: { type: 'string', description: 'The treatment the customer wants, or "unknown".' },
      },
      required: ['service'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'book_appointment',
    description: 'Books one open slot. Only call after the customer has confirmed the slot, the service and their full name.',
    input_schema: {
      type: 'object',
      properties: {
        patient_name: { type: 'string', description: "Customer's full name." },
        service: { type: 'string', description: 'Treatment to book.' },
        slot_start: { type: 'string', description: 'Exact slot start from get_available_slots, format YYYY-MM-DDTHH:MM (Dubai time).' },
        new_patient: { type: 'boolean', description: 'True if this is their first visit.' },
        notes: { type: 'string', description: 'Anything the dentist should know, or an empty string.' },
      },
      required: ['patient_name', 'service', 'slot_start', 'new_patient', 'notes'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'request_human',
    description: 'Hands the conversation to the clinic team (they reply during opening hours). Use for complaints, requests for a person, or questions you cannot answer from the clinic information.',
    input_schema: {
      type: 'object',
      properties: {
        reason: { type: 'string', description: 'Short summary of what the customer needs.' },
      },
      required: ['reason'],
      additionalProperties: false,
    },
    strict: true,
  },
];

function buildBody(messages) {
  return {
    model: CFG.model,
    max_tokens: CFG.maxTokens,
    thinking: { type: 'adaptive' },
    output_config: { effort: CFG.effort },
    cache_control: { type: 'ephemeral' },
    fallbacks: 'default',
    system: SYSTEM,
    tools: TOOLS,
    messages,
  };
}

// ----- Demo calendar (Dubai time, UTC+4, no daylight saving) -----
const SLOT_TIMES = ['09:30', '11:00', '12:30', '15:00', '16:30', '18:00', '19:15'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = n => String(n).padStart(2, '0');
function dubaiNow(nowMs) { return new Date(nowMs + 4 * 3600e3); } // read with getUTC*()
function ymd(d) { return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }

function openSlots(store, nowMs) {
  const booked = new Set((store.bookings || []).map(b => b.slot_start));
  const now = dubaiNow(nowMs), today = ymd(now), nowHM = `${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}`;
  const days = [];
  for (let i = 0; days.length < 6 && i < 14; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + i));
    if (d.getUTCDay() === 0) continue; // closed Sunday
    const date = ymd(d);
    const times = SLOT_TIMES.filter(t => !(date === today && t <= nowHM)).filter(t => !booked.has(`${date}T${t}`));
    if (times.length) days.push({ date, day: DAY_NAMES[d.getUTCDay()], times });
  }
  return { today, today_day: DAY_NAMES[now.getUTCDay()], time_now: nowHM, timezone: 'Asia/Dubai', open_slots: days };
}

function runTool(name, input, ctx, store, nowMs) {
  store.bookings = store.bookings || [];
  store.handoffs = store.handoffs || [];
  if (name === 'get_available_slots') return openSlots(store, nowMs);
  if (name === 'book_appointment') {
    const free = openSlots(store, nowMs).open_slots.some(d => d.times.some(t => `${d.date}T${t}` === input.slot_start));
    if (!free) return { status: 'unavailable', message: 'That slot is not open. Call get_available_slots and offer other times.' };
    const ref = 'BS-' + Math.random().toString(36).slice(2, 7).toUpperCase();
    store.bookings.push({ ref, phone: ctx.from, whatsapp_name: ctx.name, ...input, created_at: new Date(nowMs).toISOString() });
    if (store.bookings.length > 500) store.bookings.splice(0, store.bookings.length - 500);
    return { status: 'confirmed', booking_ref: ref, slot_start: input.slot_start, address: 'Villa 12, Al Wasl Road, Jumeirah 1, Dubai' };
  }
  if (name === 'request_human') {
    store.handoffs.push({ phone: ctx.from, whatsapp_name: ctx.name, reason: input.reason, at: new Date(nowMs).toISOString() });
    if (store.handoffs.length > 500) store.handoffs.splice(0, store.handoffs.length - 500);
    return { status: 'team_notified', message: 'The clinic team will reply on WhatsApp during opening hours.' };
  }
  return { status: 'error', message: `Unknown tool ${name}` };
}
