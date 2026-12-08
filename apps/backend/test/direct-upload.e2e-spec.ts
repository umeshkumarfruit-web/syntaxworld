import type { AccessContext } from '../src/access/access-context';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { BlobClient } from '../src/storage/blob.client';
import { FilesService } from '../src/storage/files.service';
import { createTestApp, createUser, createWorld, http, type TestUser, type World } from './fixtures';

type Tokens = { accessToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });

/** In-memory Vercel Blob: no network */
class FakeBlob {
  enabled = true;
  objects = new Map<string, Buffer>();
  removed: string[] = [];
  async presignPut(pathname: string) {
    return { url: `https://blob.test/put/${pathname}?sig=x`, expiresAt: new Date().toISOString() };
  }
  async presignGet(pathname: string) {
    return `https://blob.test/get/${pathname}?sig=y`;
  }
  async stat(pathname: string) {
    const b = this.objects.get(pathname);
    return b ? { size: b.length, contentType: 'application/octet-stream' } : null;
  }
  async readStart(pathname: string, bytes = 4096) {
    return this.objects.get(pathname)!.subarray(0, bytes);
  }
  async read(pathname: string) {
    return this.objects.get(pathname)!;
  }
  async sha256() {
    return 'a'.repeat(64);
  }
  async remove(pathname: string) {
    this.removed.push(pathname);
    this.objects.delete(pathname);
  }
}

// 8 MB "video": real MP4 header, rest padding (bigger than the 4.5 MB Vercel request limit)
const MP4 = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from('ftypisom', 'latin1'),
  Buffer.alloc(8 * 1024 * 1024),
]);

describe('Direct (Vercel Blob) upload for big files (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const blob = new FakeBlob();
  let W: World;
  let trainer: TestUser;
  let t: Tokens;

  const start = (fileName: string, sizeBytes: number) =>
    http(app).post('/api/v1/files/direct').set(auth(t)).send({ fileName, sizeBytes });
  const complete = (ticket: string, fileName: string) =>
    http(app).post('/api/v1/files/direct/complete').set(auth(t)).send({ ticket, fileName });
  const pathOf = (ticket: string) => ticket.split('~')[0];

  beforeAll(async () => {
    app = await createTestApp([], [{ provide: BlobClient, useValue: blob }]);
    prisma = app.get(PrismaService);
    W = await createWorld(prisma, 'blob');
    trainer = await createUser(prisma, W, 'trainer', W.branchA);
    t = (
      await http(app)
        .post('/api/v1/auth/login')
        .send({ instituteSlug: W.slug, identifier: trainer.email, password: trainer.password })
        .expect(200)
    ).body.data as Tokens;
  });

  afterAll(async () => {
    await app.close();
  });

  it('without a Blob store the app gets a clear 503', async () => {
    blob.enabled = false;
    try {
      const r = await start('lecture.mp4', MP4.length).expect(503);
      expect(r.body.error.code).toBe('BIG_UPLOADS_NOT_CONFIGURED');
    } finally {
      blob.enabled = true;
    }
  });

  it('refuses unknown types and files over the limit', async () => {
    expect((await start('setup.exe', 100).expect(422)).body.error.code).toBe(
      'FILE_TYPE_NOT_ALLOWED',
    );
    expect((await start('big.mp4', 500 * 1024 * 1024).expect(413)).body.error.code).toBe(
      'FILE_TOO_LARGE',
    );
  });

  it('8 MB video: presigned PUT -> complete -> file row -> media link redirects to Blob', async () => {
    const s = (await start('Lecture 1.mp4', MP4.length).expect(201)).body.data;
    expect(s.method).toBe('PUT');
    expect(s.headers['x-content-type']).toBe('video/mp4');
    expect(pathOf(s.ticket).startsWith(`${W.instituteId}/`)).toBe(true);

    // not uploaded yet
    expect((await complete(s.ticket, 'Lecture 1.mp4').expect(422)).body.error.code).toBe(
      'UPLOAD_NOT_FOUND',
    );

    blob.objects.set(pathOf(s.ticket), MP4);
    const f = (await complete(s.ticket, 'Lecture 1.mp4').expect(201)).body.data;
    expect(f).toMatchObject({ mimeType: 'video/mp4', sizeBytes: MP4.length });
    const row = await prisma.file.findUniqueOrThrow({ where: { id: f.id } });
    expect(row.storageDriver).toBe('blob');

    // retry after a lost response: same file, no duplicate
    const again = (await complete(s.ticket, 'Lecture 1.mp4').expect(201)).body.data;
    expect(again.id).toBe(f.id);

    // student's signed media link -> 302 to the private Blob URL (never streamed by the API)
    // separate login (phone) so revoking it below does not log out `t`
    await http(app)
      .post('/api/v1/auth/login')
      .send({ instituteSlug: W.slug, identifier: trainer.email, password: trainer.password })
      .expect(200);
    const sess = await prisma.authSession.findFirstOrThrow({
      where: { userId: trainer.id, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    const { url } = app
      .get(FilesService)
      .signMediaUrl({ sessionId: sess.id } as AccessContext, f.id);
    const m = await http(app).get(url).expect(302);
    expect(m.headers.location).toBe(`https://blob.test/get/${pathOf(s.ticket)}?sig=y`);

    // link is tied to the login session: after logout it stops working (even if shared)
    await prisma.authSession.update({ where: { id: sess.id }, data: { revokedAt: new Date() } });
    await http(app).get(url).expect(404);
  });

  it('bytes that do not match the name are deleted and refused', async () => {
    const s = (await start('fake.mp4', 2000).expect(201)).body.data;
    blob.objects.set(pathOf(s.ticket), Buffer.from('%PDF-1.7 not a video'));
    expect((await complete(s.ticket, 'fake.mp4').expect(422)).body.error.code).toBe(
      'FILE_TYPE_NOT_ALLOWED',
    );
    expect(blob.removed).toContain(pathOf(s.ticket));
  });

  it('a tampered or foreign ticket is refused', async () => {
    const s = (await start('notes.pdf', 2000).expect(201)).body.data;
    const [p, exp] = s.ticket.split('~');
    expect(
      (await complete(`${p}~${exp}~${'A'.repeat(43)}`, 'notes.pdf').expect(422)).body.error.code,
    ).toBe('UPLOAD_TICKET_INVALID');
    const other = await createUser(prisma, W, 'trainer', W.branchA);
    const t2 = (
      await http(app)
        .post('/api/v1/auth/login')
        .send({ instituteSlug: W.slug, identifier: other.email, password: other.password })
        .expect(200)
    ).body.data as Tokens;
    await http(app)
      .post('/api/v1/files/direct/complete')
      .set(auth(t2))
      .send({ ticket: s.ticket, fileName: 'notes.pdf' })
      .expect(422);
  });
});
