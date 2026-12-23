// Decrypts the dashboard data published on GitHub Pages (see server/pages/vault.js).
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
export const KEY_STORE = 'abm-key';

export async function deriveKey(password, box) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: bytes(box.salt), iterations: box.iterations, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

export async function decrypt(key, box) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv) }, key, bytes(box.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

const b64 = buf => { let s = ''; for (const c of new Uint8Array(buf)) s += String.fromCharCode(c); return btoa(s); };

/**
 * Encrypt a message for the engine (gzip, then AES-GCM with the dashboard key).
 * Server counterpart: openMessage in server/inbox.js.
 */
export async function sealMessage(key, value) {
  const zipped = await new Response(new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, zipped);
  return JSON.stringify({ v: 1, iv: b64(iv), data: b64(data) });
}

/** Opens a message sealed the same way by the engine (postAnswers in server/inbox.js). */
export async function openMessage(key, text) {
  const box = JSON.parse(text);
  const zipped = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv) }, key, bytes(box.data));
  return JSON.parse(await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}

/**
 * The engine's private ntfy inbox for this key: "abm-" + the first 32 hex
 * characters of HMAC-SHA256(key, "copy-inbox"). Same as inboxTopic in server/inbox.js.
 * With "chat-answers" it is the topic where the engine leaves its chat answers (answersTopic there).
 */
export async function inboxTopic(key, purpose = 'copy-inbox') {
  const raw = await crypto.subtle.exportKey('raw', key);
  const mac = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', mac, new TextEncoder().encode(purpose)));
  return 'abm-' + [...sig].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** Keep the derived key for this browser tab only, so a reload does not ask again. */
export async function rememberKey(key, salt, store = KEY_STORE) {
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  try { sessionStorage.setItem(store, JSON.stringify({ salt, key: btoa(String.fromCharCode(...raw)) })); } catch { /* private mode */ }
}

export async function recallKey(salt, store = KEY_STORE) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(store) || 'null');
    if (!saved || saved.salt !== salt) return null;
    return crypto.subtle.importKey('raw', bytes(saved.key), 'AES-GCM', true, ['encrypt', 'decrypt']);
  } catch { return null; }
}

export function forgetKey() {
  try { sessionStorage.removeItem(KEY_STORE); } catch { /* ignore */ }
}

// ---- Fingerprint / face unlock (passkey with the WebAuthn PRF extension) ----
// The passkey gives back a secret only after the phone checks the fingerprint. That secret encrypts a copy of the
// dashboard key kept in this browser (localStorage). The password itself is never stored, and the copy is useless
// without the fingerprint. Works on Android Chrome and iPhone Safari (iOS 18+); other browsers keep the password.
const PASSKEY_STORE = 'abm-passkey';
const PASSKEY_SKIP = 'abm-passkey-skip';
const PRF_INPUT = new TextEncoder().encode('match-ledger passkey unlock v1'); // never change: saved fingerprint unlocks depend on it

// The council keeps its own saved unlock (its own key and code), under these names.
export const COUNCIL_STORES = { session: 'abm-council-key', passkey: 'abm-council-passkey', skip: 'abm-council-passkey-skip' };

const loadPasskey = (store = PASSKEY_STORE) => { try { return JSON.parse(localStorage.getItem(store) || 'null'); } catch { return null; } };

export async function passkeySupported() {
  if (!window.PublicKeyCredential || !window.isSecureContext) return false;
  try {
    if (PublicKeyCredential.getClientCapabilities) {
      const caps = await PublicKeyCredential.getClientCapabilities();
      if (caps['extension:prf'] === false) return false;
    }
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch { return false; }
}

/** True when this browser has a fingerprint unlock saved for this data (same salt = same password). */
export const hasPasskey = (salt, store = PASSKEY_STORE) => loadPasskey(store)?.salt === salt;
export const passkeySkipped = (store = PASSKEY_SKIP) => { try { return localStorage.getItem(store) === '1'; } catch { return false; } };
export function skipPasskey(store = PASSKEY_SKIP) { try { localStorage.setItem(store, '1'); } catch { /* ignore */ } }
export function forgetPasskey(store = PASSKEY_STORE) { try { localStorage.removeItem(store); } catch { /* ignore */ } }

async function prfSecret(credentialId) {
  const cred = await navigator.credentials.get({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: location.hostname, userVerification: 'required', timeout: 60000,
    allowCredentials: [{ type: 'public-key', id: bytes(credentialId) }],
    extensions: { prf: { eval: { first: PRF_INPUT } } } } });
  const out = cred?.getClientExtensionResults?.().prf?.results?.first;
  if (!out) throw new Error('This browser cannot unlock with a fingerprint here.');
  return crypto.subtle.importKey('raw', out, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Creates a passkey on this phone and saves the dashboard key encrypted with its secret. Needs a tap (user gesture). */
export async function enrollPasskey(key, salt, store = PASSKEY_STORE) {
  // The council reuses the dashboard's passkey when this phone has one: one fingerprint prompt, no second passkey.
  const existing = store !== PASSKEY_STORE && loadPasskey()?.id;
  if (existing) {
    const wrap = await prfSecret(existing);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrap, await crypto.subtle.exportKey('raw', key));
    localStorage.setItem(store, JSON.stringify({ v: 1, salt, id: existing, iv: b64(iv), data: b64(data) }));
    return;
  }
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)),
    rp: { id: location.hostname, name: 'Quiet Quorum' },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Dashboard', displayName: 'Quiet Quorum dashboard' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
    timeout: 60000, extensions: { prf: { eval: { first: PRF_INPUT } } } } });
  const ext = cred.getClientExtensionResults?.().prf;
  if (ext && ext.enabled === false) throw new Error('This browser cannot unlock with a fingerprint here.');
  const id = b64(cred.rawId);
  // Some phones only return the secret on sign-in, not on creation: then ask once more.
  const wrap = ext?.results?.first
    ? await crypto.subtle.importKey('raw', ext.results.first, 'AES-GCM', false, ['encrypt', 'decrypt'])
    : await prfSecret(id);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrap, await crypto.subtle.exportKey('raw', key));
  localStorage.setItem(store, JSON.stringify({ v: 1, salt, id, iv: b64(iv), data: b64(data) }));
}

/** Asks for the fingerprint and returns the dashboard key. */
export async function unlockWithPasskey(salt, store = PASSKEY_STORE) {
  const saved = loadPasskey(store);
  if (!saved || saved.salt !== salt) throw new Error('No fingerprint unlock saved on this device.');
  const wrap = await prfSecret(saved.id);
  const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(saved.iv) }, wrap, bytes(saved.data));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', true, ['encrypt', 'decrypt']);
}
