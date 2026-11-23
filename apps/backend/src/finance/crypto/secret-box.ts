import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { ApiError } from '../../common/api-error';
import type { Env } from '../../config/env';

/**
 * Payment gateway secrets ke liye AES-256-GCM encryption.
 *
 * Format: `swenc1.<kid>.<iv>.<tag>.<ciphertext>` (base64url). `kid` = key ka fingerprint,
 * isliye key rotation ke dauran purani key se bhi decrypt ho sakta hai (PAYMENT_SECRETS_KEY_PREVIOUS).
 * `aad` (jaise "<instituteId>:<branchId>:<env>:key_secret") ciphertext ko us row se baandh deta hai:
 * ek branch ka encrypted secret copy karke doosri branch mein chipkaya toh decrypt fail hoga.
 *
 * Plain secret kabhi log / audit / API response mein nahi jaata.
 */
const PREFIX = 'swenc1';

interface Key {
  kid: string;
  key: Buffer;
}

function toKey(b64: string): Key {
  const key = Buffer.from(b64, 'base64');
  if (key.length !== 32) throw new Error('payment secrets key must be 32 bytes');
  return { key, kid: createHash('sha256').update(key).digest('hex').slice(0, 8) };
}

export class SecretBoxCore {
  private readonly current: Key | null;
  private readonly all: Map<string, Key>;

  constructor(currentB64?: string, previousB64?: string) {
    this.current = currentB64 ? toKey(currentB64) : null;
    this.all = new Map();
    for (const k of [this.current, previousB64 ? toKey(previousB64) : null]) {
      if (k) this.all.set(k.kid, k);
    }
  }

  get configured(): boolean {
    return this.current !== null;
  }

  private require(): Key {
    if (!this.current) {
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'PAYMENT_SECRETS_NOT_CONFIGURED',
        'Payment secret encryption is not configured on the server',
      );
    }
    return this.current;
  }

  encrypt(plain: string, aad: string): string {
    const k = this.require();
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', k.key, iv);
    c.setAAD(Buffer.from(aad, 'utf8'));
    const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    const tag = c.getAuthTag();
    return [
      PREFIX,
      k.kid,
      iv.toString('base64url'),
      tag.toString('base64url'),
      ct.toString('base64url'),
    ].join('.');
  }

  decrypt(blob: string, aad: string): string {
    this.require();
    const parts = blob.split('.');
    if (parts.length !== 5 || parts[0] !== PREFIX) throw this.unreadable();
    const k = this.all.get(parts[1]);
    if (!k) throw this.unreadable();
    try {
      const d = createDecipheriv('aes-256-gcm', k.key, Buffer.from(parts[2], 'base64url'));
      d.setAAD(Buffer.from(aad, 'utf8'));
      d.setAuthTag(Buffer.from(parts[3], 'base64url'));
      return Buffer.concat([d.update(Buffer.from(parts[4], 'base64url')), d.final()]).toString(
        'utf8',
      );
    } catch {
      throw this.unreadable();
    }
  }

  /** true = purani key se encrypted hai, rotation script ise naya karegi */
  needsRotation(blob: string): boolean {
    return blob.split('.')[1] !== this.current?.kid;
  }

  private unreadable(): ApiError {
    // Detail jaan-boojh kar nahi: kaunsi key / kya galat hua, ye client ko nahi batate
    return new ApiError(
      HttpStatus.INTERNAL_SERVER_ERROR,
      'PAYMENT_SECRET_UNREADABLE',
      'A stored payment credential could not be read. Please re-enter the credentials.',
    );
  }
}

@Injectable()
export class SecretBox extends SecretBoxCore {
  constructor(config: ConfigService<Env, true>) {
    super(
      config.get('PAYMENT_SECRETS_KEY', { infer: true }),
      config.get('PAYMENT_SECRETS_KEY_PREVIOUS', { infer: true }),
    );
  }
}
