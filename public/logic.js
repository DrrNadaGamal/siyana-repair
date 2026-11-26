// Siyana — shared business logic. Runs verbatim in the browser, the serverless API and the tests.
export const TZ = 'Africa/Cairo';
export const MAX_AMOUNT = 500000;
export const ROLES = ['manager', 'reception', 'finance', 'technician', 'qc'];
export const DEVICE_KINDS = ['phone', 'laptop', 'tablet', 'watch', 'console'];
export const TICKET_STAGES = ['received', 'diagnosed', 'repairing', 'qc', 'ready', 'delivered'];
export const QUOTE_PENDING_DAYS = 2;
export const REPAIR_STALE_DAYS = 7;
export const READY_STALE_DAYS = 5;
export const WARRANTY_SOON_DAYS = 7;
export const DEFAULT_WARRANTY_DAYS = 30;
export const DEMO_USERS = [
  { id: 'u-mgr', pin: '1111', role: 'manager', name: 'Waleed Anwar', nameAr: 'وليد أنور', label: 'Shop manager', labelAr: 'مدير المحل' },
  { id: 'u-rec', pin: '2222', role: 'reception', name: 'Aya Samir', nameAr: 'آية سمير', label: 'Reception', labelAr: 'الاستقبال' },
  { id: 'u-finance', pin: '3333', role: 'finance', name: 'Mona Rizk', nameAr: 'منى رزق', label: 'Finance', labelAr: 'الحسابات' },
  { id: 'u-tech', pin: '4444', role: 'technician', name: 'Mahmoud Gaber', nameAr: 'محمود جابر', label: 'Technician', labelAr: 'فني' },
  { id: 'u-qc', pin: '5555', role: 'qc', name: 'Eman Hosny', nameAr: 'إيمان حسني', label: 'Quality check', labelAr: 'فحص الجودة' },
];
export class UserError extends Error {}
export class PermError extends Error {}

// ---------- dates ----------
const parse = (k) => Date.parse(k + 'T00:00:00Z');
export const dayKey = (ts) => new Date(ts).toLocaleDateString('en-CA', { timeZone: TZ });
export const addDays = (k, n) => new Date(parse(k) + n * 864e5).toISOString().slice(0, 10);
export const monthOf = (k) => k.slice(0, 7);
export const addMonths = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
export const isKey = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));

// ---------- validation ----------
export const str = (v, min, max, label) => { if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw new UserError(label + ' is not valid'); return v.trim(); };
export const optStr = (v, max, label) => (v === undefined || v === null || v === '' ? '' : str(v, 0, max, label));
export const intIn = (v, min, max, label) => { if (!Number.isInteger(v) || v < min || v > max) throw new UserError(label + ' is not valid'); return v; };
export const oneOf = (v, list, msg) => { if (!list.includes(v)) throw new UserError(msg); return v; };
export const need = (user, roles) => { if (!roles.includes(user.role)) throw new PermError('Not allowed'); };
export const find = (list, id, label) => { const x = list.find((y) => y.id === id); if (!x) throw new UserError(label + ' not found'); return x; };
export const txDate = (op, now) => { const k = op.date ? oneOf(isKey(op.date) ? op.date : null, [op.date], 'Date is not valid') : dayKey(now); if (k > dayKey(now)) throw new UserError('A payment cannot be dated in the future'); return k; };

// ---------- derived ----------
const nextId = (s, p) => `${p}${(s.counters[p] = (s.counters[p] || 0) + 1)}`;
export const ticketPaid = (s, t) => s.payments.filter((p) => p.ticketId === t.id).reduce((x, p) => x + p.amount, 0);
export const ticketBalance = (s, t) => (t.quote || 0) - ticketPaid(s, t);
export const isActive = (t) => !['delivered', 'cancelled'].includes(t.status);
export const warrantyEnds = (t) => (t.deliveredAt ? addDays(dayKey(t.deliveredAt), t.warrantyDays) : '');

