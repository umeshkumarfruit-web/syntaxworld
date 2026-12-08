import type { ConfigService } from '@nestjs/config';
import { createServer, type AddressInfo, type Server } from 'node:net';
import type { Env } from '../config/env';
import { VirusScanner } from './virus-scanner';

/** Chhota nakli clamd: "EICAR" bytes dikhe toh FOUND, warna OK */
function fakeClamd(): Promise<Server> {
  return new Promise((resolve) => {
    const srv = createServer((sock) => {
      const parts: Buffer[] = [];
      sock.on('data', (d) => parts.push(d));
      sock.on('end', () => {
        const all = Buffer.concat(parts).toString('latin1');
        sock.end(all.includes('EICAR') ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

const scanner = (host: string | undefined, port: number) =>
  new VirusScanner({
    get: (k: keyof Env) => (k === 'CLAMAV_HOST' ? host : port),
  } as unknown as ConfigService<Env, true>);

describe('VirusScanner', () => {
  let srv: Server;
  let port: number;
  beforeAll(async () => {
    srv = await fakeClamd();
    port = (srv.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => srv.close(() => r())));

  it('is off without CLAMAV_HOST', async () => {
    const s = scanner(undefined, 3310);
    expect(s.enabled).toBe(false);
    await expect(s.assertClean(Buffer.from('EICAR'))).resolves.toBeUndefined();
  });

  it('passes a clean file and refuses an infected one', async () => {
    const s = scanner('127.0.0.1', port);
    await expect(s.assertClean(Buffer.alloc(200_000, 1))).resolves.toBeUndefined();
    await expect(s.assertClean(Buffer.from('xx EICAR xx'))).rejects.toMatchObject({
      code: 'FILE_INFECTED',
    });
  });

  it('refuses uploads when clamd is down (fail closed)', async () => {
    const s = scanner('127.0.0.1', 1);
    await expect(s.assertClean(Buffer.from('a'))).rejects.toMatchObject({
      code: 'SCANNER_UNAVAILABLE',
    });
  });
});
