import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
let phoneSeq = 0;
const nextPhone = () =>
  `97${String(rnd()).padStart(8, '0').slice(0, 6)}${String(++phoneSeq).padStart(2, '0')}`;

describe('Courses, batches, trainers, enrollments (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let B: World;
  let saA: Tokens, baA: Tokens, trA: Tokens, trA2: Tokens, saB: Tokens;
  let trainerA: string, trainerA2: string, trainerB: string;

  async function trainer(w: World, branchId: string, name: string) {
    const u = await createUser(prisma, w, 'trainer', branchId);
    await prisma.staffProfile.create({
      data: {
        userId: u.id,
        instituteId: w.instituteId,
        employeeCode: `EMP-${rnd()}`,
        fullName: name,
        staffType: 'trainer',
      },
    });
    return u;
  }

  async function student(t: Tokens, branchId: string, email?: string) {
    const r = await http(app)
      .post('/api/v1/students')
      .set(auth(t))
      .send({
        branchId,
        fullName: `Student ${rnd()}`,
        ...(email ? { email } : { phone: nextPhone() }),
      })
      .expect(201);
    return r.body.data as { student: { id: string }; temporaryPassword: string };
  }

  const course = (t: Tokens, body: Record<string, unknown>) =>
    http(app).post('/api/v1/courses').set(auth(t)).send(body);
  const batch = (t: Tokens, body: Record<string, unknown>) =>
    http(app).post('/api/v1/batches').set(auth(t)).send(body);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'aca');
    B = await createWorld(prisma, 'acb');
    saA = await login(app, A, await createUser(prisma, A, 'super_admin'));
    baA = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    saB = await login(app, B, await createUser(prisma, B, 'super_admin'));
    const t1 = await trainer(A, A.branchA, 'Trainer One');
    const t2 = await trainer(A, A.branchA, 'Trainer Two');
    const tb = await trainer(A, A.branchB, 'Trainer B');
    trainerA = t1.id;
    trainerA2 = t2.id;
    trainerB = tb.id;
    trA = await login(app, A, t1);
    trA2 = await login(app, A, t2);
  });

  afterAll(async () => {
    await app.close();
  });

  // ------------------------------------------------------------- courses
  describe('courses', () => {
    let courseId: string;

    it('SA creates; drafts hidden from others until published; validation + uniqueness', async () => {
      const res = await course(saA, { code: 'jee26', title: 'JEE 2026', baseFee: 45000 }).expect(
        201,
      );
      expect(res.body.data).toMatchObject({
        code: 'JEE26',
        status: 'draft',
        baseFee: '45000.00',
        modules: [],
      });
      courseId = res.body.data.id;
      // Branch Admin bhi course bana sakta hai (2026-11-23 owner decision); trainer nahi
      await course(baA, {
        code: `BA${Date.now() % 100000}`,
        title: 'By branch admin',
        baseFee: 1,
      }).expect(201);
      await course(trA, { code: 'X1', title: 'Nope', baseFee: 1 }).expect(403);
      const dup = await course(saA, { code: 'JEE26', title: 'Dup', baseFee: 1 }).expect(409);
      expect(dup.body.error.code).toBe('COURSE_CODE_TAKEN');
      await course(saB, { code: 'JEE26', title: 'Same code other tenant', baseFee: 1 }).expect(201);
      await course(saA, { code: 'BAD', title: 'Neg', baseFee: -5 }).expect(400);
      await course(saA, { code: 'FEE3', title: 'Paise', baseFee: 10.123 }).expect(400);

      // Draft: editor (SA/BA) dekh sakta hai, trainer nahi
      await http(app).get(`/api/v1/courses/${courseId}`).set(auth(baA)).expect(200);
      await http(app).get(`/api/v1/courses/${courseId}`).set(auth(trA)).expect(404);
      const trList = await http(app).get('/api/v1/courses').set(auth(trA)).expect(200);
      expect(trList.body.data.map((c: { id: string }) => c.id)).not.toContain(courseId);

      await http(app)
        .patch(`/api/v1/courses/${courseId}`)
        .set(auth(saA))
        .send({ status: 'published', baseFee: 48000 })
        .expect(200);
      const seen = await http(app).get(`/api/v1/courses/${courseId}`).set(auth(trA)).expect(200);
      expect(seen.body.data.baseFee).toBe('48000.00');
      await http(app).get(`/api/v1/courses/${courseId}`).set(auth(saB)).expect(404);
      const log = await prisma.auditLog.findFirstOrThrow({
        where: { action: 'course.fee_changed', entityId: courseId },
      });
      expect(log.beforeValue).toMatchObject({ baseFee: '45000.00' });
    });

    it('thumbnail must be an image of the same institute', async () => {
      const pdf = await http(app)
        .post('/api/v1/files')
        .set(auth(saA))
        .attach('file', Buffer.from('%PDF-1.4\n'), { filename: 't.pdf' })
        .expect(201);
      await http(app)
        .patch(`/api/v1/courses/${courseId}`)
        .set(auth(saA))
        .send({ thumbnailId: pdf.body.data.id })
        .expect(422);
    });

    it('modules: appended in order, concurrent adds stay unique, reorder validated', async () => {
      const add = (title: string) =>
        http(app).post(`/api/v1/courses/${courseId}/modules`).set(auth(saA)).send({ title });
      await add('Intro').expect(201);
      const results = await Promise.all(['M2', 'M3', 'M4', 'M5'].map((t) => add(t)));
      for (const r of results) expect(r.status).toBe(201);
      const c = await http(app).get(`/api/v1/courses/${courseId}`).set(auth(saA)).expect(200);
      const positions = c.body.data.modules.map((m: { position: number }) => m.position);
      expect(positions).toEqual([1, 2, 3, 4, 5]);
      await add('Hack').set(auth(trA)).expect(403);

      const ids = c.body.data.modules.map((m: { id: string }) => m.id) as string[];
      const reversed = [...ids].reverse();
      const r = await http(app)
        .put(`/api/v1/courses/${courseId}/modules/order`)
        .set(auth(saA))
        .send({ moduleIds: reversed })
        .expect(200);
      expect(r.body.data.modules.map((m: { id: string }) => m.id)).toEqual(reversed);
      expect(r.body.data.modules.map((m: { position: number }) => m.position)).toEqual([
        1, 2, 3, 4, 5,
      ]);
      const bad = await http(app)
        .put(`/api/v1/courses/${courseId}/modules/order`)
        .set(auth(saA))
        .send({ moduleIds: reversed.slice(1) })
        .expect(422);
      expect(bad.body.error.code).toBe('INVALID_MODULE_ORDER');
      await http(app)
        .put(`/api/v1/courses/${courseId}/modules/order`)
        .set(auth(saA))
        .send({ moduleIds: [reversed[0], ...reversed.slice(0, 4)] })
        .expect(422); // duplicate ids -> INVALID_MODULE_ORDER
    });
  });

  // ------------------------------------------------------------- batches
  describe('batches, trainers, enrollments', () => {
    let courseId: string;
    let otherCourseId: string;
    let batchA: string;
    let batchB: string;

    beforeAll(async () => {
      courseId = (
        await course(saA, {
          code: `C${rnd()}`,
          title: 'Physics',
          baseFee: 20000,
          status: 'published',
        }).expect(201)
      ).body.data.id;
      otherCourseId = (
        await course(saA, {
          code: `D${rnd()}`,
          title: 'Chemistry',
          baseFee: 20000,
          status: 'published',
        }).expect(201)
      ).body.data.id;
    });

    it('BA creates batches only in own branch; validation; duplicates', async () => {
      const body = {
        branchId: A.branchA,
        code: 'm1',
        name: 'Morning 1',
        startDate: '2026-12-01',
        endDate: '2027-05-31',
        capacity: 2,
        schedule: { days: ['MON', 'WED', 'FRI'], start: '07:00', end: '09:00' },
        courseIds: [courseId],
      };
      const res = await batch(baA, body).expect(201);
      expect(res.body.data).toMatchObject({
        code: 'M1',
        status: 'upcoming',
        capacity: 2,
        enrolledCount: 0,
        startDate: '2026-12-01',
        branch: { id: A.branchA },
        courses: [{ id: courseId, title: 'Physics' }],
        trainers: [],
      });
      batchA = res.body.data.id;
      const dup = await batch(baA, body).expect(409);
      expect(dup.body.error.code).toBe('BATCH_CODE_TAKEN');
      const other = await batch(baA, { ...body, branchId: A.branchB, code: 'X2' }).expect(403);
      expect(other.body.error.code).toBe('BRANCH_SCOPE_DENIED');
      await batch(saA, { ...body, branchId: B.branchA, code: 'X3' }).expect(404);
      await batch(baA, {
        ...body,
        code: 'X4',
        schedule: { days: ['MON'], start: '09:00', end: '08:00' },
      }).expect(422);
      await batch(baA, {
        ...body,
        code: 'X5',
        schedule: { days: ['XYZ'], start: '07:00', end: '08:00' },
      }).expect(400);
      await batch(baA, { ...body, code: 'X6', endDate: '2026-01-01' }).expect(422);
      const bCourse = await course(saB, {
        code: `Z${rnd()}`,
        title: 'B course',
        baseFee: 1,
      }).expect(201);
      await batch(baA, { ...body, code: 'X7', courseIds: [bCourse.body.data.id] }).expect(404);
      await batch(trA, { ...body, code: 'X8' }).expect(403);

      batchB = (
        await batch(saA, {
          ...body,
          branchId: A.branchB,
          code: 'B1',
          name: 'Branch B batch',
        }).expect(201)
      ).body.data.id;
    });

    it('scope: BA sees own branch only; other tenant sees nothing', async () => {
      const sa = await http(app).get('/api/v1/batches?pageSize=100').set(auth(saA)).expect(200);
      expect(sa.body.data.map((b: { id: string }) => b.id)).toEqual(
        expect.arrayContaining([batchA, batchB]),
      );
      const ba = await http(app).get('/api/v1/batches?pageSize=100').set(auth(baA)).expect(200);
      const baIds = ba.body.data.map((b: { id: string }) => b.id);
      expect(baIds).toContain(batchA);
      expect(baIds).not.toContain(batchB);
      await http(app).get(`/api/v1/batches/${batchB}`).set(auth(baA)).expect(404);
      await http(app).get(`/api/v1/batches/${batchA}`).set(auth(saB)).expect(404);
      // Trainer without assignment sees nothing yet
      const tr = await http(app).get('/api/v1/batches').set(auth(trA)).expect(200);
      expect(tr.body.data).toHaveLength(0);
      const byCourse = await http(app)
        .get(`/api/v1/batches?courseId=${courseId}&branchId=${A.branchA}`)
        .set(auth(saA))
        .expect(200);
      expect(byCourse.body.data.map((b: { id: string }) => b.id)).toEqual([batchA]);
    });

    it('trainer assignment: same-branch trainer only, no duplicates, history kept on removal', async () => {
      const url = `/api/v1/batches/${batchA}/trainers`;
      const wrongBranch = await http(app)
        .post(url)
        .set(auth(saA))
        .send({ trainerId: trainerB })
        .expect(422);
      expect(wrongBranch.body.error.code).toBe('TRAINER_NOT_IN_BRANCH');
      await http(app)
        .post(url)
        .set(auth(baA))
        .send({ trainerId: trainerA, courseId: otherCourseId })
        .expect(422); // course not in batch
      const ok = await http(app)
        .post(url)
        .set(auth(baA))
        .send({ trainerId: trainerA, courseId })
        .expect(201);
      const assignmentId = ok.body.data.assignmentId as string;
      const dup = await http(app)
        .post(url)
        .set(auth(baA))
        .send({ trainerId: trainerA, courseId })
        .expect(409);
      expect(dup.body.error.code).toBe('ALREADY_ASSIGNED');
      await http(app).post(url).set(auth(trA)).send({ trainerId: trainerA2 }).expect(403);
      await http(app)
        .post(`/api/v1/batches/${batchB}/trainers`)
        .set(auth(baA))
        .send({ trainerId: trainerB })
        .expect(404); // batch out of BA scope

      const detail = await http(app).get(`/api/v1/batches/${batchA}`).set(auth(trA)).expect(200);
      expect(detail.body.data.trainers).toEqual([
        expect.objectContaining({
          trainerId: trainerA,
          fullName: 'Trainer One',
          course: { id: courseId, title: 'Physics' },
        }),
      ]);
      const mine = await http(app).get('/api/v1/batches').set(auth(trA)).expect(200);
      expect(mine.body.data.map((b: { id: string }) => b.id)).toEqual([batchA]);
      await http(app).get(`/api/v1/batches/${batchA}`).set(auth(trA2)).expect(404);

      // Second trainer: assign then remove -> loses access, history remains
      const a2 = await http(app)
        .post(url)
        .set(auth(baA))
        .send({ trainerId: trainerA2 })
        .expect(201);
      await http(app).get(`/api/v1/batches/${batchA}`).set(auth(trA2)).expect(200);
      await http(app)
        .delete(`/api/v1/batches/${batchA}/trainers/${a2.body.data.assignmentId}`)
        .set(auth(baA))
        .expect(204);
      await http(app).get(`/api/v1/batches/${batchA}`).set(auth(trA2)).expect(404);
      await http(app)
        .delete(`/api/v1/batches/${batchA}/trainers/${a2.body.data.assignmentId}`)
        .set(auth(baA))
        .expect(404);
      expect(
        await prisma.trainerAssignment.count({
          where: { id: a2.body.data.assignmentId, toDate: { not: null } },
        }),
      ).toBe(1);
      expect(assignmentId).toBeDefined();
    });

    it('enrollment: capacity is enforced even under concurrency; duplicates refused', async () => {
      const s1 = await student(baA, A.branchA);
      const first = await http(app)
        .post('/api/v1/enrollments')
        .set(auth(baA))
        .send({ studentId: s1.student.id, batchId: batchA })
        .expect(201);
      expect(first.body.data).toMatchObject({
        status: 'active',
        batch: { id: batchA },
        student: { id: s1.student.id },
        feeAccount: null,
      });
      const dup = await http(app)
        .post('/api/v1/enrollments')
        .set(auth(baA))
        .send({ studentId: s1.student.id, batchId: batchA })
        .expect(409);
      expect(dup.body.error.code).toBe('ALREADY_ENROLLED');

      // capacity 2, 1 taken -> of 4 parallel requests exactly 1 succeeds
      const others = await Promise.all([1, 2, 3, 4].map(() => student(saA, A.branchA)));
      const res = await Promise.all(
        others.map((s) =>
          http(app)
            .post('/api/v1/enrollments')
            .set(auth(saA))
            .send({ studentId: s.student.id, batchId: batchA }),
        ),
      );
      expect(res.filter((r) => r.status === 201)).toHaveLength(1);
      const full = res.filter((r) => r.status === 409);
      expect(full).toHaveLength(3);
      expect(full[0].body.error.code).toBe('BATCH_FULL');
      expect(
        await prisma.studentEnrollment.count({ where: { batchId: batchA, status: 'active' } }),
      ).toBe(2);

      // capacity cannot drop below enrolled
      const cap = await http(app)
        .patch(`/api/v1/batches/${batchA}`)
        .set(auth(baA))
        .send({ capacity: 1 })
        .expect(422);
      expect(cap.body.error.code).toBe('CAPACITY_BELOW_ENROLLED');
    });

    it('enrollment scope: BA cannot use other-branch batches; other tenant students not found', async () => {
      const s = await student(saA, A.branchA);
      await http(app)
        .post('/api/v1/enrollments')
        .set(auth(baA))
        .send({ studentId: s.student.id, batchId: batchB })
        .expect(404);
      const bWorldStudent = await student(saB, B.branchA);
      await http(app)
        .post('/api/v1/enrollments')
        .set(auth(saA))
        .send({ studentId: bWorldStudent.student.id, batchId: batchB })
        .expect(404);
      await http(app)
        .post('/api/v1/enrollments')
        .set(auth(trA))
        .send({ studentId: s.student.id, batchId: batchA })
        .expect(403);
      // SA can enrol a branch-A student into a branch-B batch (cross-branch allowed)
      const cross = await http(app)
        .post('/api/v1/enrollments')
        .set(auth(saA))
        .send({ studentId: s.student.id, batchId: batchB })
        .expect(201);
      expect(cross.body.data.branch.id).toBe(A.branchB);
      const baList = await http(app)
        .get('/api/v1/enrollments?pageSize=100')
        .set(auth(baA))
        .expect(200);
      expect(baList.body.data.map((e: { id: string }) => e.id)).not.toContain(cross.body.data.id);
      await http(app).get('/api/v1/enrollments').set(auth(trA)).expect(403);
    });

    it('trainer roster + student sees own batches; limited fields for trainer', async () => {
      const roster = await http(app)
        .get(`/api/v1/batches/${batchA}/students`)
        .set(auth(trA))
        .expect(200);
      expect(roster.body.data).toHaveLength(2);
      expect(roster.body.data[0]).not.toHaveProperty('phone');
      const full = await http(app)
        .get(`/api/v1/batches/${batchA}/students`)
        .set(auth(baA))
        .expect(200);
      expect(full.body.data[0]).toHaveProperty('phone');
      await http(app).get(`/api/v1/batches/${batchB}/students`).set(auth(trA)).expect(404);

      const email = `stu-${rnd()}@a.test`;
      const s = await student(saA, A.branchA, email);
      const stTok = await login(app, A, { id: s.student.id, email, password: s.temporaryPassword });
      let mine = await http(app).get('/api/v1/batches').set(auth(stTok)).expect(200);
      expect(mine.body.data).toHaveLength(0);
      await http(app)
        .post('/api/v1/enrollments')
        .set(auth(saA))
        .send({ studentId: s.student.id, batchId: batchB })
        .expect(201);
      mine = await http(app).get('/api/v1/batches').set(auth(stTok)).expect(200);
      expect(mine.body.data.map((b: { id: string }) => b.id)).toEqual([batchB]);
      await http(app).get(`/api/v1/batches/${batchA}`).set(auth(stTok)).expect(404);
      await http(app).get(`/api/v1/batches/${batchB}/students`).set(auth(stTok)).expect(403);
    });

    it('drop shows pending fees, frees a seat, and re-enrolment reactivates the same record', async () => {
      const list = await http(app)
        .get(`/api/v1/enrollments?batchId=${batchA}&status=active`)
        .set(auth(baA))
        .expect(200);
      expect(list.body.meta.total).toBe(2);
      const e = list.body.data[0] as { id: string; student: { id: string } };
      const dropped = await http(app)
        .patch(`/api/v1/enrollments/${e.id}/status`)
        .set(auth(baA))
        .send({ status: 'dropped', reason: 'Moved city' })
        .expect(200);
      expect(dropped.body.data).toMatchObject({ status: 'dropped', pendingFees: '0.00' });
      await http(app)
        .patch(`/api/v1/enrollments/${e.id}/status`)
        .set(auth(baA))
        .send({ status: 'completed' })
        .expect(422);
      await http(app)
        .patch(`/api/v1/enrollments/${e.id}/status`)
        .set(auth(baA))
        .send({ status: 'active' })
        .expect(400);
      const again = await http(app)
        .post('/api/v1/enrollments')
        .set(auth(baA))
        .send({ studentId: e.student.id, batchId: batchA })
        .expect(201);
      expect(again.body.data.id).toBe(e.id);
      expect(
        await prisma.auditLog.count({
          where: { action: 'enrollment.reactivated', entityId: e.id },
        }),
      ).toBe(1);
    });

    it('status moves forward only; closed batches refuse trainers and enrolments; course in use', async () => {
      await http(app)
        .patch(`/api/v1/batches/${batchB}`)
        .set(auth(saA))
        .send({ status: 'completed' })
        .expect(422);
      await http(app)
        .patch(`/api/v1/batches/${batchB}`)
        .set(auth(saA))
        .send({ status: 'running' })
        .expect(200);
      await http(app)
        .patch(`/api/v1/batches/${batchB}`)
        .set(auth(saA))
        .send({ status: 'upcoming' })
        .expect(422);

      const del = await http(app).delete(`/api/v1/courses/${courseId}`).set(auth(saA)).expect(409);
      expect(del.body.error.code).toBe('COURSE_IN_USE');

      await http(app)
        .patch(`/api/v1/batches/${batchB}`)
        .set(auth(saA))
        .send({ status: 'completed' })
        .expect(200);
      await http(app)
        .patch(`/api/v1/batches/${batchA}`)
        .set(auth(saA))
        .send({ status: 'cancelled' })
        .expect(200);
      const s = await student(saA, A.branchA);
      const closed = await http(app)
        .post('/api/v1/enrollments')
        .set(auth(saA))
        .send({ studentId: s.student.id, batchId: batchA })
        .expect(422);
      expect(closed.body.error.code).toBe('BATCH_CLOSED');
      await http(app)
        .post(`/api/v1/batches/${batchA}/trainers`)
        .set(auth(saA))
        .send({ trainerId: trainerA2 })
        .expect(422);

      await http(app).delete(`/api/v1/courses/${courseId}`).set(auth(baA)).expect(403);
      await http(app).delete(`/api/v1/courses/${courseId}`).set(auth(saA)).expect(204);
      await http(app).get(`/api/v1/courses/${courseId}`).set(auth(saA)).expect(404);
    });
  });
});
