import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { appendFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ApiError } from '../common/api-error';
import type { Env } from '../config/env';

/**
 * WhatsApp OTP (Meta WhatsApp Cloud API, "Authentication" template).
 * Config na ho: MESSAGE_DRIVER=dev-outbox par local file mein likhta hai (sirf dev), warna 503.
 * Code kabhi log nahi hota.
 */
@Injectable()
export class WhatsAppSender {
  private readonly logger = new Logger('WhatsAppSender');
  private readonly token?: string;
  private readonly phoneNumberId?: string;
  private readonly template?: string;
  private readonly lang: string;
  private readonly version: string;
  private readonly devOutbox: boolean;
  private readonly outboxDir: string;

  constructor(config: ConfigService<Env, true>) {
    this.token = config.get('WHATSAPP_ACCESS_TOKEN', { infer: true });
    this.phoneNumberId = config.get('WHATSAPP_PHONE_NUMBER_ID', { infer: true });
    this.template = config.get('WHATSAPP_OTP_TEMPLATE', { infer: true });
    this.lang = config.get('WHATSAPP_TEMPLATE_LANG', { infer: true });
    this.version = config.get('WHATSAPP_API_VERSION', { infer: true });
    this.devOutbox = config.get('MESSAGE_DRIVER', { infer: true }) === 'dev-outbox';
    this.outboxDir = resolve(config.get('STORAGE_LOCAL_DIR', { infer: true }), 'dev-outbox');
  }

  private get live(): boolean {
    return Boolean(this.token && this.phoneNumberId && this.template);
  }

  get enabled(): boolean {
    return this.live || this.devOutbox;
  }

  /** [to] E.164 (+9198...). Fail hone par ApiError (502/503). */
  async sendOtp(to: string, code: string): Promise<void> {
    if (!this.live) {
      if (!this.devOutbox) {
        throw new ApiError(
          HttpStatus.SERVICE_UNAVAILABLE,
          'WHATSAPP_NOT_CONFIGURED',
          'WhatsApp is not set up on the server, so the OTP cannot be sent',
        );
      }
      await mkdir(this.outboxDir, { recursive: true });
      const line = JSON.stringify({
        at: new Date().toISOString(),
        channel: 'whatsapp',
        to,
        template: 'action_otp',
        vars: { code },
      });
      await appendFile(join(this.outboxDir, 'messages.jsonl'), line + '\n', { mode: 0o600 });
      this.logger.log('WhatsApp OTP written to dev outbox');
      return;
    }
    const url = `https://graph.facebook.com/${this.version}/${this.phoneNumberId}/messages`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: to.replace(/^\+/, ''),
          type: 'template',
          template: {
            name: this.template,
            language: { code: this.lang },
            components: [
              { type: 'body', parameters: [{ type: 'text', text: code }] },
              // Authentication template ka copy-code button
              {
                type: 'button',
                sub_type: 'url',
                index: '0',
                parameters: [{ type: 'text', text: code }],
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      this.logger.error('WhatsApp API unreachable');
      throw new ApiError(
        HttpStatus.BAD_GATEWAY,
        'WHATSAPP_SEND_FAILED',
        'Could not reach WhatsApp. Try again',
      );
    }
    if (!res.ok) {
      // Meta ka error code/message log karo (token / code nahi)
      const body = (await res.json().catch(() => ({}))) as {
        error?: { code?: number; message?: string };
      };
      this.logger.error(
        `WhatsApp send failed: HTTP ${res.status} code=${body.error?.code} ${body.error?.message ?? ''}`,
      );
      throw new ApiError(
        HttpStatus.BAD_GATEWAY,
        'WHATSAPP_SEND_FAILED',
        'WhatsApp did not accept the OTP message. Check the number is on WhatsApp and the server WhatsApp settings',
      );
    }
  }
}