const once = (s, op, fn) => {
  if (op.key !== undefined && (typeof op.key !== 'string' || op.key.length < 4 || op.key.length > 64)) throw new UserError('Bad request');
  if (op.key && s.keys.includes(op.key)) return { duplicate: true };
  const r = fn(); if (op.key) { s.keys.push(op.key); if (s.keys.length > 600) s.keys.shift(); } return r;
};
const audit = (s, user, now, action, detail) => { s.audit.unshift({ ts: now, userId: user.id, name: user.name, action, detail: String(detail).slice(0, 200) }); if (s.audit.length > 400) s.audit.length = 400; };
const getCustomer = (s, id) => find(s.customers, id, 'Customer');
const getTicket = (s, id) => find(s.tickets, id, 'Ticket');

// ---------- operations ----------
export const OP_ROLES = {
  addCustomer: ['manager', 'reception'], updateCustomer: ['manager', 'reception'],
  addTicket: ['manager', 'reception'],
  addDiagnosis: ['manager', 'technician'], approveQuote: ['manager', 'reception'],
  addPart: ['manager', 'technician'], finishRepair: ['manager', 'technician'],
  qcTicket: ['manager', 'qc'],
  deliverTicket: ['manager', 'reception'], cancelTicket: ['manager'],
  addPayment: ['manager', 'reception', 'finance'],
};

