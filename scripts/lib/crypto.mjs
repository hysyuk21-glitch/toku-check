// データの暗号化(AES-256-GCM)。鍵は合言葉から PBKDF2-SHA256 で作る。
// アプリ側(index.html)の WebCrypto と同じ形式なので、ブラウザで復号できる。
import { webcrypto as crypto } from 'node:crypto';

export const KDF_ITERATIONS = 200000;

const b64 = (buf) => Buffer.from(buf).toString('base64');
const unb64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));

async function deriveKey(passphrase, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptJson(obj, passphrase) {
  if (!passphrase || passphrase.length < 8) throw new Error('合言葉(DATA_PASSPHRASE)は8文字以上にしてください');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, KDF_ITERATIONS);
  const plain = new TextEncoder().encode(JSON.stringify(obj));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return { format: 'tokubai-check/aes-gcm/v1', kdf: 'PBKDF2-SHA256', iterations: KDF_ITERATIONS, salt: b64(salt), iv: b64(iv), data: b64(ct) };
}

export async function decryptJson(box, passphrase) {
  const key = await deriveKey(passphrase, unb64(box.salt), box.iterations || KDF_ITERATIONS);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.data));
  return JSON.parse(new TextDecoder().decode(plain));
}
