import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/logic.js';

const NOW = Date.UTC(2026, 10, 26, 12); // noon UTC, Nov 26 2026
const fresh = () => L.seed(NOW);
const u = (s, role) => s.users.find((x) => x.role === role);
const run = (s, role, op) => L.applyOp(s, op, { user: u(s, role), now: NOW });
const viewFor = (s, role) => L.view(s, u(s, role), NOW);
const k = () => 'testkey' + Math.random().toString(36).slice(2, 8);

test('seed is internally consistent', () => {
  const s = fresh();
  assert.equal(s.customers.length, 10);
  assert.equal(s.tickets.length, 24);
  for (const t of s.tickets) {
    assert.ok(s.customers.some((c) => c.id === t.customerId), t.id + ' customer');
    assert.ok(L.DEVICE_KINDS.includes(t.deviceKind), t.id + ' kind');
    if (t.quoteApproved) assert.ok(t.quote > 0, t.id + ' approved quote');
  }
  for (const t of s.tickets) {
    const paid = s.payments.filter((p) => p.ticketId === t.id).reduce((a, p) => a + p.amount, 0);
    assert.ok(paid <= t.quote, t.id + ' overpaid');
  }
  const v = viewFor(s, 'manager');
  assert.ok(v.reports.byMonth.every((m) => m.tickets + m.booked + m.collected > 0), 'empty month');
  assert.equal(v.reports.byMonth.length, 12);
  const kinds = new Set(v.insights.map((i) => i.kind));
  for (const kk of ['quote_pending', 'repair_stale', 'qc_pending', 'ready_unpaid', 'ready_stale', 'warranty_expiring', 'refund_owed']) assert.ok(kinds.has(kk), kk);
});

test('idempotency key replays as duplicate', () => {
  const s = fresh();
  const op = { type: 'addTicket', key: k(), customerId: 'cu1', deviceKind: 'phone', deviceLabel: 'iPhone 12', issue: 'Screen cracked' };
  const a = run(s, 'reception', op);
  const n = s.tickets.length;
  const b = run(s, 'reception', op);
  assert.equal(s.tickets.length, n);
  assert.equal(b.duplicate, true);
  assert.ok(a.ticketId);
  assert.throws(() => run(s, 'reception', { type: 'addTicket', key: 'abc', customerId: 'cu1', deviceKind: 'phone', deviceLabel: 'X phone', issue: 'Broken' }), /Bad request/);
});

test('full lifecycle: intake, diagnosis, approval, parts, QC, delivery', () => {
  const s = fresh();
  const r = run(s, 'reception', { type: 'addTicket', key: k(), customerId: 'cu1', deviceKind: 'phone', deviceLabel: 'Samsung S22', issue: 'No power' });
  const tid = r.ticketId;
  const tk = () => s.tickets.find((t) => t.id === tid);
  assert.equal(tk().code, 'SY-0025');
  assert.equal(tk().status, 'received');
  // reception cannot diagnose, technician cannot take a ticket
  assert.throws(() => run(s, 'reception', { type: 'addDiagnosis', ticketId: tid, diagnosis: 'Board fault', suggestedQuote: 500 }), /Not allowed/);
  assert.throws(() => run(s, 'technician', { type: 'addTicket', key: k(), customerId: 'cu1', deviceKind: 'phone', deviceLabel: 'X phone', issue: 'Broken' }), /Not allowed/);
  // payment before approval refused
  assert.throws(() => run(s, 'finance', { type: 'addPayment', key: k(), ticketId: tid, amount: 100, method: 'cash' }), /not approved/);
  run(s, 'technician', { type: 'addDiagnosis', ticketId: tid, diagnosis: 'Power IC shorted', suggestedQuote: 850 });
  assert.equal(tk().status, 'diagnosed');
  // no approval without diagnosis-stage, no repair before approval
  assert.throws(() => run(s, 'technician', { type: 'addDiagnosis', ticketId: tid, diagnosis: 'Again', suggestedQuote: 1 }), /received/);
  assert.throws(() => run(s, 'technician', { type: 'finishRepair', ticketId: tid }), /in repair/);
  run(s, 'reception', { type: 'approveQuote', ticketId: tid, quote: 900 });
  assert.equal(tk().status, 'repairing');
  assert.equal(tk().quote, 900);
  // parts only while repairing
  const pr = run(s, 'technician', { type: 'addPart', key: k(), ticketId: tid, name: 'Power IC', qty: 1 });
  assert.ok(pr.partId);
  assert.throws(() => run(s, 'reception', { type: 'addPart', key: k(), ticketId: tid, name: 'X', qty: 1 }), /Not allowed/);
  // QC gate: technician cannot pass QC, qc cannot deliver
  run(s, 'technician', { type: 'finishRepair', ticketId: tid });
  assert.equal(tk().status, 'qc');
  assert.throws(() => run(s, 'technician', { type: 'qcTicket', ticketId: tid, pass: true }), /Not allowed/);
  assert.throws(() => run(s, 'qc', { type: 'deliverTicket', ticketId: tid }), /Not allowed/);
  // fail sends it back to repair
  run(s, 'qc', { type: 'qcTicket', ticketId: tid, pass: false, note: 'Still no power' });
  assert.equal(tk().status, 'repairing');
  run(s, 'technician', { type: 'finishRepair', ticketId: tid });
  run(s, 'qc', { type: 'qcTicket', ticketId: tid, pass: true });
  assert.equal(tk().status, 'ready');
  // delivery blocked while balance open
  assert.throws(() => run(s, 'reception', { type: 'deliverTicket', ticketId: tid }), /balance/);
  run(s, 'finance', { type: 'addPayment', key: k(), ticketId: tid, amount: 900, method: 'card' });
  run(s, 'reception', { type: 'deliverTicket', ticketId: tid, warrantyDays: 90 });
  assert.equal(tk().status, 'delivered');
  assert.equal(tk().warrantyDays, 90);
  assert.ok(tk().deliveredAt);
});