export const OPS = {
  addCustomer(s, op, { user, now }) {
    need(user, OP_ROLES.addCustomer);
    return once(s, op, () => {
      const c = { id: nextId(s, 'cu'), name: str(op.name, 3, 80, 'Name'), phone: optStr(op.phone, 30, 'Phone'), notes: optStr(op.notes, 200, 'Notes'), createdAt: now };
      s.customers.push(c); audit(s, user, now, 'addCustomer', `${c.id} ${c.name}`); return { customerId: c.id };
    });
  },
  updateCustomer(s, op, { user, now }) {
    need(user, OP_ROLES.updateCustomer);
    const c = getCustomer(s, op.customerId);
    Object.assign(c, { name: str(op.name, 3, 80, 'Name'), phone: optStr(op.phone, 30, 'Phone'), notes: optStr(op.notes, 200, 'Notes') });
    audit(s, user, now, 'updateCustomer', c.id); return {};
  },
  addTicket(s, op, { user, now }) {
    need(user, OP_ROLES.addTicket);
    return once(s, op, () => {
      const c = getCustomer(s, op.customerId);
      const t = { id: nextId(s, 't'), code: `SY-${String(++s.counters.ticketNo).padStart(4, '0')}`, customerId: c.id, deviceKind: oneOf(op.deviceKind, DEVICE_KINDS, 'Unknown device kind'), deviceLabel: str(op.deviceLabel, 3, 80, 'Device'), issue: str(op.issue, 3, 200, 'Issue'), diagnosis: '', suggestedQuote: 0, quote: 0, quoteApproved: false, parts: [], status: 'received', stageAt: now, warrantyDays: DEFAULT_WARRANTY_DAYS, deliveredAt: null, notes: optStr(op.notes, 200, 'Notes'), by: user.id, createdAt: now };
      s.tickets.push(t); audit(s, user, now, 'addTicket', `${t.code} ${t.deviceLabel}`); return { ticketId: t.id, code: t.code };
    });
  },
  addDiagnosis(s, op, { user, now }) {
    need(user, OP_ROLES.addDiagnosis);
    const t = getTicket(s, op.ticketId);
    if (t.status !== 'received') throw new UserError('Only a received ticket can be diagnosed');
    t.diagnosis = str(op.diagnosis, 3, 300, 'Diagnosis');
    t.suggestedQuote = intIn(op.suggestedQuote, 0, MAX_AMOUNT, 'Suggested quote');
    t.status = 'diagnosed'; t.stageAt = now;
    audit(s, user, now, 'addDiagnosis', `${t.code} suggested ${t.suggestedQuote}`); return {};
  },
  approveQuote(s, op, { user, now }) {
    need(user, OP_ROLES.approveQuote);
    const t = getTicket(s, op.ticketId);
    if (t.status !== 'diagnosed') throw new UserError('Only a diagnosed ticket can be approved');
    t.quote = intIn(op.quote, 1, MAX_AMOUNT, 'Quote');
    t.quoteApproved = true; t.status = 'repairing'; t.stageAt = now;
    audit(s, user, now, 'approveQuote', `${t.code} approved ${t.quote}`); return {};
  },
  addPart(s, op, { user, now }) {
    need(user, OP_ROLES.addPart);
    const t = getTicket(s, op.ticketId);
    if (t.status !== 'repairing') throw new UserError('Parts are added while the ticket is in repair');
    return once(s, op, () => {
      const p = { id: nextId(s, 'pt'), name: str(op.name, 2, 80, 'Part'), qty: intIn(op.qty, 1, 50, 'Quantity') };
      t.parts.push(p); audit(s, user, now, 'addPart', `${t.code} ${p.name} ×${p.qty}`); return { partId: p.id };
    });
  },
  finishRepair(s, op, { user, now }) {
    need(user, OP_ROLES.finishRepair);
    const t = getTicket(s, op.ticketId);
    if (t.status !== 'repairing') throw new UserError('Only a ticket in repair can be finished');
    t.status = 'qc'; t.stageAt = now;
    audit(s, user, now, 'finishRepair', `${t.code} → qc`); return {};
  },
  qcTicket(s, op, { user, now }) {
    need(user, OP_ROLES.qcTicket);
    const t = getTicket(s, op.ticketId);
    if (t.status !== 'qc') throw new UserError('Only a finished repair can be checked');
    const pass = op.pass === true;
    t.qcNote = optStr(op.note, 200, 'Note');
    t.status = pass ? 'ready' : 'repairing'; t.stageAt = now;
    audit(s, user, now, 'qcTicket', `${t.code} ${pass ? 'passed' : 'failed, back to repair'}`); return {};
  },
  deliverTicket(s, op, { user, now }) {
    need(user, OP_ROLES.deliverTicket);
    const t = getTicket(s, op.ticketId);
    if (t.status !== 'ready') throw new UserError('Only a ready ticket can be handed over');
    if (ticketBalance(s, t) > 0) throw new UserError('This ticket still has a balance');
    t.status = 'delivered'; t.stageAt = now; t.deliveredAt = now;
    if (op.warrantyDays !== undefined) t.warrantyDays = intIn(op.warrantyDays, 0, 365, 'Warranty');
    audit(s, user, now, 'deliverTicket', `${t.code} warranty ${t.warrantyDays}d`); return {};
  },
  cancelTicket(s, op, { user, now }) {
    need(user, OP_ROLES.cancelTicket);
    const t = getTicket(s, op.ticketId);
    if (t.status === 'delivered') throw new UserError('A delivered ticket cannot be cancelled');
    if (t.status === 'cancelled') throw new UserError('This ticket is already cancelled');
    t.status = 'cancelled'; t.stageAt = now;
    audit(s, user, now, 'cancelTicket', `${t.code}${ticketPaid(s, t) > 0 ? ' refund owed' : ''}`); return {};
  },
  addPayment(s, op, { user, now }) {
    need(user, OP_ROLES.addPayment);
    const t = getTicket(s, op.ticketId);
    if (!isActive(t)) throw new UserError('This ticket is no longer active');
    if (!t.quoteApproved) throw new UserError('The quote is not approved yet');
    return once(s, op, () => {
      const amt = intIn(op.amount, 1, MAX_AMOUNT, 'Amount');
      if (amt > ticketBalance(s, t)) throw new UserError('The payment is more than the balance');
      const p = { id: nextId(s, 'pay'), ticketId: t.id, method: oneOf(op.method, ['cash', 'card', 'transfer'], 'Unknown method'), amount: amt, date: txDate(op, now), by: user.id, ts: now };
      s.payments.push(p); audit(s, user, now, 'addPayment', `${t.code} ${amt}`); return { paymentId: p.id, balance: ticketBalance(s, t) };
    });
  },
};

export function applyOp(s, op, ctx) {
  const fn = Object.prototype.hasOwnProperty.call(OPS, op && op.type) ? OPS[op.type] : null;
  if (!fn) throw new UserError('Unknown action');
  return fn(s, op, ctx);
}

// ---------- reports ----------
export function monthReport(s, m) {
  const inM = (k) => monthOf(k) === m;
  const ts = s.tickets.filter((t) => inM(dayKey(t.createdAt)) && t.status !== 'cancelled');
  const pays = s.payments.filter((p) => inM(p.date));
  return { month: m, tickets: ts.length, booked: ts.reduce((x, t) => x + t.quote, 0), collected: pays.reduce((x, p) => x + p.amount, 0) };
}

