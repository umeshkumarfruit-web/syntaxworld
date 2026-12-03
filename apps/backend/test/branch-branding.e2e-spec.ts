import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake-png-body'),
]);

describe('Branch branding: own name + logo in the Branch Admin panel (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let sa: Tokens, baA: Tokens, baB: Tokens, accA: Tokens;

  const upload = async (t: Tokens, data: Buffer, name: string) =>
    (await http(app).post('/api/v1/files').set(auth(t)).attach('file', data, name).expect(201)).body
      .data.id as string;
  const me = async (t: Tokens) =>
    (await http(app).get('/api/v1/auth/me').set(auth(t)).expect(200)).body.data as {
      branding: { name: string; logoFileId: string | null; color: string | null } | null;
    };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'brd');
    sa = await login(app, A, await createUser(prisma, A, 'super_admin'));
    baA = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    baB = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchB));
    accA = await login(app, A, await createUser(prisma, A, 'accountant', A.branchA));
  });

  afterAll(async () => {
    await app.close();
  });

  it('Super Admin sets a branch name and logo; that branch panel shows it, others do not', async () => {
    expect((await me(baA)).branding).toBeNull();

    const logo = await upload(sa, PNG, 'rohit.png');
    const res = await http(app)
      .patch(`/api/v1/branches/${A.branchA}`)
      .set(auth(sa))
      .send({ brandName: '  Rohit Classes ', logoFileId: logo, brandColor: '#e11d48' })
      .expect(200);
    expect(res.body.data).toMatchObject({
      brandName: 'Rohit Classes',
      logoFileId: logo,
      brandColor: '#E11D48',
    });

    const brand = { name: 'Rohit Classes', logoFileId: logo, color: '#E11D48' };
    expect((await me(baA)).branding).toEqual(brand);
    expect((await me(accA)).branding).toEqual(brand);

    // Student (home branch A) aur trainer (branch A) ko bhi wahi branding
    const email = `brs-${Date.now()}@a.test`;
    const st = (
      await http(app)
        .post('/api/v1/students')
        .set(auth(sa))
        .send({ branchId: A.branchA, fullName: 'Brand Student', email })
        .expect(201)
    ).body.data as { temporaryPassword: string };
    const stT = await login(app, A, { email, password: st.temporaryPassword } as never);
    expect((await me(stT)).branding).toEqual(brand);
    await http(app).get(`/api/v1/files/${logo}/content`).set(auth(stT)).expect(200);
    const trT = await login(app, A, await createUser(prisma, A, 'trainer', A.branchA));
    expect((await me(trT)).branding).toEqual(brand);
    expect((await me(baB)).branding).toBeNull();
    expect((await me(sa)).branding).toBeNull();

    // Accountant (admin nahi) bhi logo dekh sakta hai
    await http(app).get(`/api/v1/files/${logo}/content`).set(auth(accA)).expect(200);
  });

  it('full branch edit is Super Admin only; logo must be an image; null clears it', async () => {
    await http(app)
      .patch(`/api/v1/branches/${A.branchA}`)
      .set(auth(baA))
      .send({ brandName: 'My Own Name' })
      .expect(403);

    const pdf = await upload(sa, Buffer.from('%PDF-1.4\n'), 'x.pdf');
    const bad = await http(app)
      .patch(`/api/v1/branches/${A.branchA}`)
      .set(auth(sa))
      .send({ logoFileId: pdf })
      .expect(422);
    expect(bad.body.error.code).toBe('LOGO_NOT_IMAGE');
    await http(app)
      .patch(`/api/v1/branches/${A.branchA}`)
      .set(auth(sa))
      .send({ brandColor: 'red' })
      .expect(400);

    await http(app)
      .patch(`/api/v1/branches/${A.branchA}`)
      .set(auth(sa))
      .send({ brandName: null, logoFileId: null, brandColor: null })
      .expect(200);
    expect((await me(baA)).branding).toBeNull();
  });

  it('Branch Admin edits own branch name, contact and branding; not code, status or other branches', async () => {
    const r = await http(app)
      .patch(`/api/v1/branches/${A.branchA}/profile`)
      .set(auth(baA))
      .send({
        name: 'Rohit Main',
        phone: '9876543210',
        brandName: 'Rohit Classes',
        brandColor: '#16a34a',
      })
      .expect(200);
    expect(r.body.data).toMatchObject({
      name: 'Rohit Main',
      brandName: 'Rohit Classes',
      brandColor: '#16A34A',
    });
    expect((await me(baA)).branding).toMatchObject({ name: 'Rohit Classes', color: '#16A34A' });

    await http(app)
      .patch(`/api/v1/branches/${A.branchA}/profile`)
      .set(auth(baA))
      .send({ code: 'HACK' })
      .expect(400);
    await http(app)
      .patch(`/api/v1/branches/${A.branchA}/profile`)
      .set(auth(baA))
      .send({ isActive: false })
      .expect(400);
    await http(app)
      .patch(`/api/v1/branches/${A.branchB}/profile`)
      .set(auth(baA))
      .send({ brandName: 'Taken' })
      .expect(404);
    await http(app)
      .patch(`/api/v1/branches/${A.branchA}/profile`)
      .set(auth(accA))
      .send({ brandName: 'Accountant' })
      .expect(403);
    await http(app)
      .patch(`/api/v1/branches/${A.branchA}/profile`)
      .set(auth(baA))
      .send({ brandName: null, brandColor: null })
      .expect(200);
  });
});
