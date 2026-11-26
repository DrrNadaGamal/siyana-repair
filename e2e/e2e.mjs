// Browser and API checks against a running Siyana (local dev server or the live URL).
// Usage: node e2e/e2e.mjs http://localhost:3700   (needs Chrome at /usr/bin/google-chrome)
import puppeteer from 'puppeteer-core';
import * as L from '../public/logic.js';
const U = (process.argv[2] || 'http://localhost:3700').replace(/\/$/, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else fail++; console.log(c ? 'PASS' : 'FAIL', m); };
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
const errs = [];
async function newPage(w = 1280, h = 900) {
  const p = await (await b.createBrowserContext()).newPage(); await p.setViewport({ width: w, height: h });
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()));
  p.on('dialog', (d) => d.accept());
  return p;
}
async function login(p, pin, lang = 'en') {
  await p.goto(U + '/?lang=' + lang, { waitUntil: 'networkidle0' });
  await p.evaluate(() => localStorage.clear()); await p.goto(U + '/?lang=' + lang, { waitUntil: 'networkidle0' });
  await p.type('#pin', pin); await p.keyboard.press('Enter'); await p.waitForSelector('.top .nav', { timeout: 15000 }); await sleep(400);
}
const go = async (p, r) => { await p.evaluate((r) => (location.hash = '#/' + r), r); await sleep(450); };
const body = async (p) => { for (let i = 0; i < 4; i++) { try { return await p.evaluate(() => document.body.innerText); } catch { await sleep(600); } } return ''; };
const bare = /undefined|NaN|\[object/;
async function api(token, method, bodyObj, raw) {
  const r = await fetch(U + '/api/data', { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: raw ?? (bodyObj ? JSON.stringify(bodyObj) : undefined) });
  let j = null; try { j = await r.json(); } catch {} return { status: r.status, j };
}
const tokenFor = async (pin) => (await api(null, 'POST', { op: { type: 'login', pin } })).j.token;
const T = { manager: await tokenFor('1111'), reception: await tokenFor('2222'), finance: await tokenFor('3333'), technician: await tokenFor('4444'), qc: await tokenFor('5555') };
const post = (role, op) => api(T[role], 'POST', { op });
const view = async (role) => (await api(T[role], 'GET')).j;
await post('manager', { type: 'reset' });
let n = 0; const key = () => 'e2e-' + Date.now().toString(36) + '-' + ++n;
const today = L.dayKey(Date.now());

// ---------- API security ----------
ok((await api(null, 'GET')).status === 401, 'no token: 401');
ok((await api('garbage', 'GET')).status === 401, 'garbage token: 401');
const tv = T.reception.split('.'); const forged = Buffer.from('u-mgr.' + (Date.now() + 1e7)).toString('base64url') + '.' + tv[1];
ok((await api(forged, 'GET')).status === 401, 'forged token for another user: 401');
ok((await api(null, 'POST', { op: { type: 'login', pin: '9999' } })).status === 401, 'wrong PIN: 401');
ok((await api(null, 'POST', { op: { type: 'login', pin: ['1111'] } })).status === 401, 'array PIN: 401');
ok((await api(null, 'POST', { op: { type: 'login', pin: 1111 } })).status === 401, 'numeric PIN: 401');
ok((await api(null, 'POST', { op: { type: 'login', pin: { $ne: 1 } } })).status === 401, 'object PIN: 401');
ok((await api(T.manager, 'POST', null, '{not json')).status === 400, 'malformed JSON: 400');
ok((await post('manager', { type: 'nope' })).status === 400, 'unknown action: 400');
ok((await post('manager', { type: 'constructor' })).status === 400, 'prototype name as action: 400');
ok((await post('manager', { type: '__proto__' })).status === 400, '__proto__ as action: 400');
ok((await post('manager', { type: 'toString' })).status === 400, 'toString as action: 400');
ok((await post('manager', { type: 'addCustomer', name: 'x'.repeat(70000) })).status === 413, 'oversized body: 413');
ok((await api(T.manager, 'DELETE')).status === 405, 'DELETE: 405');
ok((await api(T.manager, 'PUT', { op: { type: 'reset' } })).status === 405, 'PUT: 405');
ok((await api(T.manager, 'PATCH', { op: { type: 'reset' } })).status === 405, 'PATCH: 405');
ok((await post('reception', { type: 'reset' })).status === 403, 'reception cannot reset: 403');
ok((await post('finance', { type: 'reset' })).status === 403, 'finance cannot reset: 403');
ok((await post('technician', { type: 'reset' })).status === 403, 'technician cannot reset: 403');
ok((await post('qc', { type: 'reset' })).status === 403, 'qc cannot reset: 403');
ok((await api(null, 'POST', { op: { type: 'reset' } })).status === 401, 'reset without token: 401');

// ---------- permission lanes (API) ----------
const v0 = await view('manager');
ok(v0.tickets.length === 24 && v0.tickets.every((t) => t.customerName), 'manager view: 24 tickets with names');
const newTicket = () => ({ type: 'addTicket', customerId: 'cu1', deviceKind: 'phone', deviceLabel: 'iPhone 13', issue: 'Screen broken', key: key() });
ok((await post('finance', newTicket())).status === 403, 'finance cannot open tickets: 403');
ok((await post('technician', newTicket())).status === 403, 'technician cannot open tickets: 403');
ok((await post('qc', newTicket())).status === 403, 'qc cannot open tickets: 403');
ok((await post('technician', { type: 'approveQuote', ticketId: 't1', quote: 100 })).status === 403, 'technician cannot approve quotes: 403');
ok((await post('finance', { type: 'approveQuote', ticketId: 't1', quote: 100 })).status === 403, 'finance cannot approve quotes: 403');
ok((await post('qc', { type: 'approveQuote', ticketId: 't1', quote: 100 })).status === 403, 'qc cannot approve quotes: 403');
ok((await post('reception', { type: 'addDiagnosis', ticketId: 't1', diagnosis: 'x', suggestedQuote: 1 })).status === 403, 'reception cannot diagnose: 403');
ok((await post('finance', { type: 'addDiagnosis', ticketId: 't1', diagnosis: 'x', suggestedQuote: 1 })).status === 403, 'finance cannot diagnose: 403');
ok((await post('reception', { type: 'qcTicket', ticketId: 't1', pass: true })).status === 403, 'reception cannot run QC: 403');
ok((await post('finance', { type: 'qcTicket', ticketId: 't1', pass: true })).status === 403, 'finance cannot run QC: 403');
ok((await post('technician', { type: 'qcTicket', ticketId: 't1', pass: true })).status === 403, 'technician cannot run QC: 403');
ok((await post('technician', { type: 'addPayment', ticketId: 't1', amount: 10, method: 'cash', key: key() })).status === 403, 'technician cannot add payments: 403');
ok((await post('qc', { type: 'addPayment', ticketId: 't1', amount: 10, method: 'cash', key: key() })).status === 403, 'qc cannot add payments: 403');
ok((await post('technician', { type: 'deliverTicket', ticketId: 't1' })).status === 403, 'technician cannot deliver: 403');
ok((await post('reception', { type: 'cancelTicket', ticketId: 't1' })).status === 403, 'reception cannot cancel: 403');
ok((await post('finance', { type: 'cancelTicket', ticketId: 't1' })).status === 403, 'finance cannot cancel: 403');
ok((await post('qc', { type: 'cancelTicket', ticketId: 't1' })).status === 403, 'qc cannot cancel: 403');

// ---------- views: money and scope per role ----------
const vt = await view('technician');
ok(vt.tickets.length > 0 && vt.tickets.every((t) => t.paid === 0 && t.balance === 0), 'technician: paid and balance zeroed');
ok(vt.payments.length === 0, 'technician: no payments list');
ok(vt.reports.byMonth.every((m) => m.booked === 0 && m.collected === 0) && vt.reports.totals.outstanding === 0, 'technician: money totals zeroed');
ok(!vt.insights.some((i) => i.kind === 'ready_unpaid' || i.kind === 'refund_owed'), 'technician: no money insights');
ok(vt.audit.length === 0, 'technician: no audit log');
const vq = await view('qc');
ok(vq.tickets.length > 0 && vq.tickets.every((t) => ['qc', 'ready', 'repairing'].includes(t.status)), 'qc: only qc/ready/repairing tickets');
ok(vq.tickets.every((t) => t.quote === undefined && t.suggestedQuote === undefined), 'qc: no quote fields at all');
ok(vq.customers.length === 0 && vq.payments.length === 0, 'qc: no customers or payments');
ok(vq.reports.byMonth.length === 0 && vq.insights.every((i) => i.kind === 'qc_pending'), 'qc: counts-only reports, qc insights only');
ok(vq.audit.length === 0, 'qc: no audit log');
const vf = await view('finance');
ok(JSON.stringify(vf.tickets).includes('"quote"'), 'finance: sees quotes');
ok(vf.audit.length === 0, 'finance: no audit log');
ok(vf.payments.length > 0 && vf.payments.every((p) => p.code && p.customerName), 'finance: payments carry ticket codes and customer names');
ok((await view('manager')).audit.length > 0, 'manager: sees audit log');

// ---------- ticket lifecycle over the API ----------
const nb = (await post('reception', newTicket())).j.result;
ok(nb && nb.ticketId && nb.code === 'SY-0025', 'reception opens a ticket');
ok((await view('manager')).tickets.find((t) => t.id === nb.ticketId).status === 'received', 'new ticket is received');
ok((await post('finance', { type: 'addPayment', ticketId: nb.ticketId, amount: 10, method: 'cash', key: key() })).status === 400, 'payment before quote approval refused');
ok((await post('technician', { type: 'finishRepair', ticketId: nb.ticketId })).status === 400, 'finish refused before repair');
ok((await post('reception', { type: 'approveQuote', ticketId: nb.ticketId, quote: 500 })).status === 400, 'approval refused before diagnosis');
ok((await post('reception', { type: 'addTicket', customerId: 'cu1', deviceKind: 'fridge', deviceLabel: 'iPhone 13', issue: 'Screen broken', key: key() })).status === 400, 'unknown device kind refused');
ok((await post('reception', { type: 'addTicket', customerId: 'nope', deviceKind: 'phone', deviceLabel: 'iPhone 13', issue: 'Screen broken', key: key() })).status === 400, 'unknown customer refused');
ok((await post('reception', { type: 'addTicket', customerId: 'cu1', deviceKind: 'phone', deviceLabel: 'x', issue: 'Screen broken', key: key() })).status === 400, 'short device label refused');
ok((await post('technician', { type: 'addDiagnosis', ticketId: nb.ticketId, diagnosis: 'Display assembly cracked', suggestedQuote: 1200 })).status === 200, 'technician diagnoses');
ok((await view('manager')).tickets.find((t) => t.id === nb.ticketId).status === 'diagnosed', 'ticket now diagnosed');
ok((await post('reception', { type: 'approveQuote', ticketId: nb.ticketId, quote: 1500 })).status === 200, 'reception approves the quote');
ok((await view('manager')).tickets.find((t) => t.id === nb.ticketId).status === 'repairing', 'approved ticket goes to repair');
ok((await post('technician', { type: 'addPart', ticketId: nb.ticketId, name: 'Display assembly', qty: 1, key: key() })).status === 200, 'technician adds a part');
ok((await post('qc', { type: 'qcTicket', ticketId: nb.ticketId, pass: true })).status === 400, 'QC refused while still repairing');
ok((await post('technician', { type: 'finishRepair', ticketId: nb.ticketId })).status === 200, 'technician finishes the repair');
ok((await post('qc', { type: 'qcTicket', ticketId: nb.ticketId, pass: false, note: 'Touch not responding' })).status === 200, 'qc fails the check');
ok((await view('manager')).tickets.find((t) => t.id === nb.ticketId).status === 'repairing', 'failed QC returns to repair');
await post('technician', { type: 'finishRepair', ticketId: nb.ticketId });
ok((await post('qc', { type: 'qcTicket', ticketId: nb.ticketId, pass: true })).status === 200, 'qc passes the recheck');
ok((await view('manager')).tickets.find((t) => t.id === nb.ticketId).status === 'ready', 'passed QC means ready');
ok((await post('reception', { type: 'deliverTicket', ticketId: nb.ticketId })).status === 400, 'handover refused while balance open');
ok((await post('finance', { type: 'addPayment', ticketId: nb.ticketId, amount: 1600, method: 'card', key: key() })).status === 400, 'payment above balance refused');
ok((await post('finance', { type: 'addPayment', ticketId: nb.ticketId, amount: 10, method: 'cheque', key: key() })).status === 400, 'unknown method refused');
ok((await post('finance', { type: 'addPayment', ticketId: nb.ticketId, amount: 10, method: 'cash', date: L.addDays(today, 1), key: key() })).status === 400, 'future payment refused');
const payr = (await post('finance', { type: 'addPayment', ticketId: nb.ticketId, amount: 1500, method: 'card', key: key() })).j.result;
ok(payr && payr.balance === 0, 'full payment closes the balance');
ok((await post('reception', { type: 'deliverTicket', ticketId: nb.ticketId })).status === 200, 'reception hands over a paid ticket');
const del = (await view('manager')).tickets.find((t) => t.id === nb.ticketId);
ok(del.status === 'delivered' && del.deliveredAt && del.warrantyEnds, 'delivered ticket has handover date and warranty');
ok((await post('technician', { type: 'finishRepair', ticketId: nb.ticketId })).status === 400, 'delivered ticket is closed');
ok((await post('manager', { type: 'cancelTicket', ticketId: nb.ticketId })).status === 400, 'delivered ticket cannot be cancelled');
// cancel flow with refund insight
const c1 = (await post('reception', newTicket())).j.result;
await post('technician', { type: 'addDiagnosis', ticketId: c1.ticketId, diagnosis: 'Battery swollen', suggestedQuote: 800 });
await post('reception', { type: 'approveQuote', ticketId: c1.ticketId, quote: 800 });
await post('reception', { type: 'addPayment', ticketId: c1.ticketId, amount: 300, method: 'cash', key: key() });
ok((await post('manager', { type: 'cancelTicket', ticketId: c1.ticketId })).status === 200, 'manager cancels a paid ticket');
ok((await view('manager')).insights.some((i) => i.kind === 'refund_owed' && i.ticketId === c1.ticketId && i.amount === 300), 'refund insight shows the paid amount');
ok((await post('reception', { type: 'addPayment', ticketId: c1.ticketId, amount: 10, method: 'cash', key: key() })).status === 400, 'cancelled ticket takes no payments');
const idem = newTicket(); idem.key = 'e2e-idem-fixed-key';
const i1 = await post('reception', idem); const i2 = await post('reception', idem);
ok(i1.status === 200 && i2.status === 200 && i2.j.result.duplicate === true, 'idempotency key replays as duplicate');
ok((await post('reception', { ...newTicket(), key: 'abc' })).status === 400, 'short idempotency key: 400');

// ---------- browser: login and role lanes ----------
const p = await newPage();
await p.goto(U + '/', { waitUntil: 'networkidle0' });
ok((await body(p)).includes('1111'), 'sign-in lists demo roles with PINs');
ok((await p.$('#pin')) !== null, 'PIN input present');
await login(p, '1111');
let tx = await body(p);
ok(/manager|مدير/i.test(tx), 'manager lands on dashboard');
ok(!bare.test(tx), 'dashboard: no undefined/NaN');
await go(p, 'tickets'); tx = await body(p);
ok(tx.includes('SY-'), 'tickets show ticket codes');
ok(!bare.test(tx), 'tickets: no undefined/NaN');
await go(p, 'customers'); tx = await body(p);
ok(!bare.test(tx), 'customers: no undefined/NaN');
await go(p, 'payments'); tx = await body(p);
ok(/EGP|ج/.test(tx), 'payments page shows money');
await go(p, 'reports'); tx = await body(p);
ok(/2026|٢٠٢٦/.test(tx), 'reports show months');
await go(p, 'audit'); tx = await body(p);
ok(/addTicket|addPayment|reset/.test(tx), 'audit log records actions');

// reception opens a ticket through the UI
await go(p, 'tickets');
await p.evaluate(() => [...document.querySelectorAll('[data-act]')].find((x) => x.dataset.act === 'ticket-new').click());
await sleep(400);
ok((await p.$('.modal')) !== null, 'ticket modal opens');
await p.select('#f-kind', 'laptop'); await p.type('#f-device', 'MacBook Air'); await p.type('#f-issue', 'No power');
await p.evaluate(() => document.querySelector('.modal [data-act="ticket-save"]').click());
await sleep(700);
tx = await body(p);
ok(tx.includes('SY-'), 'ticket saved and listed');
ok(!bare.test(tx), 'ticket saved without artifacts');

// reception lane
const pa = await newPage(); await login(pa, '2222');
ok(!/Audit|التدقيق/.test(await pa.evaluate(() => document.querySelector('.nav').innerText)), 'reception nav has no audit');
ok(!/Reports|التقارير/.test(await pa.evaluate(() => document.querySelector('.nav').innerText)), 'reception nav has no reports');
tx = await body(pa);
ok(/EGP|ج/.test(tx), 'reception sees money on dashboard');

// finance lane
const pf = await newPage(); await login(pf, '3333');
await go(pf, 'payments'); tx = await body(pf);
ok(/Cash|Card|Transfer|نقد|بطاقة|تحويل/.test(tx), 'finance sees payment methods');
await pf.evaluate(() => [...document.querySelectorAll('[data-act]')].find((x) => x.dataset.act === 't-pay').click());
await sleep(400);
ok((await pf.$('#f-method')) !== null, 'payment modal has a method select');
await pf.select('#f-method', 'transfer');
await pf.evaluate(() => document.querySelector('.modal [data-act="pay-save"]').click());
await sleep(700);
ok(!bare.test(await body(pf)), 'payment saved without artifacts');
await go(pf, 'customers'); await sleep(300);
ok(!(await pf.evaluate(() => location.hash)).includes('customers'), 'finance redirected away from customers');

// technician lane
const pd = await newPage(); await login(pd, '4444');
tx = await body(pd);
ok(!/EGP|ج\.م/.test(tx), 'technician dashboard has no money');
await go(pd, 'tickets'); tx = await body(pd);
ok(tx.includes('SY-'), 'technician sees tickets');
ok(!/EGP|ج\.م/.test(tx), 'technician tickets have no money');
await go(pd, 'payments'); await sleep(300);
ok(!(await pd.evaluate(() => location.hash)).includes('payments'), 'technician redirected away from payments');

// qc lane
const pl = await newPage(); await login(pl, '5555');
tx = await body(pl);
ok(!/EGP|ج\.م/.test(tx), 'qc dashboard has no money');
await go(pl, 'tickets'); tx = await body(pl);
ok(tx.includes('SY-'), 'qc sees the QC queue');
ok(!/EGP|ج\.م/.test(tx), 'qc tickets have no money');
ok(await pl.evaluate(() => [...document.querySelectorAll('.pill')].every((x) => !/Delivered|مسلمة/.test(x.innerText))), 'qc sees no delivered tickets');
await go(pl, 'payments'); await sleep(300);
ok(!(await pl.evaluate(() => location.hash)).includes('payments'), 'qc redirected away from payments');

// XSS hygiene
await post('manager', { type: 'addCustomer', name: '<img src=x onerror=alert(1)> Hacker', phone: '0100', key: key() });
const px = await newPage(); await login(px, '1111'); await go(px, 'customers');
const xtx = await px.evaluate(() => document.body.innerHTML);
ok(!xtx.includes('<img src=x onerror'), 'customer name is escaped in the DOM');

// Arabic RTL
const pr = await newPage(); await login(pr, '1111', 'ar');
ok((await pr.evaluate(() => document.documentElement.dir)) === 'rtl', 'arabic renders RTL');
ok((await body(pr)).includes('التذاكر'), 'arabic nav translated');
await go(pr, 'tickets');
ok(!bare.test(await body(pr)), 'arabic tickets: no undefined/NaN');

// mobile width
const pm = await newPage(390, 844); await login(pm, '1111');
ok((await pm.evaluate(() => document.documentElement.scrollWidth)) <= 390 + 2, 'no horizontal scroll at 390px');
await go(pm, 'reports');
ok((await pm.evaluate(() => document.documentElement.scrollWidth)) <= 390 + 2, 'reports fit 390px');

ok(errs.length === 0, 'zero page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));

await post('manager', { type: 'reset' });
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