// ---------- view ----------
export function view(s, user, now) {
  const today = dayKey(now), m0 = monthOf(today);
  const money = ['manager', 'reception', 'finance'].includes(user.role);
  const isTech = user.role === 'technician';
  const isQc = user.role === 'qc';
  const cOf = (id) => s.customers.find((c) => c.id === id);
  const tickets = s.tickets.map((t) => {
    const base = { ...t, customerName: cOf(t.customerId)?.name || '', warrantyEnds: warrantyEnds(t) };
    delete base.notes;
    if (isQc) { const { suggestedQuote, quote, ...rest } = base; return { ...rest, paid: 0, balance: 0 }; }
    if (isTech) { const { ...rest } = base; return { ...rest, paid: 0, balance: 0 }; }
    return { ...base, paid: ticketPaid(s, t), balance: ticketBalance(s, t) };
  }).sort((a, b) => b.createdAt - a.createdAt);
  const customers = s.customers.map((c) => {
    const ct = s.tickets.filter((t) => t.customerId === c.id && t.status !== 'cancelled');
    const base = { ...c, tickets: ct.length };
    if (money) { base.booked = ct.reduce((x, t) => x + t.quote, 0); base.paid = ct.reduce((x, t) => x + ticketPaid(s, t), 0); }
    return base;
  });
  const byMonth = []; for (let i = 11; i >= 0; i--) byMonth.push(monthReport(s, addMonths(m0, -i)));
  const active = s.tickets.filter((t) => isActive(t));
  const openBalances = money ? active.reduce((x, t) => x + ticketBalance(s, t), 0) : 0;
  const totals = {
    activeTickets: active.length,
    inRepair: active.filter((t) => t.status === 'repairing').length,
    qcQueue: active.filter((t) => t.status === 'qc').length,
    readyCount: active.filter((t) => t.status === 'ready').length,
    readyUnpaid: money ? active.filter((t) => t.status === 'ready' && ticketBalance(s, t) > 0).length : 0,
    quotePending: active.filter((t) => t.status === 'diagnosed').length,
    bookedThisMonth: byMonth[11].booked,
    collectedThisMonth: byMonth[11].collected,
    outstanding: openBalances,
  };
  const insights = [];
  for (const t of s.tickets) {
    const code = t.code, name = cOf(t.customerId)?.name || '';
    if (isActive(t)) {
      const stageDays = daysBetween(dayKey(t.stageAt), today);
      if (t.status === 'diagnosed' && stageDays >= QUOTE_PENDING_DAYS) insights.push({ kind: 'quote_pending', ticketId: t.id, code, name, days: stageDays });
      if (t.status === 'repairing' && stageDays >= REPAIR_STALE_DAYS) insights.push({ kind: 'repair_stale', ticketId: t.id, code, name, days: stageDays });
      if (t.status === 'qc') insights.push({ kind: 'qc_pending', ticketId: t.id, code, name, n: 1 });
      if (t.status === 'ready') {
        if (money && ticketBalance(s, t) > 0) insights.push({ kind: 'ready_unpaid', ticketId: t.id, code, amount: ticketBalance(s, t) });
        if (stageDays >= READY_STALE_DAYS) insights.push({ kind: 'ready_stale', ticketId: t.id, code, name, days: stageDays });
      }
    } else if (t.status === 'delivered' && t.warrantyDays > 0) {
      const left = daysBetween(today, warrantyEnds(t));
      if (left >= 0 && left <= WARRANTY_SOON_DAYS) insights.push({ kind: 'warranty_expiring', ticketId: t.id, code, name, days: left });
    } else if (t.status === 'cancelled' && money && ticketPaid(s, t) > 0) insights.push({ kind: 'refund_owed', ticketId: t.id, code, amount: ticketPaid(s, t) });
  }
  const perKind = DEVICE_KINDS.map((kd) => {
    const kt = s.tickets.filter((t) => t.deviceKind === kd && t.status !== 'cancelled');
    const base = { kind: kd, tickets: kt.length };
    if (money) { base.booked = kt.reduce((x, t) => x + t.quote, 0); base.collected = kt.reduce((x, t) => x + ticketPaid(s, t), 0); }
    return base;
  });
  const out = {
    me: { id: user.id, name: user.name, nameAr: user.nameAr, role: user.role }, today, now,
    customers, tickets,
    reports: { byMonth, totals, perKind },
    insights,
    audit: user.role === 'manager' ? s.audit.slice(0, 120) : [],
  };
  if (money) out.payments = s.payments.slice(-200).reverse().map((p) => { const t = getTicket(s, p.ticketId); return { ...p, code: t.code, customerName: cOf(t.customerId)?.name || '' }; });
  else out.payments = [];
  if (isTech) {
    out.tickets = tickets.filter((t) => ['received', 'diagnosed', 'repairing', 'qc'].includes(t.status) || daysBetween(dayKey(t.stageAt), today) <= 14);
    out.payments = [];
    out.reports.byMonth = out.reports.byMonth.map((r) => ({ month: r.month, tickets: r.tickets, booked: 0, collected: 0 }));
    out.reports.totals = { ...out.reports.totals, readyUnpaid: 0, bookedThisMonth: 0, collectedThisMonth: 0, outstanding: 0 };
    out.insights = out.insights.filter((i) => !['ready_unpaid', 'refund_owed'].includes(i.kind));
  }
  if (isQc) {
    out.tickets = tickets.filter((t) => ['qc', 'ready', 'repairing'].includes(t.status));
    out.customers = [];
    out.payments = [];
    out.reports = { byMonth: [], totals: { qcQueue: out.tickets.filter((t) => t.status === 'qc').length }, perKind: [] };
    out.insights = out.insights.filter((i) => i.kind === 'qc_pending');
  }
  return out;
}

