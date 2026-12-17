// web3-pq-kit · web3.js — DEMO Solana wallet layer. HARD-LOCKED TO DEVNET. No real money.
// Phantom injected provider (window.phantom.solana). No private keys anywhere in this code:
// the wallet signs; this page only builds devnet transactions and submits them to devnet RPC.
import { Transaction, SystemProgram, PublicKey, TransactionInstruction, LAMPORTS_PER_SOL } from './vendor/solana.mjs';
import { ed25519 } from './vendor/noble.mjs';

export const DEVNET_RPC = 'https://api.devnet.solana.com';
export const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
export const MEMO_PROGRAM_ID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
export const MAX_DEVNET_LAMPORTS = Math.round(0.5 * LAMPORTS_PER_SOL); // demo cap
export const DEMO_RECIPIENT = 'A2DjXxmDgeBpqdWHsNpUGFRDAyjboS17CjQfiLJy8jR4'; // devnet-only demo address (public key only)
const te = new TextEncoder();

/** The ONLY endpoint this kit will ever talk to. Anything else throws. */
export function assertDevnetEndpoint(url) {
  if (url !== DEVNET_RPC) throw new Error('blocked: this sandbox only talks to Solana devnet (' + DEVNET_RPC + ')');
  return url;
}
let rpcId = 0;
export async function rpc(method, params = [], fetchImpl = globalThis.fetch) {
  const url = assertDevnetEndpoint(DEVNET_RPC);
  let res;
  try {
    res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) });
  } catch (e) { throw new Error('devnet RPC unreachable: ' + (e && e.message)); }
  if (!res.ok) throw new Error('devnet RPC HTTP ' + res.status);
  let j; try { j = await res.json(); } catch { throw new Error('devnet RPC bad JSON'); }
  if (j.error) throw new Error('devnet RPC error: ' + (j.error.message || JSON.stringify(j.error)));
  return j.result;
}
/** Second lock: refuse unless the RPC proves it is devnet by genesis hash. */
export async function ensureDevnet(fetchImpl) {
  const g = await rpc('getGenesisHash', [], fetchImpl);
  if (g !== DEVNET_GENESIS) throw new Error('blocked: RPC is not Solana devnet (genesis ' + String(g).slice(0, 8) + '…)');
  return true;
}
export function estimateDeposit(usd, solUsd) {
  const u = Number(usd), r = Number(solUsd);
  if (!(u > 0) || !(r > 0)) throw new Error('bad amount or rate');
  const sol = u / r; const lamports = Math.min(Math.round(sol * LAMPORTS_PER_SOL), MAX_DEVNET_LAMPORTS);
  return { usd: u, sol: lamports / LAMPORTS_PER_SOL, lamports, usdc: Math.round(u * 100) / 100, capped: lamports === MAX_DEVNET_LAMPORTS && Math.round(sol * LAMPORTS_PER_SOL) > MAX_DEVNET_LAMPORTS };
}
export function makeNonce() { const b = new Uint8Array(16); crypto.getRandomValues(b); return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''); }
/** Sign-In With Solana (SIWS / CAIP-122 style) message. */
export function buildSiwsMessage({ domain, address, statement, uri, nonce, issuedAt }) {
  if (!domain || !address || !nonce) throw new Error('siws: missing field');
  return domain + ' wants you to sign in with your Solana account:\n' + address + '\n\n' + (statement || 'Prove you own this wallet. Sandbox on Solana devnet; this signature costs nothing and moves no funds.') +
    '\n\nURI: ' + uri + '\nVersion: 1\nChain ID: devnet\nNonce: ' + nonce + '\nIssued At: ' + issuedAt;
}
export function verifySiws(signature, messageBytes, publicKeyBytes) {
  try { return ed25519.verify(signature, messageBytes, publicKeyBytes); } catch { return false; }
}
export function buildDepositTx({ payer, recipient, lamports, memo, blockhash }) {
  if (!Number.isInteger(lamports) || lamports <= 0 || lamports > MAX_DEVNET_LAMPORTS) throw new Error('amount outside devnet sandbox cap');
  if (!blockhash) throw new Error('missing devnet blockhash');
  const from = new PublicKey(payer), to = new PublicKey(recipient);
  const tx = new Transaction({ feePayer: from, recentBlockhash: blockhash });
  tx.add(SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports }));
  tx.add(new TransactionInstruction({ programId: new PublicKey(MEMO_PROGRAM_ID), keys: [{ pubkey: from, isSigner: true, isWritable: false }], data: te.encode(memo) }));
  return tx;
}
export const memoFor = (bookingHash) => 'web3pq:v1:booking:' + bookingHash;
export const explorerTx = (sig) => 'https://explorer.solana.com/tx/' + encodeURIComponent(sig) + '?cluster=devnet';

export function getProvider() {
  const p = globalThis.phantom && globalThis.phantom.solana;
  return p && p.isPhantom ? p : null;
}
export function waitForProvider(ms = 1500) {
  return new Promise((res) => { const t0 = Date.now(); (function poll() { const p = getProvider(); if (p || Date.now() - t0 > ms) return res(p); setTimeout(poll, 100); })(); });
}
const pkOf = (p) => new PublicKey(p.publicKey && typeof p.publicKey.toBytes === 'function' ? p.publicKey.toBytes() : String(p.publicKey));

export async function connect(provider) {
  const r = await provider.connect();
  const pk = r && r.publicKey ? new PublicKey(typeof r.publicKey.toBytes === 'function' ? r.publicKey.toBytes() : String(r.publicKey)) : pkOf(provider);
  return pk;
}
export async function disconnect(provider) { try { await provider.disconnect(); } catch { /* wallet may already be gone */ } }

export async function signInWithSolana(provider, address, loc = globalThis.location) {
  const msg = buildSiwsMessage({ domain: loc.host || 'localhost', address, uri: loc.origin, nonce: makeNonce(), issuedAt: new Date().toISOString() });
  const bytes = te.encode(msg);
  const r = await provider.signMessage(bytes, 'utf8');
  const sig = r && r.signature ? r.signature : r;
  const ok = verifySiws(new Uint8Array(sig), bytes, new PublicKey(address).toBytes());
  if (!ok) throw new Error('signature did not verify');
  return { message: msg, signature: new Uint8Array(sig), verified: true };
}

/** Full deposit flow: devnet lock -> blockhash -> build -> wallet signs -> submit to devnet only. */
export async function payDeposit(provider, { payer, recipient, lamports, bookingHash }, fetchImpl) {
  await ensureDevnet(fetchImpl);
  const { value } = await rpc('getLatestBlockhash', [{ commitment: 'confirmed' }], fetchImpl);
  const tx = buildDepositTx({ payer, recipient, lamports, memo: memoFor(bookingHash), blockhash: value.blockhash });
  const signed = await provider.signTransaction(tx); // sign only; WE choose the network (devnet)
  const raw = signed.serialize(); // verifies all signatures
  let b = ''; for (const x of raw) b += String.fromCharCode(x);
  const sig = await rpc('sendTransaction', [btoa(b), { encoding: 'base64', preflightCommitment: 'confirmed' }], fetchImpl);
  return { signature: sig, explorer: explorerTx(sig), memo: memoFor(bookingHash) };
}
