import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { connect } from 'node:net';
import { ApiError } from '../common/api-error';
import type { Env } from '../config/env';

const CHUNK = 64 * 1024;
const TIMEOUT_MS = 30_000;

/**
 * Antivirus: ClamAV daemon (clamd) se INSTREAM scan. CLAMAV_HOST set na ho toh band
 * (pehle jaisa: sirf file type magic-bytes check).
 * Set hai aur clamd na mile -> upload mana (fail closed): bina scan file save nahi hoti.
 * Docker: `docker run -d -p 3310:3310 clamav/clamav`
 */
@Injectable()
export class VirusScanner {
  private readonly logger = new Logger('VirusScan');
  private readonly host?: string;
  private readonly port: number;

  constructor(config: ConfigService<Env, true>) {
    this.host = config.get('CLAMAV_HOST', { infer: true });
    this.port = config.get('CLAMAV_PORT', { infer: true });
  }

  get enabled(): boolean {
    return !!this.host;
  }

  /** Virus mila -> 422 FILE_INFECTED. clamd nahi mila -> 503. Band hai -> kuch nahi. */
  async assertClean(data: Buffer): Promise<void> {
    if (!this.host) return;
    let reply: string;
    try {
      reply = await this.instream(data);
    } catch (e) {
      this.logger.error(`clamd unreachable: ${(e as Error).message}`);
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'SCANNER_UNAVAILABLE',
        'Files cannot be checked for viruses right now. Please try again later.',
      );
    }
    if (/FOUND$/.test(reply)) {
      this.logger.warn(`Infected upload refused: ${reply}`);
      throw ApiError.unprocessable('FILE_INFECTED', 'This file contains a virus and was refused.');
    }
    if (!/OK$/.test(reply)) {
      this.logger.error(`clamd error: ${reply}`);
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'SCANNER_UNAVAILABLE',
        'Files cannot be checked for viruses right now. Please try again later.',
      );
    }
  }

  private instream(data: Buffer): Promise<string> {
    return new Promise((resolve, reject) => {
      const sock = connect({ host: this.host, port: this.port });
      const parts: Buffer[] = [];
      sock.setTimeout(TIMEOUT_MS, () => sock.destroy(new Error('timeout')));
      sock.on('error', reject);
      sock.on('data', (d) => parts.push(d));
      sock.on('end', () =>
        resolve(Buffer.concat(parts).toString('utf8').replace(/\0/g, '').trim()),
      );
      sock.on('connect', () => {
        sock.write('zINSTREAM\0');
        for (let i = 0; i < data.length; i += CHUNK) {
          const piece = data.subarray(i, i + CHUNK);
          const len = Buffer.alloc(4);
          len.writeUInt32BE(piece.length);
          sock.write(len);
          sock.write(piece);
        }
        sock.end(Buffer.alloc(4)); // zero-length chunk = end of stream
      });
    });
  }
}
