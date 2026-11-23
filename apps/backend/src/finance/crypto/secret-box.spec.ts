import { randomBytes } from 'node:crypto';
import { SecretBoxCore } from './secret-box';

const k = () => randomBytes(32).toString('base64');

describe('SecretBox (AES-256-GCM)', () => {
  const key1 = k();
  const key2 = k();

  it('round-trips and never contains the plain secret', () => {
    const box = new SecretBoxCore(key1);
    const blob = box.encrypt('rzp-secret-value-123', 'i:b:test:key_secret');
    expect(blob.startsWith('swenc1.')).toBe(true);
    expect(blob).not.toContain('rzp-secret-value-123');
    expect(box.decrypt(blob, 'i:b:test:key_secret')).toBe('rzp-secret-value-123');
  });

  it('uses a fresh IV each time', () => {
    const box = new SecretBoxCore(key1);
    expect(box.encrypt('same', 'a')).not.toBe(box.encrypt('same', 'a'));
  });

  it('fails when the ciphertext is moved to another branch (AAD)', () => {
    const box = new SecretBoxCore(key1);
    const blob = box.encrypt('secret', 'i:branchA:test:key_secret');
    expect(() => box.decrypt(blob, 'i:branchB:test:key_secret')).toThrow(
      expect.objectContaining({ code: 'PAYMENT_SECRET_UNREADABLE' }),
    );
  });

  it('fails on tampering', () => {
    const box = new SecretBoxCore(key1);
    const parts = box.encrypt('secret', 'a').split('.');
    const ct = Buffer.from(parts[4], 'base64url');
    ct[0] ^= 1;
    parts[4] = ct.toString('base64url');
    expect(() => box.decrypt(parts.join('.'), 'a')).toThrow(
      expect.objectContaining({ code: 'PAYMENT_SECRET_UNREADABLE' }),
    );
  });

  it('decrypts with the previous key during rotation and flags it', () => {
    const old = new SecretBoxCore(key1);
    const blob = old.encrypt('secret', 'a');
    const rotated = new SecretBoxCore(key2, key1);
    expect(rotated.decrypt(blob, 'a')).toBe('secret');
    expect(rotated.needsRotation(blob)).toBe(true);
    expect(rotated.needsRotation(rotated.encrypt('secret', 'a'))).toBe(false);
    // Purani key hata di toh purana blob nahi padha jayega
    expect(() => new SecretBoxCore(key2).decrypt(blob, 'a')).toThrow(
      expect.objectContaining({ code: 'PAYMENT_SECRET_UNREADABLE' }),
    );
  });

  it('refuses to work without a key', () => {
    const box = new SecretBoxCore();
    expect(box.configured).toBe(false);
    expect(() => box.encrypt('x', 'a')).toThrow(
      expect.objectContaining({ code: 'PAYMENT_SECRETS_NOT_CONFIGURED' }),
    );
  });
});
