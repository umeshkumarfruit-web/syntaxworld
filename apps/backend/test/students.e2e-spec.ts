import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const YEAR = new Date().getFullYear();
const uniq = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

describe('Students / admission (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let B: World;
  let saA: Tokens, baA: Tokens, saB: Tokens, trA: Tokens, trOther: Tokens;
  let trainerId: string;

  const admit = (t: Tokens, body: Record<string, unknown>) =>
    http(app).post('/api/v1/students').set(auth(t)).send(body);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'sa');
    B = await createWorld(prisma, 'sb');
    saA = await login(app, A, await createUser(prisma, A, 'super_admin'));
    baA = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    saB = await login(app, B, await createUser(prisma, B, 'super_admin'));

    // Trainer with a staff profile (needed for trainer_assignments)
    const t = await createUser(prisma, A, 'trainer', A.branchA);
    await prisma.staffProfile.create({
      data: {
        userId: t.id,
        instituteId: A.instituteId,
        employeeCode: `EMP-S-${Math.floor(Math.random() * 1e8)}`,
        fullName: 'Trainer S',
        staffType: 'trainer',
      },
    });
    trainerId = t.id;
    trA = await login(app, A, t);
    trOther = await login(app, A, await createUser(prisma, A, 'trainer', A.branchA));
  });

  afterAll(async () => {
    await app.close();
  });

  describe('admission', () => {
    it('BA admits in own branch: Student ID, temp password once, guardian, audit', async () => {
      const email = `stu-${uniq()}@a.test`;
      const res = await admit(baA, {
        branchId: A.branchA,
        fullName: 'Aman Verma',
        email,
        phone: '98765 43210',
        dob: '2008-05-14',
        gender: 'male',
        address: 'Delhi',
        guardian: { name: 'Ramesh Verma', phone: '9811111111', relation: 'father' },
      }).expect(201);
      const { student, temporaryPassword } = res.body.data;
      expect(student.studentCode).toBe(`STU-BRA-${YEAR}-00001`);
      expect(student).toMatchObject({
        fullName: 'Aman Verma',
        phone: '+919876543210',
        dob: '2008-05-14',
        homeBranch: { id: A.branchA, code: 'BRA' },
      });
      expect(student.guardians).toEqual([
        expect.objectContaining({ phone: '+919811111111', relation: 'father', isPrimary: true }),
      ]);
      expect(typeof temporaryPassword).toBe('string');
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$argon2/);

      const tok = await login(app, A, { id: student.id, email, password: temporaryPassword });
      const me = await http(app).get('/api/v1/auth/me').set(auth(tok)).expect(200);
      expect(me.body.data.roles.map((r: { key: string }) => r.key)).toEqual(['student']);
      expect(
        await prisma.auditLog.count({
          where: { action: 'student.admitted', entityId: student.id },
        }),
      ).toBe(1);
    });

    it('Student IDs stay unique and sequential under concurrent admissions', async () => {
      const results = await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          admit(saA, {
            branchId: A.branchA,
            fullName: `Parallel ${i}`,
            email: `p${i}-${uniq()}@a.test`,
          }),
        ),
      );
      for (const r of results) expect(r.status).toBe(201);
      const codes = results.map((r) => r.body.data.student.studentCode as string).sort();
      expect(new Set(codes).size).toBe(6);
      expect(codes).toEqual(
        [2, 3, 4, 5, 6, 7].map((n) => `STU-BRA-${YEAR}-${String(n).padStart(5, '0')}`),
      );
      // Branch B has its own counter
      const b = await admit(saA, {
        branchId: A.branchB,
        fullName: 'In B',
        phone: '9000000001',
      }).expect(201);
      expect(b.body.data.student.studentCode).toBe(`STU-BRB-${YEAR}-00001`);
    });

    it('rejects wrong scope, wrong tenant, trainers, and missing contact', async () => {
      const r = await admit(baA, {
        branchId: A.branchB,
        fullName: 'X Y',
        phone: '9000000002',
      }).expect(403);
      expect(r.body.error.code).toBe('BRANCH_SCOPE_DENIED');
      await admit(saA, { branchId: B.branchA, fullName: 'X Y', phone: '9000000003' }).expect(404);
      await admit(trA, { branchId: A.branchA, fullName: 'X Y', phone: '9000000004' }).expect(403);
      await admit(saA, { branchId: A.branchA, fullName: 'No Contact' }).expect(400);
      await admit(saA, { branchId: A.branchA, fullName: 'Bad', phone: '12' }).expect(400);
      await admit(saA, {
        branchId: A.branchA,
        fullName: 'Smuggle',
        phone: '9000000005',
        instituteId: B.instituteId,
      }).expect(400);
    });

    it('saves the passport photo given at admission (and refuses non-images / other tenants)', async () => {
      const upload = async (t: Tokens, data: Buffer, name: string) =>
        (await http(app).post('/api/v1/files').set(auth(t)).attach('file', data, name).expect(201))
          .body.data.id as string;
      const png = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from('fake-png-body'),
      ]);
      const photo = await upload(baA, png, 'photo.png');
      const res = await admit(baA, {
        branchId: A.branchA,
        fullName: 'Photo Student',
        phone: '9000000091',
        photoFileId: photo,
      }).expect(201);
      const id = res.body.data.student.id as string;
      expect(res.body.data.student.photoFileId).toBe(photo);
      const docs = await prisma.studentDocument.findMany({ where: { studentId: id } });
      expect(docs.map((d) => [d.fileId, d.docType])).toEqual([[photo, 'photo']]);

      const pdf = await upload(baA, Buffer.from('%PDF-1.4\n%%EOF\n'), 'x.pdf');
      await admit(baA, {
        branchId: A.branchA,
        fullName: 'Bad Photo',
        phone: '9000000092',
        photoFileId: pdf,
      }).expect(422);
      const foreign = await upload(saB, png, 'b.png');
      await admit(saA, {
        branchId: A.branchA,
        fullName: 'Foreign Photo',
        phone: '9000000093',
        photoFileId: foreign,
      }).expect(404);
    });

    it('documents: Aadhaar upload, verify/reject with note (audited), remove clears the photo', async () => {
      const upload = async (t: Tokens, data: Buffer, name: string) =>
        (await http(app).post('/api/v1/files').set(auth(t)).attach('file', data, name).expect(201))
          .body.data.id as string;
      const png = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from('fake-png-body'),
      ]);
      const sid = (
        await admit(baA, {
          branchId: A.branchA,
          fullName: 'Doc Student',
          phone: '9000000094',
        }).expect(201)
      ).body.data.student.id as string;
      const docs = `/api/v1/students/${sid}/documents`;
      const aadhaar = (
        await http(app)
          .post(docs)
          .set(auth(baA))
          .send({
            fileId: await upload(baA, Buffer.from('%PDF-1.4\n%%EOF\n'), 'aadhaar.pdf'),
            docType: 'aadhaar',
          })
          .expect(201)
      ).body.data as { id: string; verifyStatus: string };
      expect(aadhaar.verifyStatus).toBe('pending');

      // reject needs a note; trainer cannot verify
      await http(app)
        .patch(`${docs}/${aadhaar.id}`)
        .set(auth(baA))
        .send({ status: 'rejected' })
        .expect(422);
      await http(app)
        .patch(`${docs}/${aadhaar.id}`)
        .set(auth(trA))
        .send({ status: 'verified' })
        .expect(403);
      const rej = await http(app)
        .patch(`${docs}/${aadhaar.id}`)
        .set(auth(baA))
        .send({ status: 'rejected', note: 'Blurry scan' })
        .expect(200);
      expect(rej.body.data).toMatchObject({ verifyStatus: 'rejected', verifyNote: 'Blurry scan' });
      const ok = await http(app)
        .patch(`${docs}/${aadhaar.id}`)
        .set(auth(baA))
        .send({ status: 'verified' })
        .expect(200);
      expect(ok.body.data.verifiedAt).toBeTruthy();
      expect(ok.body.data.verifiedBy).toBeTruthy();
      const audits = await prisma.auditLog.count({
        where: { entityId: sid, action: 'student.document_verified' },
      });
      expect(audits).toBe(2);
      // other tenant cannot touch it
      await http(app)
        .patch(`${docs}/${aadhaar.id}`)
        .set(auth(saB))
        .send({ status: 'verified' })
        .expect(404);

      // photo doc -> profile photo; removing it clears the profile photo
      const photo = (
        await http(app)
          .post(docs)
          .set(auth(baA))
          .send({ fileId: await upload(baA, png, 'p.png'), docType: 'photo' })
          .expect(201)
      ).body.data as { id: string };
      expect(
        (await http(app).get(`/api/v1/students/${sid}`).set(auth(baA))).body.data.photoFileId,
      ).toBeTruthy();
      await http(app).delete(`${docs}/${photo.id}`).set(auth(baA)).expect(204);
      const after = (await http(app).get(`/api/v1/students/${sid}`).set(auth(baA))).body.data;
      expect(after.photoFileId).toBeNull();
      expect(after.documents.map((d: { id: string }) => d.id)).toEqual([aadhaar.id]);
    });

    it('office password reset: new temporary password works once shown, old password and sessions stop', async () => {
      const email = `pw-${uniq()}@a.test`;
      const r = await admit(baA, { branchId: A.branchA, fullName: 'Forgot Pw', email }).expect(201);
      const sid = r.body.data.student.id as string;
      const oldPw = r.body.data.temporaryPassword as string;
      const s1 = await http(app)
        .post('/api/v1/auth/login')
        .send({ instituteSlug: A.slug, identifier: email, password: oldPw })
        .expect(200);

      await http(app).post(`/api/v1/students/${sid}/password-reset`).set(auth(trA)).expect(403);
      await http(app).post(`/api/v1/students/${sid}/password-reset`).set(auth(saB)).expect(404);
      const reset = await http(app)
        .post(`/api/v1/students/${sid}/password-reset`)
        .set(auth(baA))
        .expect(200);
      const newPw = reset.body.data.temporaryPassword as string;
      expect(newPw).toHaveLength(12);
      expect(reset.body.data.loginWith).toBe(email);

      await http(app)
        .post('/api/v1/auth/login')
        .send({ instituteSlug: A.slug, identifier: email, password: oldPw })
        .expect(401);
      await http(app)
        .get('/api/v1/auth/me')
        .set({ Authorization: `Bearer ${s1.body.data.accessToken}` })
        .expect(401);
      await http(app)
        .post('/api/v1/auth/login')
        .send({ instituteSlug: A.slug, identifier: email, password: newPw })
        .expect(200);
      expect(
        await prisma.auditLog.count({
          where: { entityId: sid, action: 'student.password_reset_by_staff' },
        }),
      ).toBe(1);
    });

    it('admits a self-registered student without creating a second account', async () => {
      const email = `self-${uniq()}@a.test`;
      const reg = await http(app)
        .post('/api/v1/auth/register')
        .send({ instituteSlug: A.slug, email, password: 'Self-pass-2026' })
        .expect(201);
      const userId = reg.body.data.userId as string;
      const res = await admit(baA, {
        branchId: A.branchA,
        fullName: 'Self Registered',
        existingUserId: userId,
      }).expect(201);
      expect(res.body.data.student.id).toBe(userId);
      expect(res.body.data.temporaryPassword).toBeUndefined();
      await login(app, A, { id: userId, email, password: 'Self-pass-2026' });
      // Second admission of the same account -> 404
      await admit(baA, { branchId: A.branchA, fullName: 'Again', existingUserId: userId }).expect(
        404,
      );
    });
  });

  describe('scope & visibility', () => {
    let inA: string; // home branch A
    let inB: string; // home branch B
    let batchId: string;

    beforeAll(async () => {
      inA = (
        await admit(saA, { branchId: A.branchA, fullName: 'Scope A', phone: '9000000011' }).expect(
          201,
        )
      ).body.data.student.id;
      inB = (
        await admit(saA, { branchId: A.branchB, fullName: 'Scope B', phone: '9000000012' }).expect(
          201,
        )
      ).body.data.student.id;
      const batch = await prisma.batch.create({
        data: {
          instituteId: A.instituteId,
          branchId: A.branchA,
          code: `B${Math.floor(Math.random() * 1e6)}`,
          name: 'Morning JEE',
          startDate: new Date('2026-01-01'),
          status: 'running',
        },
      });
      batchId = batch.id;
      await prisma.studentEnrollment.create({
        data: { instituteId: A.instituteId, branchId: A.branchA, batchId, studentId: inA },
      });
      await prisma.trainerAssignment.create({
        data: { batchId, trainerId, fromDate: new Date('2026-01-01') },
      });
    });

    it('SA sees all; BA only own branch; other tenant sees nothing', async () => {
      const sa = await http(app).get('/api/v1/students?pageSize=100').set(auth(saA)).expect(200);
      const saIds = sa.body.data.map((s: { id: string }) => s.id);
      expect(saIds).toEqual(expect.arrayContaining([inA, inB]));

      const ba = await http(app).get('/api/v1/students?pageSize=100').set(auth(baA)).expect(200);
      const baIds = ba.body.data.map((s: { id: string }) => s.id);
      expect(baIds).toContain(inA);
      expect(baIds).not.toContain(inB);
      await http(app).get(`/api/v1/students/${inB}`).set(auth(baA)).expect(404);
      await http(app).get(`/api/v1/students?branchId=${A.branchB}`).set(auth(baA)).expect(403);

      const sb = await http(app).get('/api/v1/students?pageSize=100').set(auth(saB)).expect(200);
      expect(sb.body.data).toHaveLength(0);
      await http(app).get(`/api/v1/students/${inA}`).set(auth(saB)).expect(404);
    });

    it('trainer sees only students of assigned batches, without phone/address/guardians', async () => {
      const list = await http(app).get('/api/v1/students?pageSize=100').set(auth(trA)).expect(200);
      expect(list.body.data.map((s: { id: string }) => s.id)).toEqual([inA]);
      const one = await http(app).get(`/api/v1/students/${inA}`).set(auth(trA)).expect(200);
      expect(one.body.data.batches[0]).toMatchObject({ id: batchId, name: 'Morning JEE' });
      for (const hidden of ['phone', 'email', 'address', 'guardians', 'dob', 'documents']) {
        expect(one.body.data).not.toHaveProperty(hidden);
      }
      // Same branch, but not assigned to the batch -> nothing
      const other = await http(app).get('/api/v1/students').set(auth(trOther)).expect(200);
      expect(other.body.data).toHaveLength(0);
      await http(app).get(`/api/v1/students/${inA}`).set(auth(trOther)).expect(404);
      // batch filter
      const byBatch = await http(app)
        .get(`/api/v1/students?batchId=${batchId}`)
        .set(auth(saA))
        .expect(200);
      expect(byBatch.body.data.map((s: { id: string }) => s.id)).toEqual([inA]);
    });

    it('update is audited; BA cannot transfer out of scope; SA transfer moves visibility', async () => {
      await http(app)
        .patch(`/api/v1/students/${inA}`)
        .set(auth(trA))
        .send({ fullName: 'Hack' })
        .expect(403);
      const res = await http(app)
        .patch(`/api/v1/students/${inA}`)
        .set(auth(baA))
        .send({ fullName: 'Scope A Updated', address: 'Noida' })
        .expect(200);
      expect(res.body.data).toMatchObject({ fullName: 'Scope A Updated', address: 'Noida' });
      const log = await prisma.auditLog.findFirstOrThrow({
        where: { action: 'student.updated', entityId: inA },
      });
      expect(log.beforeValue).toMatchObject({ fullName: 'Scope A' });

      await http(app)
        .patch(`/api/v1/students/${inA}`)
        .set(auth(baA))
        .send({ branchId: A.branchB })
        .expect(403);

      const t = await admit(saA, {
        branchId: A.branchA,
        fullName: 'Mover',
        phone: '9000000013',
      }).expect(201);
      const moverId = t.body.data.student.id;
      await http(app).get(`/api/v1/students/${moverId}`).set(auth(baA)).expect(200);
      const moved = await http(app)
        .patch(`/api/v1/students/${moverId}`)
        .set(auth(saA))
        .send({ branchId: A.branchB })
        .expect(200);
      expect(moved.body.data.homeBranch.code).toBe('BRB');
      expect(moved.body.data.studentCode).toBe(t.body.data.student.studentCode); // ID never changes
      await http(app).get(`/api/v1/students/${moverId}`).set(auth(baA)).expect(404);
    });

    it('delete: SA only; login stops; record hidden; audit kept', async () => {
      const email = `del-${uniq()}@a.test`;
      const r = await admit(saA, { branchId: A.branchA, fullName: 'To Delete', email }).expect(201);
      const { student, temporaryPassword } = r.body.data;
      await http(app).delete(`/api/v1/students/${student.id}`).set(auth(baA)).expect(403);
      await http(app).delete(`/api/v1/students/${student.id}`).set(auth(saA)).expect(204);
      await http(app).get(`/api/v1/students/${student.id}`).set(auth(saA)).expect(404);
      await http(app)
        .post('/api/v1/auth/login')
        .send({ instituteSlug: A.slug, identifier: email, password: temporaryPassword })
        .expect(401);
      expect(
        await prisma.auditLog.count({ where: { action: 'student.deleted', entityId: student.id } }),
      ).toBe(1);
    });

    it('delete is refused while fees are pending (409); allowed after settlement', async () => {
      const r = await admit(saA, {
        branchId: A.branchA,
        fullName: 'Owes Fees',
        phone: '9000000021',
      }).expect(201);
      const sid = r.body.data.student.id as string;
      const enr = await prisma.studentEnrollment.create({
        data: { instituteId: A.instituteId, branchId: A.branchA, batchId, studentId: sid },
      });
      const acct = await prisma.studentFeeAccount.create({
        data: {
          instituteId: A.instituteId,
          branchId: A.branchA,
          enrollmentId: enr.id,
          grossAmount: '12000.00',
          netAmount: '12000.00',
          balanceAmount: '12000.00',
        },
      });
      const res = await http(app).delete(`/api/v1/students/${sid}`).set(auth(saA)).expect(409);
      expect(res.body.error.code).toBe('STUDENT_HAS_DUES');
      await http(app).get(`/api/v1/students/${sid}`).set(auth(saA)).expect(200);

      await prisma.studentFeeAccount.update({
        where: { id: acct.id },
        data: { paidAmount: '12000.00', balanceAmount: '0.00', status: 'settled' },
      });
      await http(app).delete(`/api/v1/students/${sid}`).set(auth(saA)).expect(204);
      // Enrollment dropped, fee account untouched (money records never deleted)
      expect(
        (await prisma.studentEnrollment.findUniqueOrThrow({ where: { id: enr.id } })).status,
      ).toBe('dropped');
      expect(await prisma.studentFeeAccount.count({ where: { id: acct.id } })).toBe(1);
    });
  });

  describe('guardians, documents, self profile', () => {
    let sid: string;
    let stTok: Tokens;

    beforeAll(async () => {
      const email = `me-${uniq()}@a.test`;
      const r = await admit(baA, {
        branchId: A.branchA,
        fullName: 'Self Profile',
        email,
        guardian: { name: 'Mother One', phone: '9822222222', relation: 'mother' },
      }).expect(201);
      sid = r.body.data.student.id;
      stTok = await login(app, A, { id: sid, email, password: r.body.data.temporaryPassword });
    });

    it('adding a primary guardian makes it the only primary', async () => {
      await http(app)
        .post(`/api/v1/students/${sid}/guardians`)
        .set(auth(baA))
        .send({ name: 'Father Two', phone: '9833333333', relation: 'father', isPrimary: true })
        .expect(201);
      const s = await http(app).get(`/api/v1/students/${sid}`).set(auth(baA)).expect(200);
      const primaries = s.body.data.guardians.filter((g: { isPrimary: boolean }) => g.isPrimary);
      expect(primaries).toHaveLength(1);
      expect(primaries[0].name).toBe('Father Two');
      await http(app)
        .post(`/api/v1/students/${sid}/guardians`)
        .set(auth(trA))
        .send({ name: 'X Y', phone: '9844444444', relation: 'other' })
        .expect(403);
    });

    it('documents: own-tenant file only; photo must be an image', async () => {
      const pdf = await http(app)
        .post('/api/v1/files')
        .set(auth(baA))
        .attach('file', Buffer.from('%PDF-1.4\n%x\n'), { filename: 'aadhaar.pdf' })
        .expect(201);
      const doc = await http(app)
        .post(`/api/v1/students/${sid}/documents`)
        .set(auth(baA))
        .send({ fileId: pdf.body.data.id, docType: 'id_proof' })
        .expect(201);
      expect(doc.body.data).toMatchObject({ docType: 'id_proof', verifyStatus: 'pending' });
      await http(app)
        .post(`/api/v1/students/${sid}/documents`)
        .set(auth(baA))
        .send({ fileId: pdf.body.data.id, docType: 'photo' })
        .expect(422);
      const bFile = await http(app)
        .post('/api/v1/files')
        .set(auth(saB))
        .attach('file', Buffer.from('%PDF-1.4\n%b\n'), { filename: 'b.pdf' })
        .expect(201);
      await http(app)
        .post(`/api/v1/students/${sid}/documents`)
        .set(auth(baA))
        .send({ fileId: bFile.body.data.id, docType: 'other' })
        .expect(404);
    });

    it('/me/profile: student reads own data and may change only photo + address', async () => {
      const me = await http(app).get('/api/v1/me/profile').set(auth(stTok)).expect(200);
      expect(me.body.data).toMatchObject({ id: sid, fullName: 'Self Profile' });
      expect(me.body.data.studentCode).toMatch(/^STU-BRA-/);

      await http(app)
        .patch('/api/v1/me/profile')
        .set(auth(stTok))
        .send({ fullName: 'Renamed' })
        .expect(400); // not an allowed field
      const png = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from('x'),
      ]);
      const up = await http(app)
        .post('/api/v1/files')
        .set(auth(stTok))
        .attach('file', png, { filename: 'me.png' })
        .expect(201);
      const res = await http(app)
        .patch('/api/v1/me/profile')
        .set(auth(stTok))
        .send({ address: 'Gurgaon', photoFileId: up.body.data.id })
        .expect(200);
      expect(res.body.data).toMatchObject({ address: 'Gurgaon', photoFileId: up.body.data.id });

      // Someone else's file cannot become my photo
      const other = await http(app)
        .post('/api/v1/files')
        .set(auth(baA))
        .attach('file', png, { filename: 'x.png' })
        .expect(201);
      await http(app)
        .patch('/api/v1/me/profile')
        .set(auth(stTok))
        .send({ photoFileId: other.body.data.id })
        .expect(404);
      // Staff have no student profile; students cannot list students
      await http(app).get('/api/v1/me/profile').set(auth(baA)).expect(404);
      await http(app).get('/api/v1/students').set(auth(stTok)).expect(403);
    });
  });
});
