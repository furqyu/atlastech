// web3-pq-kit · pq.js — DEMO post-quantum hardening layer.
// Hybrid KEM: X-Wing = ML-KEM-768 (FIPS 203) + X25519, via @noble/post-quantum (pinned, vendored).
// Payload encryption: HKDF-SHA256 -> AES-256-GCM (WebCrypto). Receipts: ML-DSA-65 (FIPS 204).
// HONEST LABEL: @noble/post-quantum is open source but NOT formally audited. This is a demo
// hardening layer, not certified security. Post-quantum TLS (X25519MLKEM768) comes from the
// host/CDN (e.g. Vercel, Cloudflare), never from this page.
import { ml_kem768_x25519, ml_dsa65, sha256, hkdf, randomBytes } from './vendor/noble.mjs';

export const KIT_VERSION = 'web3-pq-kit/1';
export const ENVELOPE_ALG = 'XWing-MLKEM768-X25519/HKDF-SHA256/AES-256-GCM';
export const RECEIPT_ALG = 'ML-DSA-65';
const RECEIPT_CTX = new TextEncoder().encode('web3-pq-kit receipt v1');
const te = new TextEncoder(), td = new TextDecoder();

export function b64u(bytes) {
  let s = ''; const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]*$/.test(str)) throw new Error('bad base64url');
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
  const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out;
}
export const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export function canonicalJSON(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonicalJSON).join(',') + ']';
  return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canonicalJSON(v[k])).join(',') + '}';
}
export const sha256Hex = (data) => toHex(sha256(typeof data === 'string' ? te.encode(data) : data));

function subtle() {
  const s = globalThis.crypto && globalThis.crypto.subtle;
  if (!s) throw new Error('WebCrypto unavailable (needs https or localhost)');
  return s;
}
async function aesKey(sharedSecret, kid, usage) {
  const raw = hkdf(sha256, sharedSecret, undefined, te.encode(KIT_VERSION + '|' + ENVELOPE_ALG + '|' + kid), 32);
  return subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, [usage]);
}

/** Generate an inbox key set. DEMO pages call this in the browser; production keeps secrets on a server. */
export function generateInboxKeys(seed) {
  const kem = ml_kem768_x25519.keygen(seed ? seed.subarray(0, 32) : undefined);
  const sig = ml_dsa65.keygen(seed && seed.length >= 64 ? seed.subarray(32, 64) : undefined);
  return { kid: sha256Hex(kem.publicKey).slice(0, 16), kem, sig };
}

/** Encrypt a JSON-able payload to the inbox KEM public key. Returns a self-describing envelope. */
export async function encryptPayload(payload, kemPublicKey, kid) {
  if (!(kemPublicKey instanceof Uint8Array) || kemPublicKey.length !== 1216) throw new Error('bad X-Wing public key');
  const { cipherText, sharedSecret } = ml_kem768_x25519.encapsulate(kemPublicKey);
  const header = { v: 1, alg: ENVELOPE_ALG, kid: kid || sha256Hex(kemPublicKey).slice(0, 16), ct: b64u(cipherText) };
  const iv = randomBytes(12);
  const key = await aesKey(sharedSecret, header.kid, 'encrypt');
  const data = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(canonicalJSON(header)) }, key, te.encode(canonicalJSON(payload))));
  sharedSecret.fill(0);
  return { ...header, iv: b64u(iv), data: b64u(data) };
}

/** Decrypt an envelope. Throws on ANY tampering (AES-GCM tag over data + header incl. KEM ciphertext). */
export async function decryptEnvelope(env, kemSecretKey) {
  if (!env || env.v !== 1 || env.alg !== ENVELOPE_ALG) throw new Error('unsupported envelope');
  const header = { v: env.v, alg: env.alg, kid: env.kid, ct: env.ct };
  const ss = ml_kem768_x25519.decapsulate(unb64u(env.ct), kemSecretKey);
  const key = await aesKey(ss, env.kid, 'decrypt');
  ss.fill(0);
  let pt;
  try {
    pt = await subtle().decrypt({ name: 'AES-GCM', iv: unb64u(env.iv), additionalData: te.encode(canonicalJSON(header)) }, key, unb64u(env.data));
  } catch { throw new Error('envelope rejected: authentication failed (tampered or wrong key)'); }
  return JSON.parse(td.decode(pt));
}

/** Sign a receipt object with ML-DSA-65 (context-bound). */
export function signReceipt(receipt, sigSecretKey) {
  const body = { ...receipt, v: 1, alg: RECEIPT_ALG };
  const sig = ml_dsa65.sign(te.encode(canonicalJSON(body)), sigSecretKey, { context: RECEIPT_CTX });
  return { receipt: body, sig: b64u(sig) };
}
/** Verify a signed receipt. Returns true/false, never throws on bad input. */
export function verifyReceipt(signed, sigPublicKey) {
  try {
    if (!signed || !signed.receipt || signed.receipt.alg !== RECEIPT_ALG) return false;
    return ml_dsa65.verify(unb64u(signed.sig), te.encode(canonicalJSON(signed.receipt)), sigPublicKey, { context: RECEIPT_CTX });
  } catch { return false; }
}
export function exportPublicKeys(keys) {
  return { kid: keys.kid, kemAlg: 'X-Wing (ML-KEM-768+X25519)', kemPublicKey: b64u(keys.kem.publicKey), sigAlg: RECEIPT_ALG, sigPublicKey: b64u(keys.sig.publicKey) };
}
