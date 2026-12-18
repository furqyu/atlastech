// web3-pq-kit · boot.js — mounts the Web3 (devnet DEMO) + PQ layers into #web3pq-slot.
import * as PQ from './pq.js';
import * as W3 from './web3.js';
import { mountSecurityPanel } from './panel.js';

const state = (globalThis.web3pqState = { mounted: false, pq: false, wallet: false, connected: null, siws: null, envelopes: 0, receiptOk: null, tamperRejected: null, tx: null, errors: [] });
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function btn(text, cls) { const b = el('button', 'w3pq-btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; return b; }
const short = (a) => a.slice(0, 4) + '…' + a.slice(-4);
function log(box, msg, kind) { const p = el('p', 'w3pq-msg' + (kind ? ' w3pq-' + kind : ''), msg); box.replaceChildren(p); return p; }

function findForm(slot) {
  if (slot.dataset.form) return document.querySelector(slot.dataset.form);
  const f = [...document.querySelectorAll('form')].find((f) => /book|contact|enquir|reserv|appoint/i.test((f.id || '') + ' ' + (f.className || '') + ' ' + (f.getAttribute('name') || '')));
  return f || null;
}

// The scroll-story kit (if present) re-parents and hides page content once after load; mount after it so it cannot hide our UI.
function waitForStory(ms = 8000) {
  if (!document.getElementById('ss-config')) return Promise.resolve();
  return new Promise((res) => { const t0 = Date.now(); (function poll() { const s = globalThis.__scrollStory; if ((s && s.cards !== undefined) || Date.now() - t0 > ms) return res(); setTimeout(poll, 100); })(); });
}
async function main() {
  await waitForStory();
  const slot = document.getElementById('web3pq-slot');
  let keys = null;
  try { keys = PQ.generateInboxKeys(); state.pq = true; } catch (e) { state.errors.push('pq:' + e.message); }
  const provider = await W3.waitForProvider(slot ? 1200 : 0);
  state.wallet = !!provider;
  mountSecurityPanel({ pq: state.pq, wallet: state.wallet });
  if (!slot) { state.mounted = true; return; }

  const site = slot.dataset.siteName || document.title || location.host;
  const root = el('section', 'w3pq'); root.setAttribute('aria-label', 'Web3 and post-quantum security sandbox');
  const head = el('div', 'w3pq-head');
  head.append(el('span', 'w3pq-badge', 'Sandbox · Solana devnet · no real money'), el('h3', 'w3pq-title', 'Secure booking (Web3 + post-quantum sandbox)'));
  root.append(head);

  // ---- PQ: encrypt form payload + signed receipt
  const pqBox = el('div', 'w3pq-card');
  pqBox.append(el('h4', null, 'Post-quantum form lock'));
  const pqOut = el('div', 'w3pq-out'); pqOut.setAttribute('aria-live', 'polite');
  let lastSigned = null, lastHash = null;
  async function protect(payload) {
    const env = await PQ.encryptPayload({ site, at: new Date().toISOString(), payload }, keys.kem.publicKey, keys.kid);
    state.envelopes++;
    const back = await PQ.decryptEnvelope(env, keys.kem.secretKey); // DEMO inbox (in-browser) proves round-trip
    lastHash = PQ.sha256Hex(PQ.canonicalJSON(back));
    lastSigned = PQ.signReceipt({ type: 'booking-request', site, bookingHash: lastHash, kid: keys.kid, issuedAt: new Date().toISOString() }, keys.sig.secretKey);
    state.receiptOk = PQ.verifyReceipt(lastSigned, keys.sig.publicKey);
    log(pqOut, 'Encrypted (' + env.ct.length + '-char hybrid key capsule + ' + env.data.length + '-char ciphertext). Test inbox decrypted it in your browser. Receipt ' + lastHash.slice(0, 12) + '… signed with ML-DSA-65: ' + (state.receiptOk ? 'signature VALID' : 'signature INVALID'), state.receiptOk ? 'ok' : 'err');
    verifyB.disabled = false; tamperB.disabled = false; payB.disabled = !connected;
    return env;
  }
  const verifyB = btn('Verify receipt'); verifyB.disabled = true;
  verifyB.addEventListener('click', () => { const ok = PQ.verifyReceipt(lastSigned, keys.sig.publicKey); state.receiptOk = ok; log(pqOut, ok ? 'Receipt signature VALID (ML-DSA-65).' : 'Receipt signature INVALID.', ok ? 'ok' : 'err'); });
  const tamperB = btn('Try tampering'); tamperB.disabled = true;
  tamperB.addEventListener('click', () => { const t = structuredClone(lastSigned); t.receipt.bookingHash = '0'.repeat(64); const ok = PQ.verifyReceipt(t, keys.sig.publicKey); state.tamperRejected = !ok; log(pqOut, ok ? 'Tampered receipt was accepted (unexpected).' : 'Tampered receipt REJECTED: signature check failed, as it should.', ok ? 'err' : 'ok'); });

  const form = findForm(slot);
  if (form && state.pq) {
    pqBox.append(el('p', 'w3pq-note', 'When you send the form above, its details are encrypted in your browser first. Sandbox: nothing leaves your browser.'));
    form.addEventListener('submit', async (e) => {
      const endpoint = slot.dataset.pqEndpoint;
      const action = form.getAttribute('action');
      if (action && /^https?:/i.test(action) && !endpoint) return; // real backend without PQ endpoint: leave untouched
      e.preventDefault();
      const payload = Object.fromEntries(new FormData(form).entries());
      try {
        const env = await protect(payload);
        if (endpoint) await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(env) });
      } catch (err) { state.errors.push('pq:' + err.message); log(pqOut, 'Could not encrypt: ' + err.message, 'err'); }
    });
  } else if (state.pq) {
    const f = el('form', 'w3pq-form'); f.id = 'w3pq-enquiry';
    const name = el('input'); name.name = 'name'; name.placeholder = 'Your name'; name.required = true; name.autocomplete = 'name';
    const msg = el('textarea'); msg.name = 'message'; msg.placeholder = 'Your enquiry'; msg.required = true; msg.rows = 2;
    const sub = el('button', 'w3pq-btn w3pq-primary', 'Encrypt & send (sandbox)'); sub.type = 'submit';
    const l1 = el('label', null, 'Name'); l1.append(name); const l2 = el('label', null, 'Message'); l2.append(msg);
    f.append(l1, l2, sub);
    f.addEventListener('submit', async (e) => { e.preventDefault(); try { await protect(Object.fromEntries(new FormData(f).entries())); } catch (err) { state.errors.push('pq:' + err.message); log(pqOut, 'Could not encrypt: ' + err.message, 'err'); } });
    pqBox.append(f);
  } else { pqBox.append(el('p', 'w3pq-err', 'Post-quantum form lock unavailable in this browser.')); }
  const row = el('div', 'w3pq-row'); row.append(verifyB, tamperB); pqBox.append(row, pqOut);

  // ---- Web3 wallet
  const wBox = el('div', 'w3pq-card');
  wBox.append(el('h4', null, 'Wallet (optional)'));
  const wOut = el('div', 'w3pq-out'); wOut.setAttribute('aria-live', 'polite');
  const addr = el('p', 'w3pq-addr', 'Not connected');
  const usd = Number(slot.dataset.depositUsd || 50), rate = Number(slot.dataset.solUsd || 150);
  const est = W3.estimateDeposit(usd, rate);
  const estP = el('p', 'w3pq-note', 'Deposit ' + usd + ' USD ≈ ' + est.sol.toFixed(4) + ' SOL or ' + est.usdc.toFixed(2) + ' USDC (illustrative rate 1 SOL = ' + rate + ' USD, not a live price). Paid in devnet test SOL only.');
  const connectB = btn('Connect Phantom', 'w3pq-primary'), siwsB = btn('Sign in with Solana'), payB = btn('Pay deposit on devnet'), discB = btn('Disconnect');
  siwsB.disabled = payB.disabled = discB.disabled = true;
  let connected = null;
  if (!provider) {
    connectB.disabled = true;
    const fb = el('div', 'w3pq-fallback');
    fb.append(el('p', null, 'No Phantom wallet found. That is fine: the normal booking works without one.'));
    const a = el('a', 'w3pq-link', 'Get Phantom'); a.href = 'https://phantom.com/download'; a.target = '_blank'; a.rel = 'noopener noreferrer';
    const m = el('a', 'w3pq-link', 'Open in Phantom app (mobile)'); m.href = 'https://phantom.app/ul/browse/' + encodeURIComponent(location.href) + '?ref=' + encodeURIComponent(location.origin); m.rel = 'noopener noreferrer';
    fb.append(a, el('span', null, ' · '), m); wOut.append(fb);
  }
  connectB.addEventListener('click', async () => {
    try { const pk = await W3.connect(provider); connected = pk.toBase58(); state.connected = connected; addr.textContent = 'Connected: ' + short(connected); addr.title = connected;
      siwsB.disabled = discB.disabled = false; payB.disabled = !lastHash; connectB.disabled = true; log(wOut, payB.disabled ? 'Connected. Send the form first to create a booking receipt, then you can pay a devnet deposit.' : 'Connected.', 'ok');
    } catch (e) { log(wOut, 'Connection cancelled: ' + e.message, 'err'); }
  });
  discB.addEventListener('click', async () => { await W3.disconnect(provider); connected = null; state.connected = null; addr.textContent = 'Not connected'; siwsB.disabled = payB.disabled = discB.disabled = true; connectB.disabled = false; log(wOut, 'Disconnected.'); });
  siwsB.addEventListener('click', async () => {
    try { const r = await W3.signInWithSolana(provider, connected); state.siws = r.verified; log(wOut, 'Wallet ownership proved: signature verified for ' + short(connected) + '.', 'ok'); }
    catch (e) { state.siws = false; log(wOut, 'Sign-in not completed: ' + e.message, 'err'); }
  });
  payB.addEventListener('click', async () => {
    payB.disabled = true; log(wOut, 'Checking devnet and asking your wallet to sign…');
    try {
      const r = await W3.payDeposit(provider, { payer: connected, recipient: slot.dataset.recipient || W3.DEMO_RECIPIENT, lamports: est.lamports, bookingHash: lastHash });
      state.tx = r; const p = log(wOut, 'Devnet deposit sent. Receipt hash written in the transaction memo. ', 'ok');
      const a = el('a', 'w3pq-link', 'View on Solana Explorer (devnet)'); a.href = r.explorer; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.append(a);
    } catch (e) {
      state.errors.push('tx:' + e.message);
      const p = log(wOut, 'Deposit not sent: ' + e.message + '. ', 'err');
      if (/insufficient|debit|no record|lamports/i.test(e.message)) { const a = el('a', 'w3pq-link', 'Get free devnet SOL'); a.href = 'https://faucet.solana.com'; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.append(a); }
    } finally { payB.disabled = !connected; }
  });
  const wr = el('div', 'w3pq-row'); wr.append(connectB, siwsB, payB, discB);
  wBox.append(addr, estP, wr, wOut);
  root.append(pqBox, wBox, el('p', 'w3pq-fine', 'Post-quantum cryptography powered by NIST-standardised ML-KEM (FIPS 203) and ML-DSA (FIPS 204) via @noble/post-quantum, built to harden modern web and Web3 applications against harvest-now, decrypt-later threats. Transport encryption is enforced over HTTPS, with Solana devnet used for interactive wallet testing.'));
  const mode = slot.dataset.mode === 'dialog' ? 'dialog' : 'inline';
  state.mode = mode;
  if (mode === 'dialog') {
    const dlg = el('dialog', 'w3pq-dialog'); dlg.id = 'w3pq-dialog'; dlg.setAttribute('aria-label', 'Post-quantum protection and wallet testing');
    const x = btn('Close', 'w3pq-dialog-close'); x.addEventListener('click', () => dlg.close());
    dlg.append(x, root); document.body.append(dlg);
    const open = btn('Post-quantum protection and wallet testing', 'w3pq-open'); open.id = 'w3pq-open'; open.setAttribute('aria-haspopup', 'dialog'); open.setAttribute('aria-controls', 'w3pq-dialog');
    open.addEventListener('click', () => { if (!dlg.open) dlg.showModal(); });
    slot.replaceChildren(open);
    globalThis.w3pqOpenDemo = () => { const sp = document.getElementById('w3pq-sec-panel'); if (sp && sp.open) sp.close(); if (!dlg.open) dlg.showModal(); };
  } else slot.replaceChildren(root);
  const spb = document.getElementById('w3pq-sec-demo'); if (spb && mode === 'dialog') spb.hidden = false;
  state.mounted = true;
}
main().catch((e) => { state.errors.push('boot:' + e.message); });