// ---------- deterministic seed ----------
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function seed(now) {
  const rand = mulberry32(20261125);
  const today = dayKey(now);
  const users = DEMO_USERS.map((u) => ({ ...u }));
  const customers = [
    ['Amr Khalil', '01003331101'], ['Salma Nader', '01003331102'], ['Hossam Fathy', '01003331103'],
    ['Nour Adel', '01003331104'], ['Tamer Hussein', '01003331105'], ['Rana Magdy', '01003331106'],
    ['Kareem Samy', '01003331107'], ['Dalia Osman', '01003331108'], ['City Net Cafe', '01003331109'],
    ['Delta Pharma Office', '01003331110'],
  ].map(([name, phone], i) => ({ id: `cu${i + 1}`, name, phone, notes: '', createdAt: now - 400 * 864e5 }));
  const s = { v: 1, users, customers, tickets: [], payments: [], counters: { ticketNo: 0, t: 100, cu: 10, pt: 0 }, keys: [], audit: [] };
  const mkPays = (t, total, startAgo, endAgo) => {
    if (total <= 0) return;
    const n2 = total > 1500 ? 3 : total > 600 ? 2 : 1;
    let left = total;
    for (let i = 0; i < n2; i++) {
      const amt = i === n2 - 1 ? left : Math.round((total / n2) / 10) * 10;
      left -= amt;
      const ago = Math.round(startAgo + (endAgo - startAgo) * (i / Math.max(1, n2 - 1)) * (0.7 + rand() * 0.3));
      s.payments.push({ id: nextId(s, 'pay'), ticketId: t.id, method: ['cash', 'card', 'transfer'][Math.floor(rand() * 3)], amount: amt, date: addDays(today, -Math.max(0, ago)), by: 'u-finance', ts: now - ago * 864e5 });
    }
  };
  const DEV = {
    phone: ['iPhone 13', 'Samsung A54', 'Xiaomi Note 12', 'iPhone 11', 'Oppo Reno 8'],
    laptop: ['Dell Inspiron 15', 'HP Pavilion', 'Lenovo IdeaPad 3', 'MacBook Air 2020'],
    tablet: ['iPad 9', 'Samsung Tab A8'],
    watch: ['Apple Watch SE', 'Galaxy Watch 5'],
    console: ['PlayStation 5', 'Xbox Series S', 'Nintendo Switch'],
  };
  const ISSUES = ['Screen cracked', 'Battery drains fast', 'No power', 'Water damage', 'Charging port loose', 'Overheating', 'No display', 'Keyboard keys stuck', 'Camera not working', 'Software won\'t boot'];
  const PARTS = { 'Screen cracked': 'Display assembly', 'Battery drains fast': 'Battery', 'Charging port loose': 'Charging port', 'No power': 'Power IC', 'Water damage': 'Board cleaning', 'Overheating': 'Thermal paste + fan', 'No display': 'Display cable', 'Keyboard keys stuck': 'Keyboard', 'Camera not working': 'Camera module', "Software won't boot": 'SSD reimage' };
  const mkTicket = (id, ci, kind, dOff, quote, opts = {}) => {
    const { stage = 'delivered', paidPct = 1, createdAgo = null, warrantyDays = DEFAULT_WARRANTY_DAYS, parts = true } = opts;
    const di = Math.floor(rand() * DEV[kind].length), ii = Math.floor(rand() * ISSUES.length);
    const ago = createdAgo !== null ? createdAgo : Math.max(0, -dOff) + 6;
    const created = now - ago * 864e5;
    const label = DEV[kind][di], issue = ISSUES[ii];
    const t = { id, code: `SY-${String(++s.counters.ticketNo).padStart(4, '0')}`, customerId: customers[ci].id, deviceKind: kind, deviceLabel: label, issue, diagnosis: stage === 'received' ? '' : `${issue} confirmed; replace or rework the faulty part.`, suggestedQuote: stage === 'received' ? 0 : quote, quote: ['received', 'diagnosed'].includes(stage) && stage === 'received' ? 0 : quote, quoteApproved: !['received', 'diagnosed'].includes(stage), parts: [], status: stage, stageAt: now - Math.max(0, ago - 2) * 864e5, warrantyDays, deliveredAt: stage === 'delivered' ? now - Math.max(0, ago - 6) * 864e5 : null, notes: '', by: 'u-rec', createdAt: created };
    if (stage === 'diagnosed') t.quote = 0;
    if (parts && ['repairing', 'qc', 'ready', 'delivered'].includes(stage)) t.parts.push({ id: nextId(s, 'pt'), name: PARTS[issue], qty: 1 });
    s.tickets.push(t);
    if (t.quoteApproved) mkPays(t, Math.round(t.quote * paidPct), ago, Math.max(0, -dOff));
    return t;
  };
  // a year of delivered repairs, spread so every month collects
  const hist = [
    ['phone', 330, 900, 0], ['laptop', 315, 1800, 1], ['phone', 288, 650, 2], ['console', 272, 1200, 3],
    ['phone', 245, 750, 4], ['laptop', 230, 2200, 5], ['tablet', 203, 800, 6], ['phone', 188, 550, 7],
    ['watch', 163, 700, 0], ['phone', 146, 950, 1], ['laptop', 118, 1600, 8], ['phone', 103, 700, 9],
    ['console', 76, 1100, 2], ['phone', 60, 850, 3], ['tablet', 38, 900, 4], ['laptop', 24, 1900, 5],
  ];
  hist.forEach(([kind, dAgo, quote, ci], i) => mkTicket(`th${i}`, ci, kind, -dAgo, quote, { warrantyDays: 30 }));
  // live board
  mkTicket('t17', 6, 'phone', 0, 0, { createdAgo: 0, stage: 'received', parts: false });
  mkTicket('t18', 7, 'laptop', 0, 1400, { createdAgo: 4, stage: 'diagnosed' });
  mkTicket('t19', 8, 'laptop', 0, 2400, { createdAgo: 11, stage: 'repairing', paidPct: 0.5 });
  mkTicket('t20', 0, 'phone', 0, 750, { createdAgo: 5, stage: 'qc', paidPct: 1 });
  mkTicket('t21', 1, 'phone', 0, 600, { createdAgo: 3, stage: 'ready', paidPct: 0 });
  mkTicket('t22', 2, 'console', 0, 1300, { createdAgo: 9, stage: 'ready', paidPct: 1 });
  mkTicket('t23', 3, 'watch', -24, 800, { createdAgo: 30, stage: 'delivered', paidPct: 1, warrantyDays: 30 });
  mkTicket('t24', 4, 'phone', 0, 900, { createdAgo: 6, stage: 'cancelled', paidPct: 0.5, parts: false });
  audit(s, users[0], now, 'seed', 'Siyana demo shop loaded');
  return s;
}
