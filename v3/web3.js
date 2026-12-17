(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const shorten = address => address.slice(0, 6) + '…' + address.slice(-4);
  const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  const reveal = element => element.scrollIntoView({ block: 'nearest', container: 'nearest' });
  const wallet = window.__wallet = { chain: null, address: null, message: null, signature: null };

  // Only an explicit form submission can write to the enquiry endpoint.
  const form = byId('enquiry');
  const submit = form.querySelector('[type="submit"]');
  const fields = form.querySelectorAll('input,select,textarea');
  const result = byId('enquiry-ok');
  const mail = byId('enquiry-mail');
  const thanks = "Thanks — your enquiry has been received. We'll reply by email.";
  let nextSend = 0;
  try { nextSend = Number(sessionStorage.getItem('atlas.nextSend')) || 0; } catch {}

  function clearResult() {
    result.hidden = mail.hidden = true;
    mail.href = 'mailto:' + ATLAS_CFG.mail;
  }

  function showResult(text) {
    result.textContent = text;
    result.hidden = false;
    reveal(result);
  }

  form.addEventListener('input', clearResult);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity() || submit.disabled) return;
    clearResult();
    const name = byId('f-name').value.trim();
    const email = byId('f-email').value.trim();
    const project_type = byId('f-type').value.trim();
    const message = byId('f-msg').value.trim() || null;
    const website = byId('f-website').value.trim();
    if (byId('f-website').value) {
      form.reset();
      showResult(thanks);
      return;
    }
    if (!name) {
      showResult('Please enter your name.');
      byId('f-name').focus();
      return;
    }
    const remaining = Math.ceil((nextSend - Date.now()) / 1000);
    if (remaining > 0) {
      showResult('Please wait ' + remaining + ' seconds before sending another enquiry.');
      return;
    }

    submit.disabled = true;
    fields.forEach(field => { field.disabled = true; });
    submit.textContent = 'Sending…';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    const signed = wallet.signature ? wallet : null;
    try {
      const response = await fetch('https://qxteavtklerhgkgjujsx.supabase.co/rest/v1/atlastech_enquiries', {
        method: 'POST',
        headers: {
          'apikey': ATLAS_CFG.sbKey,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify({
          name, email, project_type, message, website,
          wallet_chain: signed?.chain ?? null,
          wallet_address: signed?.address ?? null,
          wallet_message: signed?.message ?? null,
          wallet_signature: signed?.signature ?? null
        }),
        signal: controller.signal
      });
      if (response.status !== 201) throw new Error('Insert unconfirmed');
      nextSend = Date.now() + 30000;
      try { sessionStorage.setItem('atlas.nextSend', String(nextSend)); } catch {}
      form.reset();
      showResult(thanks);
    } catch {
      const subject = 'AtlasTech enquiry — ' + project_type + ' — ' + name;
      const body = ['Name: ' + name, 'Email: ' + email, 'Service: ' + project_type, '', message].join('\r\n');
      mail.href = 'mailto:' + ATLAS_CFG.mail + '?subject=' + encodeURIComponent(subject) +
        '&body=' + encodeURIComponent(body);
      showResult("We couldn't send it automatically — please use the email link below.");
      mail.hidden = false;
      mail.focus({ preventScroll: true });
      reveal(mail);
    } finally {
      clearTimeout(timeout);
      fields.forEach(field => { field.disabled = false; });
      submit.disabled = false;
      submit.textContent = 'Send enquiry';
    }
  });

  function base58(bytes) {
    const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let value = BigInt('0x' + hex(bytes));
    let encoded = '';
    while (value) {
      encoded = alphabet[Number(value % 58n)] + encoded;
      value /= 58n;
    }
    for (const byte of bytes) {
      if (byte !== 0) break;
      encoded = '1' + encoded;
    }
    return encoded;
  }

  // Both cards share one provider chooser, moved into the card that opened it.
  const depositWallet = document.querySelector('#deposit .wallet');
  const options = byId('wallet-chooser');
  const contactWallet = depositWallet.cloneNode(true);
  contactWallet.querySelector('#wallet-chooser').remove();
  contactWallet.querySelectorAll('[id]').forEach(el => { el.id = 'contact-' + el.id; });
  byId('contact-wallet').append(contactWallet);
  const views = [depositWallet, contactWallet];
  const pay = byId('deposit-pay');
  const confirm = byId('deposit-confirm');
  const confirmYes = byId('deposit-confirm-yes');
  const amount = byId('deposit-amount');
  const asset = byId('deposit-asset');
  const paymentStatus = byId('deposit-status');
  const solLink = byId('sol-pay-link');
  let provider = null;
  let busy = false;
  let pending = null;

  function chooser(view, open = false) {
    for (const panel of views) {
      panel.querySelector('[aria-controls]').setAttribute('aria-expanded', String(open && panel === view));
    }
    options.hidden = !open;
    if (open) {
      view.querySelector('.wallet-actions').after(options);
      reveal(options);
    }
  }

  function renderWallet(note = '') {
    const chain = wallet.chain === 'evm' ? 'EVM' : 'Solana';
    chooser();
    for (const view of views) {
      view.querySelector('[aria-controls]').hidden = !!provider;
      view.querySelector('[id$="wallet-disconnect"]').hidden = !provider;
      view.querySelector('[id$="wallet-sign"]').hidden = !provider || !!wallet.signature;
      view.querySelector('.wallet-address').textContent =
        provider ? chain + ' · ' + shorten(wallet.address) : '';
      view.querySelector('[id$="wallet-note"]').textContent = note;
    }
  }

  function setBusy(value) {
    busy = value;
    for (const view of views) {
      view.querySelectorAll('button').forEach(button => { button.disabled = value; });
    }
    pay.disabled = confirmYes.disabled = value;
  }

  function clearWallet() {
    const old = provider;
    provider = null;
    Object.assign(wallet, { chain: null, address: null, message: null, signature: null });
    renderWallet();
    if (pending) clearPayment();
    const off = old?.removeListener || old?.off;
    if (off) {
      off.call(old, old.request ? 'accountsChanged' : 'accountChanged', accountChanged);
      off.call(old, 'disconnect', accountChanged);
    }
  }

  function accountChanged() {
    clearWallet();
    renderWallet('Wallet changed or disconnected. Connect again to continue.');
  }

  async function connect(chain) {
    const evm = chain === 'evm';
    const extension = evm ? window.ethereum : (window.solana || window.phantom?.solana);
    if (!(evm ? extension?.request : extension?.connect)) {
      renderWallet('No wallet extension detected. Install MetaMask or Phantom, then reload.');
      return;
    }
    const address = evm
      ? (await extension.request({ method: 'eth_requestAccounts' }))[0]
      : ((await extension.connect())?.publicKey ?? extension.publicKey).toString();
    if (!address) throw new Error('No account');
    provider = extension;
    Object.assign(wallet, { chain, address });
    provider.on?.(evm ? 'accountsChanged' : 'accountChanged', accountChanged);
    provider.on?.('disconnect', accountChanged);
    renderWallet();
  }

  async function disconnect() {
    const old = provider;
    const chain = wallet.chain;
    clearWallet();
    if (chain === 'solana') {
      await old.disconnect();
    } else {
      try {
        await old.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] });
      } catch { /* Some EVM wallets only allow revocation in the extension. */ }
    }
  }

  async function sign() {
    const { address, chain } = wallet;
    const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
    const message = 'AtlasTech enquiry verification\nAddress: ' + address +
      '\nNonce: ' + nonce + '\nIssued: ' + new Date().toISOString();
    const bytes = new TextEncoder().encode(message);
    const signature = chain === 'evm'
      ? await provider.request({ method: 'personal_sign', params: ['0x' + hex(bytes), address] })
      : base58((await provider.signMessage(bytes, 'utf8')).signature);
    if (!provider || wallet.address !== address) return;
    if (!signature) throw new Error('No signature');
    Object.assign(wallet, { message, signature });
    renderWallet('Signed ✓ — your enquiry will include this wallet signature.');
  }

  for (const view of views) {
    const toggle = view.querySelector('[aria-controls]');
    toggle.addEventListener('click', () => chooser(view, toggle.getAttribute('aria-expanded') !== 'true'));
    view.addEventListener('click', async event => {
      const button = event.target.closest('button');
      if (!button || busy || button === toggle) return;
      setBusy(true);
      try {
        if (button.dataset.wallet) await connect(button.dataset.wallet);
        else if (button.id.endsWith('wallet-sign')) await sign();
        else await disconnect();
      } catch {
        renderWallet('Wallet request cancelled or unavailable. You can try again.');
      } finally {
        setBusy(false);
        reveal(view);
      }
    });
  }

  function clearPayment() {
    pending = null;
    confirm.hidden = solLink.hidden = true;
    solLink.removeAttribute('href');
    paymentStatus.textContent = '';
    amount.removeAttribute('aria-invalid');
  }

  function paymentNotice(text) {
    paymentStatus.textContent = text;
    reveal(paymentStatus);
  }

  amount.addEventListener('input', clearPayment);
  asset.addEventListener('change', clearPayment);
  pay.addEventListener('click', () => {
    clearPayment();
    const token = asset.value;
    const decimal = amount.value.trim();
    const precision = token === 'eth' ? 18 : 9;
    if (!/^\d+(?:\.\d+)?$/.test(decimal) || !/[1-9]/.test(decimal) ||
        (decimal.split('.')[1]?.length || 0) > precision) {
      amount.setAttribute('aria-invalid', 'true');
      amount.focus({ preventScroll: true });
      paymentNotice('Enter a positive ' + token.toUpperCase() + ' amount with up to ' + precision + ' decimal places.');
      return;
    }
    pending = { token, decimal };
    const network = token === 'eth' ? 'Ethereum mainnet' : 'Solana mainnet';
    const summary = byId('deposit-summary');
    summary.textContent = 'You are about to send ' + decimal + ' ' + token.toUpperCase() +
      ' to ' + shorten(ATLAS_CFG[token]) + ' on ' + network + '. Your wallet will ask you to approve it.';
    confirm.hidden = false;
    summary.focus({ preventScroll: true });
    reveal(confirm);
  });

  byId('deposit-confirm-no').addEventListener('click', () => {
    clearPayment();
    pay.focus();
  });

  // Consume the reviewed amount once. Editing either field invalidates the review.
  confirmYes.addEventListener('click', async () => {
    if (busy || !pending) return;
    const { token, decimal } = pending;
    clearPayment();
    if (amount.value.trim() !== decimal || asset.value !== token) return;
    if (token === 'sol') {
      solLink.href = 'solana:' + ATLAS_CFG.sol + '?amount=' + decimal + '&label=AtlasTech%20deposit';
      solLink.hidden = false;
      solLink.focus({ preventScroll: true });
      reveal(solLink.closest('.destination'));
      return;
    }
    if (wallet.chain !== 'evm') {
      paymentNotice('Connect an EVM wallet to pay with ETH, then review the amount again.');
      if (!provider) chooser(depositWallet, true);
      return;
    }

    const from = wallet.address;
    const [whole, fraction = ''] = decimal.split('.');
    const wei = BigInt(whole + fraction.padEnd(18, '0'));
    setBusy(true);
    amount.disabled = asset.disabled = true;
    paymentNotice('Waiting for wallet approval…');
    try {
      const chainId = await provider.request({ method: 'eth_chainId' });
      if (chainId !== '0x1') {
        await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x1' }] });
      }
      if (!provider || wallet.address !== from) throw new Error('Wallet changed');
      const hash = await provider.request({
        method: 'eth_sendTransaction',
        params: [{ from, to: ATLAS_CFG.eth, value: '0x' + wei.toString(16) }]
      });
      paymentNotice('Submitted: ' + hash);
    } catch (error) {
      paymentNotice(error?.code === 4001 ? 'Payment cancelled in your wallet.' :
        'Could not confirm submission. Check your wallet before trying again.');
    } finally {
      amount.disabled = asset.disabled = false;
      setBusy(false);
    }
  });

  for (const token of ['eth', 'sol']) {
    const address = ATLAS_CFG[token];
    const code = byId('addr-' + token);
    code.textContent = address;
    const copy = document.querySelector('[data-copy="' + token + '"]');
    let timer;
    copy.addEventListener('click', async () => {
      clearTimeout(timer);
      try {
        await navigator.clipboard.writeText(address);
        copy.textContent = 'Copied';
      } catch {
        const selection = getSelection();
        selection.selectAllChildren(code);
        copy.textContent = document.execCommand('copy') ? 'Copied' : 'Select and copy';
      }
      timer = setTimeout(() => { copy.textContent = 'Copy'; }, 2000);
    });
    // Generate each code in its own task, outside initial scene setup.
    setTimeout(() => {
      const qr = qrcode(0, 'M');
      qr.addData(address);
      qr.make();
      byId('qr-' + token).src = qr.createDataURL(4, 8);
    }, 0);
  }
})();
