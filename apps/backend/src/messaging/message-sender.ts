import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { appendFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Env } from '../config/env';

export interface OutgoingMessage {
  channel: 'email' | 'sms';
  to: string;
  template: 'password_reset';
  /** Template ke variables (jaise reset token). Kabhi console log nahi hote. */
  vars: Record<string, string>;
}

/**
 * SMS / email bhejne ki abstraction. Phase 3 mein koi paid provider nahi (₹0):
 *  - none:       kuch nahi bhejta (production default jab tak provider na jude)
 *  - dev-outbox: storage/dev-outbox/messages.jsonl mein likhta hai (sirf local development;
 *                production mein env validation isse rok deta hai)
 * Baad mein: MSG91 / SES / SMTP driver yahin judega.
 */
@Injectable()
export class MessageSender {
  private readonly logger = new Logger('MessageSender');
  private readonly driver: Env['MESSAGE_DRIVER'];
  private readonly outboxDir: string;

  constructor(config: ConfigService<Env, true>) {
    this.driver = config.get('MESSAGE_DRIVER', { infer: true });
    this.outboxDir = resolve(config.get('STORAGE_LOCAL_DIR', { infer: true }), 'dev-outbox');
  }

  get enabled(): boolean {
    return this.driver !== 'none';
  }

  async send(msg: OutgoingMessage): Promise<void> {
    if (this.driver === 'none') {
      // Sirf event log - recipient/token nahi
      this.logger.warn(`Message "${msg.template}" not sent: MESSAGE_DRIVER=none`);
      return;
    }
    await mkdir(this.outboxDir, { recursive: true });
    const line = JSON.stringify({ at: new Date().toISOString(), ...msg }) + '\n';
    await appendFile(join(this.outboxDir, 'messages.jsonl'), line, { mode: 0o600 });
    this.logger.log(`Message "${msg.template}" written to dev outbox`);
  }
}
