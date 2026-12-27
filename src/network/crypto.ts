import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';

export interface Keys {
  /** Derived from the public key, so nobody can claim an ID without holding its key. */
  id: string;
  publicKey: string;
  /** PEM text. Never leaves the member that owns it. */
  privateKey: string;
}

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** A member's ID is the first 32 characters (128 bits) of the hash of its public key. */
export function idFromPublicKey(publicKey: string): string {
  return sha256(publicKey).slice(0, 32);
}

export function makeKeys(): Keys {
  return keysFromPem(generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
}

export function keysFromPem(privateKey: string): Keys {
  const publicKey = createPublicKey(createPrivateKey(privateKey))
    .export({ type: 'spki', format: 'der' })
    .toString('base64');
  return { id: idFromPublicKey(publicKey), publicKey, privateKey };
}

export function signText(text: string, privateKey: string): string {
  return sign(null, Buffer.from(text, 'utf8'), privateKey).toString('base64');
}

export function verifyText(text: string, signature: string, publicKey: string): boolean {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' });
    // Only Ed25519 keys are allowed, so a sender can't pick a weaker kind.
    if (key.asymmetricKeyType !== 'ed25519') return false;
    return verify(null, Buffer.from(text, 'utf8'), key, Buffer.from(signature, 'base64'));
  } catch {
    return false; // The key or signature isn't even readable.
  }
}
