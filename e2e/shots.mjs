// Screenshots into docs/. Usage: node e2e/shots.mjs http://localhost:3700
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const U = (process.argv[2] || 'http://localhost:3700').replace(/\/$/, '');
const dir = process.argv[3] || 'docs';
fs.mkdirSync(dir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
async function page(w = 1280, h = 900) { const p = await (await b.createBrowserContext()).newPage(); await p.setViewport({ width: w, height: h, deviceScaleFactor: 2 }); return p; }
async function login(p, pin, lang = 'en') {
  await p.goto(U + '/?lang=' + lang, { waitUntil: 'networkidle0' });
  await p.evaluate(() => localStorage.clear());
  await p.goto(U + '/?lang=' + lang, { waitUntil: 'networkidle0' });
  await p.type('#pin', pin); await p.keyboard.press('Enter');
  await p.waitForSelector('.top .nav', { timeout: 8000 }); await sleep(700);
}
const go = async (p, r) => { await p.evaluate((x) => (location.hash = '#/' + x), r); await sleep(700); };
const shot = async (p, name) => { await p.screenshot({ path: dir + '/' + name + '.png' }); console.log('shot', name); };
async function api(token, op) { const r = await fetch(U + '/api/data', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify({ op }) }); return r.json(); }
const token = (await (await fetch(U + '/api/data', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: { type: 'login', pin: '1111' } }) })).json()).token;
await api(token, { type: 'reset' });
await api(token, { type: 'reset' });
let p = await page(); await p.goto(U, { waitUntil: 'networkidle0' }); await sleep(400); await shot(p, '01-login');
await login(p, '1111'); await shot(p, '02-dashboard');
await go(p, 'tickets'); await shot(p, '03-tickets');
await p.click('[data-act="ticket-new"]'); await sleep(500); await shot(p, '04-new-ticket'); await p.keyboard.press('Escape'); await sleep(300);
await go(p, 'customers'); await shot(p, '05-customers');
await go(p, 'payments'); await shot(p, '06-payments');
await go(p, 'reports'); await sleep(600); await shot(p, '07-reports');
await go(p, 'audit'); await shot(p, '08-audit');
let pl = await page(); await login(pl, '2222'); await shot(pl, '09-reception-dashboard');
let fn = await page(); await login(fn, '3333'); await go(fn, 'payments'); await shot(fn, '10-finance-payments');
let te = await page(); await login(te, '4444'); await go(te, 'tickets'); await shot(te, '11-technician-tickets');
let qc = await page(); await login(qc, '5555'); await shot(qc, '12-qc-dashboard');
await go(qc, 'tickets'); await shot(qc, '13-qc-tickets');
let a = await page(); await login(a, '1111', 'ar'); await shot(a, '14-arabic-dashboard');
await go(a, 'tickets'); await shot(a, '15-arabic-tickets');
let ph = await page(390, 844); await login(ph, '2222'); await shot(ph, '16-phone-dashboard');
await go(ph, 'tickets'); await shot(ph, '17-phone-tickets');
let qph = await page(390, 844); await login(qph, '5555'); await shot(qph, '18-phone-qc');
let aph = await page(390, 844); await login(aph, '1111', 'ar'); await shot(aph, '19-phone-arabic');
await api(token, { type: 'reset' });
await b.close(); console.log('done');
