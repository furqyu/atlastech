// web3-pq-kit · panel.js — plain-words "Security" badge + panel for visitors.
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
export const LAYERS = [
  ['Secure connection', 'Your browser talks to this site over HTTPS. Where the hosting company supports it (for example Vercel or Cloudflare), that connection also uses a post-quantum key exchange called X25519MLKEM768. That part comes from the host, not from this page.'],
  ['Your form is locked before it leaves', 'Booking and contact details are encrypted inside your browser using two locks at once: ML-KEM-768 (a new post-quantum standard, FIPS 203) and X25519 (a proven classic one). Someone would need to break both to read it.'],
  ['Signed receipts', 'Each request gets a receipt signed with ML-DSA-65 (post-quantum signatures, FIPS 204). You can check the signature right here, and any change to the receipt makes the check fail.'],
  ['Strict browser rules', 'A Content Security Policy only lets this site\'s own checked scripts run, and every script file carries a fingerprint (SRI), so a swapped file is refused.'],
  ['Optional crypto wallet', 'Paying with a wallet is optional and this runs on the Solana devnet test network: test tokens only, no real money. We never ask for your seed phrase or private keys.'],
];
export function mountSecurityPanel(status = {}) {
  if (document.getElementById('w3pq-sec-btn')) return;
  const slotEl = document.getElementById('web3pq-slot');
  const pos = (slotEl && slotEl.dataset.secPos) || 'bl'; // bl (default) | br | tr
  const raised = !!document.querySelector('.ss-note'); // keep clear of a fixed bottom-left footage note
  const btn = el('button', 'w3pq-sec-btn' + (pos !== 'bl' ? ' w3pq-pos-' + pos : '') + (raised && pos === 'bl' ? ' w3pq-raised' : ''), 'Security'); btn.id = 'w3pq-sec-btn'; btn.type = 'button';
  const headerHost = pos === 'header' ? document.querySelector('.preferences') : null; // sites with a fixed header and no footage note (Cashmere)
  if (headerHost) btn.className = 'w3pq-sec-btn w3pq-in-header';
  const note = headerHost ? null : document.querySelector('.ss-note'); // scroll sites: dock the Security button inside the fixed footage note (no extra floating element over the content)
  if (note) { btn.className = 'w3pq-sec-btn w3pq-in-note'; }
  btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-controls', 'w3pq-sec-panel');
  const dlg = el('dialog', 'w3pq-sec-panel'); dlg.id = 'w3pq-sec-panel'; dlg.setAttribute('aria-label', 'How this page protects you');
  dlg.append(el('h2', 'w3pq-h', 'How this page protects you'));
  const ol = el('ol', 'w3pq-layers');
  for (const [t, d] of LAYERS) { const li = el('li'); li.append(el('b', null, t), el('p', null, d)); ol.append(li); }
  dlg.append(ol);
  const st = el('p', 'w3pq-status', 'In this page now: ' + (status.pq ? 'form encryption ready (ML-KEM-768 + X25519)' : 'form encryption unavailable') + ' · ' + (status.wallet ? 'wallet found' : 'no wallet (optional)') + ' · Solana devnet only.');
  dlg.append(st);
  dlg.append(el('p', 'w3pq-honest', 'Post-quantum cryptography powered by NIST-standardised ML-KEM (FIPS 203) and ML-DSA (FIPS 204) via @noble/post-quantum, built to harden modern web and Web3 applications against harvest-now, decrypt-later threats. Transport encryption is enforced over HTTPS, with Solana devnet used for interactive wallet testing.'));
  const close = el('button', 'w3pq-btn', 'Close'); close.type = 'button'; close.addEventListener('click', () => dlg.close());
  const demo = el('button', 'w3pq-btn w3pq-primary', 'Open wallet testing'); demo.type = 'button'; demo.id = 'w3pq-sec-demo'; demo.hidden = true;
  demo.addEventListener('click', () => { if (typeof globalThis.w3pqOpenDemo === 'function') globalThis.w3pqOpenDemo(); });
  const acts = el('div', 'w3pq-row'); acts.append(demo, close); dlg.append(acts);
  btn.addEventListener('click', () => (dlg.open ? dlg.close() : dlg.showModal()));
  if (note) {
    const dot = document.createTextNode(' \u00b7 '); note.append(dot, btn); document.body.append(dlg);
    // If something else (e.g. a fixed site badge) sits on top of the docked button, undock it to a free top-right spot instead.
    setTimeout(() => { const r = btn.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (h !== btn) { dot.remove(); btn.className = 'w3pq-sec-btn w3pq-pos-tr'; document.body.append(btn); } }, 600);
  } else if (headerHost) { headerHost.prepend(btn); document.body.append(dlg); } else document.body.append(btn, dlg);
}
