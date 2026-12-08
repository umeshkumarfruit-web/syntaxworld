import type { NestExpressApplication } from '@nestjs/platform-express';
import { hashPassword } from '../src/auth/password';
import { PrismaService } from '../src/database/prisma.service';
import {
  createTestApp,
  createUser,
  createWorld,
  http,
  login,
  TEST_PASSWORD,
  type TestUser,
  type World,
} from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
// Smallest valid MP4 header (ftyp box, brand isom)
const MP4 = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from('ftypisom', 'latin1'),
  Buffer.from([0, 0, 2, 0]),
  Buffer.from('isommp41', 'latin1'),
  Buffer.alloc(64),
]);

describe('Lectures (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let sa: Tokens, ta: Tokens, tb: Tokens, s1: Tokens, s3: Tokens;
  let s1Id: string;
  let batchA: string, batchB: string, lectureId: string;

  const api = (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, t: Tokens) =>
    http(app)[method](`/api/v1${path}`).set(auth(t));

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'lec');
    const saU = await createUser(prisma, A, 'super_admin');
    const taU = await createUser(prisma, A, 'trainer', A.branchA);
    const tbU = await createUser(prisma, A, 'trainer', A.branchB);
    for (const u of [taU, tbU]) {
      await prisma.staffProfile.create({
        data: {
          userId: u.id,
          instituteId: A.instituteId,
          staffType: 'trainer',
          fullName: `Trainer ${rnd()}`,
          employeeCode: `E${rnd()}`,
        },
      });
    }
    [sa, ta, tb] = await Promise.all([saU, taU, tbU].map((u) => login(app, A, u)));

    const course = (
      await api('post', '/courses', sa)
        .send({ code: `LC${rnd()}`, title: 'Web Development', baseFee: 5000, status: 'published' })
        .expect(201)
    ).body.data.id as string;
    const batch = async (branchId: string) => {
      const id = (
        await api('post', '/batches', sa)
          .send({
            branchId,
            code: `B${rnd()}`.slice(0, 8),
            name: 'Lecture batch',
            startDate: day(-3),
            capacity: 10,
            courseIds: [course],
          })
          .expect(201)
      ).body.data.id as string;
      await api('patch', `/batches/${id}`, sa).send({ status: 'running' }).expect(200);
      return id;
    };
    batchA = await batch(A.branchA);
    batchB = await batch(A.branchB);
    await api('post', `/batches/${batchA}/trainers`, sa).send({ trainerId: taU.id }).expect(201);
    await api('post', `/batches/${batchB}/trainers`, sa).send({ trainerId: tbU.id }).expect(201);

    const hash = await hashPassword(TEST_PASSWORD);
    const student = async (branchId: string, batchId: string) => {
      const id = (
        await api('post', '/students', sa)
          .send({
            branchId,
            fullName: 'Lecture Student',
            phone: `+9196${String(rnd()).padStart(8, '0')}`,
          })
          .expect(201)
      ).body.data.student.id as string;
      await api('post', '/enrollments', sa).send({ studentId: id, batchId }).expect(201);
      const email = `ls-${rnd()}@${A.slug}.test`;
      await prisma.user.update({
        where: { id },
        data: { email, passwordHash: hash, status: 'active' },
      });
      return {
        id,
        tokens: await login(app, A, { id, email, password: TEST_PASSWORD } as TestUser),
      };
    };
    const a = await student(A.branchA, batchA);
    s1Id = a.id;
    s1 = a.tokens;
    s3 = (await student(A.branchB, batchB)).tokens;
  });

  afterAll(async () => {
    await app.close();
  });

  it('trainer schedules a lecture only for an assigned batch; students of that batch are told', async () => {
    const at = new Date(Date.now() + 2 * 86_400_000).toISOString();
    await api('post', '/lms/lectures', ta)
      .send({ batchId: batchB, title: 'Not my batch', scheduledAt: at })
      .expect(403);
    await api('post', '/lms/lectures', s1)
      .send({ batchId: batchA, title: 'Student cannot', scheduledAt: at })
      .expect(403);
    await api('post', '/lms/lectures', ta)
      .send({ batchId: batchA, title: 'हिंदी', scheduledAt: at })
      .expect(400);

    const res = await api('post', '/lms/lectures', ta)
      .send({ batchId: batchA, title: 'HTML Forms', scheduledAt: at, durationMin: 60 })
      .expect(201);
    lectureId = res.body.data.id;
    expect(res.body.data).toMatchObject({ title: 'HTML Forms', durationMin: 60, recording: null });

    const note = await prisma.notification.findFirst({
      where: { userId: s1Id, title: 'New class scheduled' },
    });
    expect(note?.body).toContain('HTML Forms');

    const mine = await api('get', '/lms/lectures', ta).expect(200);
    expect(mine.body.data.map((l: { id: string }) => l.id)).toContain(lectureId);
    const other = await api('get', '/lms/lectures', tb).expect(200);
    expect(other.body.data.map((l: { id: string }) => l.id)).not.toContain(lectureId);
    await api('get', `/lms/lectures?batchId=${batchA}`, tb).expect(403);

    await api('patch', `/lms/lectures/${lectureId}`, tb).send({ title: 'Hijack' }).expect(403);
    await api('patch', `/lms/lectures/${lectureId}`, ta)
      .send({ title: 'HTML Forms and Inputs' })
      .expect(200);
  });

  it('recording: MP4 upload is published to the batch and playable by its students only', async () => {
    const pdf = (
      await http(app)
        .post('/api/v1/files')
        .set(auth(ta))
        .attach('file', Buffer.from('%PDF-1.4\n%%EOF\n'), 'notes.pdf')
        .expect(201)
    ).body.data.id as string;
    await api('put', `/lms/lectures/${lectureId}/recording`, ta).send({}).expect(422);
    await api('put', `/lms/lectures/${lectureId}/recording`, ta).send({ fileId: pdf }).expect(422);

    const video = (
      await http(app)
        .post('/api/v1/files')
        .set(auth(ta))
        .attach('file', MP4, 'class.mp4')
        .expect(201)
    ).body.data.id as string;
    await api('put', `/lms/lectures/${lectureId}/recording`, tb)
      .send({ fileId: video })
      .expect(403);
    const res = await api('put', `/lms/lectures/${lectureId}/recording`, ta)
      .send({ fileId: video })
      .expect(200);
    const rec = res.body.data.recording;
    expect(rec).toMatchObject({ hasFile: true, published: true });

    const list = await api('get', '/lms/student/lectures', s1).expect(200);
    const mine = list.body.data.find((l: { id: string }) => l.id === lectureId);
    expect(mine.recording.materialId).toBe(rec.materialId);
    await api('get', `/lms/materials/${rec.materialId}/media`, s1).expect(200);

    const outsider = await api('get', '/lms/student/lectures', s3).expect(200);
    expect(outsider.body.data.map((l: { id: string }) => l.id)).not.toContain(lectureId);
    await api('get', `/lms/materials/${rec.materialId}/media`, s3).expect(404);

    // Replacing with a link keeps the same material
    const again = await api('put', `/lms/lectures/${lectureId}/recording`, ta)
      .send({ externalUrl: 'https://videos.example.com/html-forms' })
      .expect(200);
    expect(again.body.data.recording).toMatchObject({
      materialId: rec.materialId,
      hasFile: false,
      externalUrl: 'https://videos.example.com/html-forms',
    });
    // the replaced video file is freed (no storage left behind)
    expect((await prisma.file.findUniqueOrThrow({ where: { id: video } })).deletedAt).toBeTruthy();
  });

  it('removing the recording hides it from students; deleting the lecture removes it', async () => {
    const video2 = (
      await http(app)
        .post('/api/v1/files')
        .set(auth(ta))
        .attach('file', MP4, 'class-2.mp4')
        .expect(201)
    ).body.data.id as string;
    await api('put', `/lms/lectures/${lectureId}/recording`, ta)
      .send({ fileId: video2 })
      .expect(200);
    const r = await api('delete', `/lms/lectures/${lectureId}/recording`, ta).expect(200);
    // trainer deleted the video: the file itself is gone too
    expect((await prisma.file.findUniqueOrThrow({ where: { id: video2 } })).deletedAt).toBeTruthy();
    expect(r.body.data.recording).toBeNull();
    const list = await api('get', '/lms/student/lectures', s1).expect(200);
    expect(list.body.data.find((l: { id: string }) => l.id === lectureId).recording).toBeNull();

    await api('delete', `/lms/lectures/${lectureId}`, tb).expect(403);
    await api('delete', `/lms/lectures/${lectureId}`, ta).expect(204);
    const after = await api('get', '/lms/student/lectures', s1).expect(200);
    expect(after.body.data.map((l: { id: string }) => l.id)).not.toContain(lectureId);
    expect(
      await prisma.auditLog.count({ where: { entityType: 'lecture', entityId: lectureId } }),
    ).toBeGreaterThanOrEqual(4);
  });
});
