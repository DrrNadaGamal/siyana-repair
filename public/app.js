// Siyana single-page app. Every action goes to /api/data; the server is the authority.
import * as L from './logic.js';
import { STR, SRV } from './i18n.js';

const LS = { get: (k, d) => { try { const v = localStorage.getItem('sy-' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => localStorage.setItem('sy-' + k, JSON.stringify(v)), del: (k) => localStorage.removeItem('sy-' + k) };
const S = { lang: new URLSearchParams(location.search).get('lang') || LS.get('lang', 'en'), token: LS.get('token', null), me: LS.get('me', null), data: null, busy: false, modal: null, filter: 'active' };
const ar = () => S.lang === 'ar';
const t = (k) => (STR[S.lang] && STR[S.lang][k]) ?? STR.en[k] ?? k;
const srvErr = (m) => { const map = SRV[S.lang]; if (map && m) for (const [re, ar2] of map) { const x = m.match(re); if (x) return ar2.replace('$1', x[1] || ''); } return m || ''; };
const nf = (n, d = 0) => Number(n).toLocaleString(ar() ? 'ar-EG' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const egp = (n) => `${nf(n)} ${t('cur')}`;
const dF = (k) => k ? new Date(k + 'T12:00:00Z').toLocaleDateString(ar() ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short' }) : '';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (id) => document.querySelector(id);
const D = () => S.data;
const role = () => S.me?.role;
const nm = (o) => (ar() && o?.nameAr ? o.nameAr : o?.name) || '';

const NAV = {
  manager: ['dashboard', 'tickets', 'customers', 'payments', 'reports', 'audit'],
  reception: ['dashboard', 'tickets', 'customers', 'payments'],
  finance: ['dashboard', 'tickets', 'payments', 'reports'],
  technician: ['dashboard', 'tickets'],
  qc: ['dashboard', 'tickets'],
};
const route = () => {
  const r = (location.hash.replace(/^#\//, '') || '').split('?')[0];
  if (!S.token || !S.me) return 'login';
  const allowed = NAV[role()] || [];
  return allowed.includes(r) ? r : allowed[0];
};
const isMoney = () => ['manager', 'reception', 'finance'].includes(role());
const canFront = () => ['manager', 'reception'].includes(role());
const canTech = () => ['manager', 'technician'].includes(role());
const canQc = () => ['manager', 'qc'].includes(role());
const canPay = () => ['manager', 'reception', 'finance'].includes(role());

// ---------- api ----------
async function api(method, op) {
  let r;
  try { r = await fetch('/api/data', { method, headers: { 'content-type': 'application/json', ...(S.token ? { authorization: 'Bearer ' + S.token } : {}) }, body: op ? JSON.stringify({ op }) : undefined }); }
  catch { throw new Error('Network error'); }
  const j = await r.json().catch(() => null);
  if (r.status === 401 && !(op && op.type === 'login')) { logout(false); throw new Error(srvErr('Sign in again')); }
  if (!r.ok) { const e = new Error(srvErr(j?.error) || 'Server error'); e.status = r.status; throw e; }
  return j;
}
async function refresh() { S.data = await api('GET'); }
async function doOp(op, msg) {
  if (S.busy) return null;
  S.busy = true;
  try { const j = await api('POST', op); S.data = j; if (msg) toast(msg); return j.result || {}; }
  catch (e) { toast(e.message, true); return null; } finally { S.busy = false; }
}
function toast(msg, bad) {
  const el = $('#toast'); el.innerHTML = `<div class="${bad ? 'err' : ''}">${esc(msg)}</div>`;
  clearTimeout(toast._t); toast._t = setTimeout(() => (el.innerHTML = ''), 4500);
}
function logout(reload = true) {
  LS.del('token'); LS.del('me'); S.token = null; S.me = null; S.data = null; S.modal = null;
  if (reload) { location.hash = '#/'; render(); }
}

// ---------- small views ----------
const pill = (txt, cls = '') => `<span class="pill ${cls}">${esc(txt)}</span>`;
const sel = (id, list, cur, extra = '') => `<select id="${id}" ${extra}>${list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const field = (id, label, inner) => `<div class="f"><label for="${id}">${esc(label)}</label>${inner}</div>`;
const inp = (id, label, v = '', attrs = '') => field(id, label, `<input id="${id}" value="${esc(v)}" ${attrs}>`);
const val = (id) => $(id)?.value?.trim() ?? '';
const num = (id) => (val(id) === '' ? NaN : Number(val(id)));
const tbl = (head, rows, empty) => `<div class="tw"><table><thead><tr>${head.map((h) => `<th${h[1] ? ' class="num"' : ''}>${esc(Array.isArray(h) ? h[0] : h)}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${head.length}" class="empty">${esc(empty || t('noRows'))}</td></tr>`}</tbody></table></div>`;
const modalBg = (inner, wide) => `<div class="modal-bg" data-act="bg"><div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${inner}</div></div>`;
const mhead = (title) => `<div class="mhead"><h3>${esc(title)}</h3><button class="btn sm ghost2" data-act="bg" aria-label="Close">✕</button></div>`;

const LOGO = `<svg viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="12" fill="rgba(255,255,255,.12)"/><rect x="15" y="15" width="18" height="18" rx="3" fill="none" stroke="#b79ae0" stroke-width="3"/><path d="M20 8v5M28 8v5M20 35v5M28 35v5M8 20h5M8 28h5M35 20h5M35 28h5" stroke="#b79ae0" stroke-width="3" stroke-linecap="round"/></svg>`;
function shell(inner) {
  const tt = D().reports.totals;
  const nav = NAV[role()].map((r) => `<a href="#/${r}" class="${route() === r ? 'on' : ''}">${esc(t('nav.' + r))}${r === 'tickets' && tt.qcQueue ? ` <b class="dot">${tt.qcQueue}</b>` : ''}</a>`).join('');
  return `<div class="top"><a class="brand" href="#/${NAV[role()][0]}">${LOGO}<span>Siyana<small>${esc(t('app.tag'))}</small></span></a>
    <nav class="nav">${nav}</nav><div class="tools"><span class="pill">${esc(t('role.' + role()))} · ${esc(nm(S.me))}</span>
    <button class="btn ghost sm" data-act="lang">${ar() ? 'English' : 'العربية'}</button><button class="btn ghost sm" data-act="logout">${esc(t('signin.out'))}</button></div></div><main>${inner}</main>${modalHtml()}`;
}
function loginPage() {
  return `<main class="login"><div class="card login-card"><div class="brand big">${LOGO}<span>Siyana<small>${esc(t('app.tag'))}</small></span></div>
    <h1>${esc(t('signin.title'))}</h1><p class="muted">${esc(t('signin.pick'))}</p>
    <div class="demo-users">${L.DEMO_USERS.map((u) => `<button class="btn" data-act="pin" data-pin="${u.pin}"><span>${esc(ar() ? u.labelAr : u.label)}</span><b>${u.pin}</b></button>`).join('')}</div>
    <div class="f"><label for="pin">${esc(t('signin.pin'))}</label><input id="pin" class="big" inputmode="numeric" autocomplete="off" maxlength="4" placeholder="••••"></div>
    <button class="btn pri big" data-act="login" style="width:100%">${esc(t('signin.go'))}</button>
    <div class="row" style="margin-top:.4rem"><button class="btn sm" data-act="lang">${ar() ? 'English' : 'العربية'}</button></div></div></main>`;
}

// ---------- insights ----------
function insightText(i) {
  if (i.kind === 'quote_pending' || i.kind === 'repair_stale' || i.kind === 'ready_stale' || i.kind === 'warranty_expiring') return esc(i.code) + ' · ' + esc(i.name || '') + ': ' + t('ins.' + i.kind).replace('{n}', nf(i.days));
  if (i.kind === 'qc_pending') return esc(i.code) + ' · ' + esc(i.name || '') + ': ' + t('ins.qc_pending');
  if (i.kind === 'ready_unpaid' || i.kind === 'refund_owed') return esc(i.code) + ': ' + t('ins.' + i.kind).replace('{a}', egp(i.amount));
  return i.kind;
}
const INS_PILL = {
  quote_pending: ['nav.tickets', 'warn'], repair_stale: ['nav.tickets', 'off'], qc_pending: ['nav.tickets', 'ice'],
  ready_unpaid: ['nav.payments', 'off'], ready_stale: ['nav.tickets', 'off'], warranty_expiring: ['nav.tickets', 'ice'], refund_owed: ['nav.payments', 'bad'],
};
const insPill = (k) => { const [label, cls] = INS_PILL[k] || ['nav.dashboard', '']; return pill(t(label), cls); };

// ---------- dashboard ----------
const kpi = (n, l, s = '', cls = '') => `<div class="card kpi ${cls}"><div class="n">${esc(n)}</div><div class="l">${esc(l)}</div>${s ? `<div class="s">${esc(s)}</div>` : ''}</div>`;
const STAGE_PILL = { received: 'warn', diagnosed: 'ice', repairing: 'ice', qc: 'off', ready: 'on', delivered: '', cancelled: 'off' };
function pgDashboard() {
  const d = D(), tt = d.reports.totals;
  const board = d.tickets.filter((tk) => !['delivered', 'cancelled'].includes(tk.status)).slice(0, 8);
  let kpis;
  if (role() === 'qc') kpis = [kpi(nf(tt.qcQueue || 0), t('k.qcQueue'), '', tt.qcQueue ? 'warn' : '')];
  else {
    kpis = [`${kpi(nf(tt.activeTickets), t('k.activeTickets'))}${kpi(nf(tt.inRepair), t('k.inRepair'))}${kpi(nf(tt.qcQueue), t('k.qcQueue'), '', tt.qcQueue ? 'warn' : '')}${kpi(nf(tt.readyCount), t('k.readyCount'))}${kpi(nf(tt.readyUnpaid), t('k.readyUnpaid'), '', tt.readyUnpaid ? 'warn' : '')}${kpi(nf(tt.quotePending), t('k.quotePending'), '', tt.quotePending ? 'warn' : '')}`];
    if (isMoney()) kpis.push(kpi(egp(tt.bookedThisMonth), t('k.booked')) + kpi(egp(tt.collectedThisMonth), t('k.collected')) + kpi(egp(tt.outstanding), t('k.outstanding'), '', tt.outstanding ? 'warn' : ''));
  }
  return `<div class="bar"><h1>${esc(t('nav.dashboard'))}</h1></div>
  <div class="grid kpis">${kpis.join('')}</div>
  <div class="grid two" style="margin-top:1rem">
  <section class="card"><h2>${esc(t('dash.active'))}</h2>${board.map((tk) => `<div class="mrow"><div><b>${esc(tk.code)}</b> <span class="small muted">${esc(tk.customerName)} · ${esc(tk.deviceLabel)}</span></div><span class="small">${pill(t('st.' + tk.status), STAGE_PILL[tk.status])}</span></div>`).join('') || `<p class="empty">${esc(t('noRows'))}</p>`}</section>
  <section class="card"><h2>${esc(t('insights'))}</h2>${d.insights.length ? d.insights.map((i) => `<div class="att-row"><span>${insPill(i.kind)} ${insightText(i)}</span></div>`).join('') : `<p class="empty">${esc(t('none'))}</p>`}</section></div>`;
}

// ---------- tickets ----------
function pgTickets() {
  const d = D();
  const FILTERS = ['active', 'ready', 'delivered', 'cancelled', 'all'];
  let ts = d.tickets;
  if (S.filter === 'active') ts = ts.filter((x) => !['delivered', 'cancelled'].includes(x.status));
  else if (['ready', 'delivered', 'cancelled'].includes(S.filter)) ts = ts.filter((x) => x.status === S.filter);
  ts = ts.slice(0, 50);
  const head = [[t('th.code')], [t('th.customer')], [t('th.device')], [t('th.issue')]];
  if (isMoney()) head.push([t('th.quote'), 1], [t('th.paid'), 1], [t('th.outstanding'), 1]);
  head.push([t('th.status')], [t('th.actions')]);
  const rows = ts.map((tk) => {
    let cells = `<td><b>${esc(tk.code)}</b></td><td>${esc(tk.customerName)}</td><td>${esc(tk.deviceLabel)}<br><span class="small muted">${esc(t('ek.' + tk.deviceKind))}</span></td><td class="small">${esc(tk.issue)}${tk.parts.length ? `<br><span class="muted">${tk.parts.map((p) => esc(p.name) + ' ×' + nf(p.qty)).join(', ')}</span>` : ''}</td>`;
    if (isMoney()) cells += `<td class="num">${tk.quote ? egp(tk.quote) : '—'}</td><td class="num">${egp(tk.paid)}</td><td class="num">${tk.balance ? `<b style="color:var(--bad)">${egp(tk.balance)}</b>` : egp(0)}</td>`;
    cells += `<td>${pill(t('st.' + tk.status), STAGE_PILL[tk.status])}${tk.status === 'delivered' && tk.warrantyEnds ? `<br><span class="small muted">${esc(t('th.warranty'))} ${esc(dF(tk.warrantyEnds))}</span>` : ''}</td>`;
    cells += `<td class="rowact">${ticketActions(tk)}</td>`;
    return `<tr>${cells}</tr>`;
  });
  return `<div class="bar"><h1>${esc(t('nav.tickets'))}</h1><div class="bar-act">${FILTERS.map((f) => `<button class="chip ${S.filter === f ? 'on' : ''}" data-act="tfilter" data-v="${f}">${esc(t('ev.f' + f.charAt(0).toUpperCase() + f.slice(1)))}</button>`).join('')}${canFront() ? `<button class="btn pri sm" data-act="ticket-new">${esc(t('ev.new'))}</button>` : ''}</div></div>
  ${tbl(head, rows)}`;
}
function ticketActions(tk) {
  const b = (act, label, extra = '') => `<button class="btn sm ghost2" data-act="${act}" data-id="${tk.id}" ${extra}>${esc(label)}</button>`;
  const out = [];
  if (['delivered', 'cancelled'].includes(tk.status)) return '';
  if (tk.status === 'received' && canTech()) out.push(b('t-diagnose', t('act.diagnose')));
  if (tk.status === 'diagnosed' && canFront()) out.push(b('t-approve', t('act.approve')));
  if (tk.status === 'repairing' && canTech()) { out.push(b('t-part', t('act.addPart'))); out.push(b('t-finish', t('act.finish'))); }
  if (tk.status === 'qc' && canQc()) { out.push(b('t-qcpass', t('act.qcPass'))); out.push(b('t-qcfail', t('act.qcFail'))); }
  if (tk.status === 'ready' && canFront()) out.push(b('t-deliver', t('act.deliver')));
  if (canPay() && tk.quoteApproved) out.push(b('t-pay', t('act.pay')));
  if (role() === 'manager') out.push(b('t-cancel', t('act.cancel')));
  return out.join('');
}

// ---------- customers ----------
function pgCustomers() {
  const d = D();
  const rows = d.customers.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.phone)}</td><td class="num">${nf(c.tickets)}</td>${isMoney() ? `<td class="num">${egp(c.booked)}</td><td class="num">${egp(c.paid)}</td>` : ''}<td class="rowact">${canFront() ? `<button class="btn sm ghost2" data-act="cu-edit" data-id="${c.id}">${esc(t('btn.edit'))}</button>` : ''}</td></tr>`);
  return `<div class="bar"><h1>${esc(t('nav.customers'))}</h1>${canFront() ? `<div class="bar-act"><button class="btn pri sm" data-act="customer-new">${esc(t('cl.newCustomer'))}</button></div>` : ''}</div>
  ${tbl([[t('th.name')], [t('th.phone')], [t('th.tickets'), 1], ...(isMoney() ? [[t('th.booked'), 1], [t('th.paid'), 1]] : []), ['']], rows)}`;
}

// ---------- payments ----------
const PAY_METHODS = ['card', 'cash', 'transfer'];
function pgPayments() {
  const d = D();
  const rows = d.payments.slice(0, 40).map((p) => `<tr><td>${esc(dF(p.date))}</td><td><b>${esc(p.code)}</b></td><td>${esc(p.customerName)}</td><td>${esc(t('pay.' + p.method))}</td><td class="num">${egp(p.amount)}</td></tr>`);
  const due = d.tickets.filter((tk) => !['delivered', 'cancelled'].includes(tk.status) && tk.quoteApproved).sort((a, b) => b.balance - a.balance).slice(0, 12);
  const dueRows = due.map((tk) => `<tr><td><b>${esc(tk.code)}</b></td><td>${esc(tk.customerName)}</td><td>${esc(tk.deviceLabel)}</td><td class="num">${tk.balance > 0 ? `<b style="color:var(--bad)">${egp(tk.balance)}</b>` : egp(0)}</td><td class="rowact">${tk.balance > 0 && canPay() ? `<button class="btn sm ghost2" data-act="t-pay" data-id="${tk.id}">${esc(t('act.pay'))}</button>` : ''}</td></tr>`);
  return `<div class="bar"><h1>${esc(t('nav.payments'))}</h1></div>
  <section class="card"><h2>${esc(t('pay.due'))}</h2>${tbl([[t('th.code')], [t('th.customer')], [t('th.device')], [t('th.outstanding'), 1], ['']], dueRows)}</section>
  <section class="card" style="margin-top:1rem"><h2>${esc(t('pay.recent'))}</h2>${tbl([[t('th.date')], [t('th.code')], [t('th.customer')], [t('th.method')], [t('th.amount'), 1]], rows)}</section>`;
}

// ---------- reports ----------
function bars(vals) { const mx = Math.max(1, ...vals); return vals.map((v) => `<span class="bar-v" title="${nf(v)}" style="height:${Math.max(2, Math.round((v / mx) * 60))}px"></span>`).join(''); }
function pgReports() {
  const r = D().reports;
  const mrows = r.byMonth.map((m) => `<tr><td>${esc(m.month)}</td><td class="num">${nf(m.tickets)}</td>${isMoney() ? `<td class="num">${egp(m.booked)}</td><td class="num">${egp(m.collected)}</td>` : ''}</tr>`);
  const krows = r.perKind.map((kd) => `<tr><td><b>${esc(t('ek.' + kd.kind))}</b></td><td class="num">${nf(kd.tickets)}</td>${isMoney() ? `<td class="num">${egp(kd.booked)}</td><td class="num">${egp(kd.collected)}</td>` : ''}</tr>`);
  return `<div class="bar"><h1>${esc(t('nav.reports'))}</h1></div>
  <div class="grid two">
    <div class="card"><div class="bar"><h2>${esc(t('rep.monthly'))}</h2><span class="muted">${esc(t('rep.booked'))}</span></div><div class="bars">${bars(r.byMonth.map((m) => (isMoney() ? m.booked : m.tickets)))}</div>
    ${tbl([[t('th.month')], [t('th.tickets'), 1], ...(isMoney() ? [[t('th.booked'), 1], [t('th.collected'), 1]] : [])], mrows)}</div>
    <div class="card"><div class="bar"><h2>${esc(t('rep.kinds'))}</h2></div>${tbl([[t('th.kind')], [t('th.tickets'), 1], ...(isMoney() ? [[t('th.booked'), 1], [t('th.collected'), 1]] : [])], krows)}</div>
  </div>`;
}

// ---------- audit ----------
function pgAudit() {
  const rows = D().audit.slice(0, 60).map((a) => `<tr><td class="small">${esc(new Date(a.ts).toLocaleString(ar() ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</td><td>${esc(a.name)}</td><td><b>${esc(a.action)}</b></td><td class="small">${esc(a.detail)}</td></tr>`);
  return `<div class="bar"><h1>${esc(t('nav.audit'))}</h1></div>${tbl([[t('th.time')], [t('th.user')], [t('th.action')], [t('th.detail')]], rows)}`;
}

// ---------- modals ----------
function openModal(name, extra = {}) { S.modal = { name, ...extra }; render(); }
function modalHtml() {
  if (!S.modal || !S.token) return '';
  const d = D(), m = S.modal;
  const submit = (act, label) => `<div class="row" style="margin-top:.6rem"><button class="btn pri" data-act="${act}">${esc(label)}</button></div>`;
  if (m.name === 'ticket') {
    const customers = d.customers.map((c) => [c.id, c.name]);
    const kinds = L.DEVICE_KINDS.map((kd) => [kd, t('ek.' + kd)]);
    return modalBg(`${mhead(t('ev.new'))}${field('f-customer', t('th.customer'), sel('f-customer', customers, customers[0]?.[0]))}${field('f-kind', t('th.kind'), sel('f-kind', kinds, 'phone'))}${inp('f-device', t('th.device'), '', 'placeholder="iPhone 13"')}${inp('f-issue', t('th.issue'), '')}${inp('f-notes', t('th.notes'), '')}${submit('ticket-save', t('btn.save'))}`);
  }
  if (m.name === 'customer') {
    const c = m.id ? d.customers.find((x) => x.id === m.id) : null;
    return modalBg(`${mhead(c ? t('btn.edit') : t('cl.newCustomer'))}${inp('f-name', t('th.name'), c?.name || '')}${inp('f-phone', t('th.phone'), c?.phone || '')}${inp('f-notes', t('th.notes'), c?.notes || '')}${submit('customer-save', t('btn.save'))}`);
  }
  if (m.name === 'diagnose') {
    const tk = d.tickets.find((x) => x.id === m.id);
    if (!tk) { S.modal = null; return ''; }
    return modalBg(`${mhead(t('act.diagnose'))}<p class="small">${esc(tk.code)} · ${esc(tk.deviceLabel)} · ${esc(tk.issue)}</p>${inp('f-diagnosis', t('th.diagnosis'), '')}${inp('f-suggested', t('th.quote'), '', 'type="number" min="0"')}${submit('diagnose-save', t('btn.save'))}`);
  }
  if (m.name === 'approve') {
    const tk = d.tickets.find((x) => x.id === m.id);
    if (!tk) { S.modal = null; return ''; }
    return modalBg(`${mhead(t('act.approve'))}<p class="small">${esc(tk.code)} · ${esc(tk.deviceLabel)} · ${esc(tk.diagnosis)}</p>${inp('f-quote', t('th.quote'), tk.suggestedQuote || '', 'type="number" min="1"')}${submit('approve-save', t('act.approve'))}`);
  }
  if (m.name === 'part') {
    const tk = d.tickets.find((x) => x.id === m.id);
    if (!tk) { S.modal = null; return ''; }
    return modalBg(`${mhead(t('act.addPart'))}<p class="small">${esc(tk.code)} · ${esc(tk.deviceLabel)}</p>${inp('f-part', t('th.part'), '', 'placeholder="Display assembly"')}${inp('f-pqty', t('th.qty'), '1', 'type="number" min="1" max="50"')}${submit('part-save', t('btn.save'))}`);
  }
  if (m.name === 'qcfail') {
    const tk = d.tickets.find((x) => x.id === m.id);
    if (!tk) { S.modal = null; return ''; }
    return modalBg(`${mhead(t('act.qcFail'))}<p class="small">${esc(tk.code)} · ${esc(tk.deviceLabel)}</p>${inp('f-note', t('th.notes'), '')}${submit('qcfail-save', t('act.qcFail'))}`);
  }
  if (m.name === 'pay') {
    const tk = d.tickets.find((x) => x.id === m.id);
    if (!tk) { S.modal = null; return ''; }
    return modalBg(`${mhead(t('pay.record'))}<p class="small">${esc(tk.code)} · ${esc(tk.customerName)} · ${esc(t('th.outstanding'))} <b>${egp(tk.balance)}</b></p>${inp('f-amount', t('th.amount'), Math.max(0, tk.balance) || '', 'type="number" min="1"')}${field('f-method', t('th.method'), sel('f-method', PAY_METHODS.map((x) => [x, t('pay.' + x)]), 'card'))}${submit('pay-save', t('pay.record'))}`);
  }
  return '';
}

// ---------- render ----------
const PAGES = { dashboard: pgDashboard, tickets: pgTickets, customers: pgCustomers, payments: pgPayments, reports: pgReports, audit: pgAudit };
function render() {
  document.documentElement.lang = S.lang;
  document.documentElement.dir = ar() ? 'rtl' : 'ltr';
  document.title = 'Siyana';
  if (!S.token || !S.me) { $('#app').innerHTML = loginPage(); return; }
  if (!S.data) { $('#app').innerHTML = `<main class="login"><div class="card">${esc(t('loading'))}</div></main>`; return; }
  const r = route();
  const want = '#/' + r;
  if (location.hash !== want) history.replaceState(null, '', want);
  $('#app').innerHTML = shell((PAGES[r] || pgDashboard)());
}

// ---------- actions ----------
function confirmBox(msg) { return new Promise((res) => { const bg = document.createElement('div'); bg.className = 'modal-bg'; bg.innerHTML = `<div class="modal" role="alertdialog" aria-modal="true"><p style="margin-bottom:1rem">${esc(msg)}</p><div class="row"><button class="btn danger" data-x="y">${esc(t('btn.yes'))}</button><button class="btn ghost2" data-x="n">${esc(t('btn.no'))}</button></div></div>`; document.body.append(bg); bg.addEventListener('click', (ev) => { const x = ev.target.closest('[data-x]'); if (!x) return; bg.remove(); res(x.dataset.x === 'y'); }); }); }

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const A = {
    lang: () => { S.lang = ar() ? 'en' : 'ar'; LS.set('lang', S.lang); render(); },
    logout: () => logout(),
    bg: () => { if (!el.closest('.modal') || el === e.target || el.dataset.act === 'bg') { S.modal = null; render(); } },
    login: async () => {
      try { const r = await api('POST', { type: 'login', pin: val('#pin') }); S.token = r.token; S.me = r.me; LS.set('token', r.token); LS.set('me', r.me); await refresh(); toast(t('signin.welcome').replace('{name}', nm(r.me))); history.replaceState(null, '', '#/' + NAV[r.me.role][0]); render(); }
      catch (err) { toast(err.message, true); }
    },
    pin: () => { $('#pin').value = el.dataset.pin; $('#pin').focus(); },
    tfilter: () => { S.filter = el.dataset.v; render(); },
    'ticket-new': () => openModal('ticket'),
    'ticket-save': async () => {
      const body = { type: 'addTicket', customerId: val('#f-customer'), deviceKind: val('#f-kind'), deviceLabel: val('#f-device'), issue: val('#f-issue'), notes: val('#f-notes') || undefined };
      if (!body.deviceLabel || !body.issue) return toast(t('toast.fill'), true);
      const r = await doOp(body, t('toast.saved')); if (r) { S.modal = null; render(); }
    },
    't-diagnose': () => openModal('diagnose', { id: el.dataset.id }),
    'diagnose-save': async () => {
      if (!val('#f-diagnosis')) return toast(t('toast.fill'), true);
      const r = await doOp({ type: 'addDiagnosis', ticketId: S.modal.id, diagnosis: val('#f-diagnosis'), suggestedQuote: num('#f-suggested') || 0 }, t('toast.diagnosed')); if (r) { S.modal = null; render(); }
    },
    't-approve': () => openModal('approve', { id: el.dataset.id }),
    'approve-save': async () => {
      if (!(num('#f-quote') > 0)) return toast(t('toast.fill'), true);
      const r = await doOp({ type: 'approveQuote', ticketId: S.modal.id, quote: num('#f-quote') }, t('toast.approved')); if (r) { S.modal = null; render(); }
    },
    't-part': () => openModal('part', { id: el.dataset.id }),
    'part-save': async () => {
      if (!val('#f-part') || !(num('#f-pqty') > 0)) return toast(t('toast.fill'), true);
      const r = await doOp({ type: 'addPart', ticketId: S.modal.id, name: val('#f-part'), qty: num('#f-pqty') }, t('toast.saved')); if (r) { S.modal = null; render(); }
    },
    't-finish': async () => { const r = await doOp({ type: 'finishRepair', ticketId: el.dataset.id }, t('toast.saved')); if (r) render(); },
    't-qcpass': async () => { const r = await doOp({ type: 'qcTicket', ticketId: el.dataset.id, pass: true }, t('toast.qc')); if (r) render(); },
    't-qcfail': () => openModal('qcfail', { id: el.dataset.id }),
    'qcfail-save': async () => { const r = await doOp({ type: 'qcTicket', ticketId: S.modal.id, pass: false, note: val('#f-note') || undefined }, t('toast.qc')); if (r) { S.modal = null; render(); } },
    't-deliver': async () => { const r = await doOp({ type: 'deliverTicket', ticketId: el.dataset.id }, t('toast.delivered')); if (r) render(); },
    't-cancel': async () => { if (await confirmBox(t('confirm.cancel'))) { const r = await doOp({ type: 'cancelTicket', ticketId: el.dataset.id }, t('toast.saved')); if (r) render(); } },
    't-pay': () => openModal('pay', { id: el.dataset.id }),
    'pay-save': async () => { if (!(num('#f-amount') > 0)) return toast(t('toast.fill'), true); const r = await doOp({ type: 'addPayment', ticketId: S.modal.id, amount: num('#f-amount'), method: val('#f-method') }, t('toast.paid')); if (r) { S.modal = null; render(); } },
    'customer-new': () => openModal('customer'),
    'cu-edit': () => openModal('customer', { id: el.dataset.id }),
    'customer-save': async () => {
      const body = S.modal.id ? { type: 'updateCustomer', customerId: S.modal.id, name: val('#f-name'), phone: val('#f-phone'), notes: val('#f-notes') } : { type: 'addCustomer', name: val('#f-name'), phone: val('#f-phone'), notes: val('#f-notes') };
      if (!body.name) return toast(t('toast.fill'), true);
      const r = await doOp(body, t('toast.saved')); if (r) { S.modal = null; render(); }
    },
  };
  if (A[act]) A[act]();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.modal) { S.modal = null; render(); }
  if (e.key === 'Enter' && $('#pin') && document.activeElement === $('#pin')) $('[data-act="login"]')?.click();
});
window.addEventListener('hashchange', () => { if (S.token) { S.modal = null; render(); } });

// ---------- boot ----------
(async () => {
  render();
  if (S.token) { try { await refresh(); } catch { /* login again */ } render(); }
})();
