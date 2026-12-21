// Ed25519 over the exact bytes of dist/index.json; the detached file is index.json.sig.
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

export const SIG_FORMAT = 'capnatix-marketplace-signature';
export const KEYS_FORMAT = 'capnatix-marketplace-keys';

// Public keys travel as base64 SPKI DER; the key id is the first 16 hex chars of sha256(raw 32 bytes).
export function keyInfo(spkiB64) {
  const key = createPublicKey({ key: Buffer.from(spkiB64, 'base64'), format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('not an ed25519 key');
  const raw = Buffer.from(key.export({ format: 'jwk' }).x, 'base64url');
  return { key, kid: createHash('sha256').update(raw).digest('hex').slice(0, 16) };
}

export function publicKeyOf(privatePem) {
  const priv = createPrivateKey(privatePem);
  if (priv.asymmetricKeyType !== 'ed25519') throw new Error('MARKETPLACE_SIGNING_KEY is not an ed25519 key');
  const spki = createPublicKey(priv).export({ format: 'der', type: 'spki' }).toString('base64');
  return { spki, kid: keyInfo(spki).kid, priv };
}

export function signIndex(bytes, privatePem) {
  const { kid, priv } = publicKeyOf(privatePem);
  const sig = sign(null, bytes, priv).toString('base64');
  return `${JSON.stringify({ format: SIG_FORMAT, formatVersion: 1, signatures: [{ kid, alg: 'ed25519', sig }] }, null, 2)}\n`;
}

export function verifyIndex(bytes, sigText, keys) {
  let doc;
  try { doc = JSON.parse(sigText); } catch { return { ok: false, reason: 'the signature file is not valid JSON' }; }
  if (!doc || doc.format !== SIG_FORMAT || doc.formatVersion !== 1 || !Array.isArray(doc.signatures) || !doc.signatures.length) {
    return { ok: false, reason: 'the signature file has the wrong shape' };
  }
  const known = new Map();
  for (const k of keys) {
    const { key, kid } = keyInfo(k);
    known.set(kid, key);
  }
  for (const s of doc.signatures) {
    const key = s && s.alg === 'ed25519' ? known.get(s.kid) : undefined;
    const sig = key && typeof s.sig === 'string' ? Buffer.from(s.sig, 'base64') : null;
    if (sig && sig.length === 64 && verify(null, bytes, key, sig)) return { ok: true, kid: s.kid };
  }
  return { ok: false, reason: 'no signature matches a committed public key' };
}

export function parseKeysFile(text) {
  const doc = JSON.parse(text);
  if (!doc || doc.format !== KEYS_FORMAT || doc.formatVersion !== 1 || !Array.isArray(doc.keys) || doc.keys.length > 2) {
    throw new Error('keys/marketplace-public-keys.json: expected format capnatix-marketplace-keys v1 with at most 2 keys');
  }
  for (const k of doc.keys) keyInfo(k);
  return doc.keys;
}
