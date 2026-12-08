import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { appendFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createTransport, type Transporter } from 'nodemailer';
import type { Env } from '../config/env';

export interface OutgoingMessage {
  channel: 'email' | 'sms';
  to: string;
  template: 'password_reset' | 'email_verification';
  /** Template ke variables (jaise reset code). Kabhi console log nahi hote. */
  vars: Record<string, string>;
}

/**
 * SMS / email bhejne ki abstraction:
 *  - none:       kuch nahi bhejta
 *  - dev-outbox: storage/dev-outbox/messages.jsonl (sirf local development / tests)
 *  - smtp:       asli email (Gmail app password / Brevo / Zoho...). SMS abhi nahi.
 */
@Injectable()
export class MessageSender {
  private readonly logger = new Logger('MessageSender');
  private readonly driver: Env['MESSAGE_DRIVER'];
  private readonly outboxDir: string;
  private readonly mailer?: Transporter;
  private readonly from?: string;

  constructor(config: ConfigService<Env, true>) {
    this.driver = config.get('MESSAGE_DRIVER', { infer: true });
    this.outboxDir = resolve(config.get('STORAGE_LOCAL_DIR', { infer: true }), 'dev-outbox');
    if (this.driver === 'smtp') {
      const port = config.get('SMTP_PORT', { infer: true });
      const user = config.get('SMTP_USER', { infer: true });
      this.mailer = createTransport({
        host: config.get('SMTP_HOST', { infer: true }),
        port,
        secure: port === 465,
        auth: { user, pass: config.get('SMTP_PASS', { infer: true }) },
      });
      this.from = config.get('SMTP_FROM', { infer: true }) ?? user;
    }
  }

  get enabled(): boolean {
    return this.driver !== 'none';
  }

  /** Is channel par sach mein bhej sakte hain? (smtp = sirf email) */
  canSend(channel: OutgoingMessage['channel']): boolean {
    if (this.driver === 'none') return false;
    return this.driver === 'smtp' ? channel === 'email' : true;
  }

  async send(msg: OutgoingMessage): Promise<void> {
    if (!this.canSend(msg.channel) || !msg.to) {
      // Sirf event log - recipient/code nahi
      this.logger.warn(`Message "${msg.template}" not sent: no ${msg.channel} provider`);
      return;
    }
    if (this.mailer) {
      const { subject, text } = render(msg);
      await this.mailer.sendMail({ from: this.from, to: msg.to, subject, text });
      this.logger.log(`Message "${msg.template}" emailed`);
      return;
    }
    await mkdir(this.outboxDir, { recursive: true });
    const line = JSON.stringify({ at: new Date().toISOString(), ...msg }) + '\n';
    await appendFile(join(this.outboxDir, 'messages.jsonl'), line, { mode: 0o600 });
    this.logger.log(`Message "${msg.template}" written to dev outbox`);
  }
}

function render(msg: OutgoingMessage): { subject: string; text: string } {
  const v = msg.vars;
  if (msg.template === 'email_verification') {
    return {
      subject: `Your Syntax World verification code: ${v.code}`,
      text: [
        'Hello,',
        '',
        `Your email verification code is: ${v.code}`,
        '',
        `Enter it in the app to finish creating your account. It works for ${v.expiresInMinutes} minutes and only once.`,
        'If you did not try to create an account, ignore this email.',
        '',
        '- Syntax World',
      ].join('\n'),
    };
  }
  return {
    subject: `Your password reset code: ${v.code}`,
    text: [
      'Hello,',
      '',
      `Your password reset code is: ${v.code}`,
      '',
      `Enter it in the app to set a new password. It works for ${v.expiresInMinutes} minutes and only once.`,
      'If you did not ask for this, ignore this email; your password stays the same.',
      '',
      '- Syntax World',
    ].join('\n'),
  };
}