test('payment rules: overpay, future date, roles, inactive tickets', () => {
  const s = fresh();
  assert.throws(() => run(s, 'finance', { type: 'addPayment', key: k(), ticketId: 't19', amount: 99999, method: 'card' }), /more than the balance/);
  assert.throws(() => run(s, 'finance', { type: 'addPayment', key: k(), ticketId: 't19', amount: 10, method: 'card', date: '2027-01-01' }), /future/);
  assert.throws(() => run(s, 'technician', { type: 'addPayment', key: k(), ticketId: 't19', amount: 10, method: 'cash' }), /Not allowed/);
  assert.throws(() => run(s, 'qc', { type: 'addPayment', key: k(), ticketId: 't19', amount: 10, method: 'cash' }), /Not allowed/);
  assert.throws(() => run(s, 'finance', { type: 'addPayment', key: k(), ticketId: 't24', amount: 10, method: 'card' }), /no longer active/);
  const r = run(s, 'reception', { type: 'addPayment', key: k(), ticketId: 't19', amount: 100, method: 'transfer' });
  assert.ok(r.paymentId);
  assert.ok(typeof r.balance === 'number');
});

test('cancel flags a refund; delivered tickets cannot cancel', () => {
  const s = fresh();
  assert.throws(() => run(s, 'reception', { type: 'cancelTicket', ticketId: 't18' }), /Not allowed/);
  run(s, 'manager', { type: 'cancelTicket', ticketId: 't18' });
  assert.equal(s.tickets.find((t) => t.id === 't18').status, 'cancelled');
  assert.throws(() => run(s, 'manager', { type: 'cancelTicket', ticketId: 't18' }), /already cancelled/);
  assert.throws(() => run(s, 'manager', { type: 'cancelTicket', ticketId: 't23' }), /delivered/);
  // refund owed appears for the seeded cancelled paid ticket
  const ri = viewFor(s, 'manager').insights.find((i) => i.kind === 'refund_owed' && i.ticketId === 't24');
  assert.equal(ri.amount, 450);
});

test('stage discipline: no skipping through the pipeline', () => {
  const s = fresh();
  const r = run(s, 'reception', { type: 'addTicket', key: k(), customerId: 'cu2', deviceKind: 'tablet', deviceLabel: 'iPad 9', issue: 'No display' });
  const tid = r.ticketId;
  assert.throws(() => run(s, 'reception', { type: 'approveQuote', ticketId: tid, quote: 500 }), /diagnosed/);
  assert.throws(() => run(s, 'qc', { type: 'qcTicket', ticketId: tid, pass: true }), /finished/);
  assert.throws(() => run(s, 'reception', { type: 'deliverTicket', ticketId: tid }), /ready/);
});

test('views: technician sees quotes not payments, qc sees no money, audit manager-only', () => {
  const s = fresh();
  const tv = viewFor(s, 'technician');
  assert.ok(tv.tickets.length > 0);
  for (const t of tv.tickets) { assert.ok(t.paid === 0 && t.balance === 0, 'tech paid/balance zeroed'); }
  assert.ok(tv.tickets.some((t) => t.quote > 0), 'tech sees approved quotes');
  assert.equal(tv.payments.length, 0);
  assert.ok(tv.reports.byMonth.every((m) => m.booked === 0 && m.collected === 0));
  assert.ok(!tv.insights.some((i) => i.kind === 'ready_unpaid' || i.kind === 'refund_owed'));
  const qv = viewFor(s, 'qc');
  for (const t of qv.tickets) { assert.ok(!('quote' in t) && !('suggestedQuote' in t) && t.paid === 0, 'qc money'); }
  assert.equal(qv.customers.length, 0);
  assert.equal(qv.payments.length, 0);
  assert.equal(qv.reports.byMonth.length, 0);
  assert.ok(qv.insights.every((i) => i.kind === 'qc_pending'));
  for (const c of viewFor(s, 'technician').customers) assert.ok(!('booked' in c) && !('paid' in c), 'tech customer money');
  const mv = viewFor(s, 'manager');
  assert.ok(mv.audit.length > 0);
  assert.equal(viewFor(s, 'finance').audit.length, 0);
  assert.ok(viewFor(s, 'reception').payments.length > 0);
});

test('customers are editable within roles', () => {
  const s = fresh();
  const c = run(s, 'reception', { type: 'addCustomer', key: k(), name: 'New Customer', phone: '01000000000' });
  assert.ok(c.customerId);
  run(s, 'manager', { type: 'updateCustomer', customerId: c.customerId, name: 'New Customer', phone: '01111111111', notes: 'VIP' });
  assert.equal(s.customers.find((x) => x.id === c.customerId).phone, '01111111111');
  assert.throws(() => run(s, 'qc', { type: 'addCustomer', key: k(), name: 'Nope' }), /Not allowed/);
  assert.throws(() => run(s, 'finance', { type: 'updateCustomer', customerId: c.customerId, name: 'Nope' }), /Not allowed/);
});

test('audit trail records ops', () => {
  const s = fresh();
  const before = s.audit.length;
  run(s, 'reception', { type: 'addPayment', key: k(), ticketId: 't19', amount: 50, method: 'cash' });
  assert.ok(s.audit.length > before);
  assert.equal(s.audit[0].action, 'addPayment');
});
