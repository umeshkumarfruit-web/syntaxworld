import { createSign } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

export type PushMessage = {
  title: string;
  body: string;
  /** Sirf ids/route (string values). Koi personal data nahi */
  data: Record<string, string>;
};

/** ok = gaya; invalid = token mar chuka (app uninstall / logout) -> hata do; error = baad mein */
export type PushResult = 'ok' | 'invalid' | 'error';

/** Android notification channel: app isi id se high-importance channel banata hai */
export const ANDROID_CHANNEL_ID = 'syntax_alerts';

const b64url = (b: Buffer | string) =>
  Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/**
 * Firebase Cloud Messaging HTTP v1, bina SDK. Service account se khud JWT sign karke
 * Google OAuth access token leta hai (55 min cache). Config na ho toh `enabled` false.
 */
@Injectable()
export class FcmClient {
  private readonly logger = new Logger(FcmClient.name);
  private readonly sa: ServiceAccount | null;
  private token: { value: string; until: number } | null = null;

  constructor(config: ConfigService<Env, true>) {
    this.sa = FcmClient.parse(config.get('FCM_SERVICE_ACCOUNT_B64', { infer: true }));
  }

  static parse(b64: string | undefined): ServiceAccount | null {
    if (!b64) return null;
    try {
      const j = JSON.parse(Buffer.from(b64, 'base64').toString('utf8')) as Partial<ServiceAccount>;
      if (!j.project_id || !j.client_email || !j.private_key) return null;
      return { project_id: j.project_id, client_email: j.client_email, private_key: j.private_key };
    } catch {
      return null;
    }
  }

  get enabled(): boolean {
    return this.sa !== null;
  }

  private async accessToken(sa: ServiceAccount): Promise<string> {
    const now = Date.now();
    if (this.token && this.token.until > now) return this.token.value;
    const iat = Math.floor(now / 1000);
    const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = b64url(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        iat,
        exp: iat + 3600,
      }),
    );
    const signer = createSign('RSA-SHA256');
    signer.update(`${head}.${claims}`);
    const jwt = `${head}.${claims}.${b64url(signer.sign(sa.private_key))}`;
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`Google token ${r.status}`);
    const j = (await r.json()) as { access_token: string; expires_in?: number };
    this.token = {
      value: j.access_token,
      until: now + Math.min(j.expires_in ?? 3600, 3300) * 1000,
    };
    return j.access_token;
  }

  async send(deviceToken: string, m: PushMessage): Promise<PushResult> {
    const sa = this.sa;
    if (!sa) return 'error';
    try {
      const access = await this.accessToken(sa);
      const r = await fetch(
        `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`,
        {
          method: 'POST',
          headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            message: {
              token: deviceToken,
              notification: { title: m.title, body: m.body },
              data: m.data,
              android: {
                priority: 'high',
                notification: {
                  channel_id: ANDROID_CHANNEL_ID,
                  sound: 'default',
                  default_vibrate_timings: true,
                  notification_priority: 'PRIORITY_HIGH',
                  visibility: 'PUBLIC',
                },
              },
              apns: { payload: { aps: { sound: 'default' } } },
            },
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (r.ok) return 'ok';
      const text = await r.text();
      if (r.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(text)) {
        return 'invalid';
      }
      if (r.status === 400 && /INVALID_ARGUMENT/.test(text) && /token/i.test(text))
        return 'invalid';
      if (r.status === 401) this.token = null;
      this.logger.warn(`FCM send ${r.status}: ${text.slice(0, 200)}`);
      return 'error';
    } catch (e) {
      this.logger.warn(`FCM send failed: ${(e as Error).message}`);
      return 'error';
    }
  }
}
