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
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

describe('Phase 8 LMS (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let sa: Tokens,
    ba: Tokens,
    ta: Tokens,
    tb: Tokens,
    s1: Tokens,
    s2: Tokens,
    s3: Tokens,
    otherSa: Tokens;
  let course: string, batchA: string, batchB: string;
  let s1Id: string;
  let moduleA: string, textLesson: string, pdfLesson: string;
  let q1: string, q2: string, q3: string, q1Correct: string, q1Wrong: string, q2Wrong: string;
  let testId: string, s1Attempt: string, assignment: string, submissionId: string;

  const upload = async (t: Tokens, buf: Buffer, name: string) =>
    (await http(app).post('/api/v1/files').set(auth(t)).attach('file', buf, name).expect(201)).body
      .data.id as string;
  const api = (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, t: Tokens) =>
    http(app)[method](`/api/v1${path}`).set(auth(t));

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'p8');
    const saU = await createUser(prisma, A, 'super_admin');
    const baU = await createUser(prisma, A, 'branch_admin', A.branchA);
    const taU = await createUser(prisma, A, 'trainer', A.branchA);
    const tbU = await createUser(prisma, A, 'trainer', A.branchB);
    for (const [u, type] of [
      [baU, 'branch_admin'],
      [taU, 'trainer'],
      [tbU, 'trainer'],
    ] as const) {
      await prisma.staffProfile.create({
        data: {
          userId: u.id,
          instituteId: A.instituteId,
          staffType: type,
          fullName: `Staff ${rnd()}`,
          employeeCode: `E${rnd()}`,
        },
      });
    }
    [sa, ba, ta, tb] = await Promise.all([saU, baU, taU, tbU].map((u) => login(app, A, u)));

    course = (
      await api('post', '/courses', sa)
        .send({ code: `P8${rnd()}`, title: 'Web Development', baseFee: 5000, status: 'published' })
        .expect(201)
    ).body.data.id;
    const batch = async (branchId: string) => {
      const id = (
        await api('post', '/batches', sa)
          .send({
            branchId,
            code: `L${rnd()}`.slice(0, 8),
            name: 'LMS batch',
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
    const student = async (branchId: string, batchId: string, name: string) => {
      const id = (
        await api('post', '/students', sa)
          .send({ branchId, fullName: name, phone: `+9197${String(rnd()).padStart(8, '0')}` })
          .expect(201)
      ).body.data.student.id as string;
      await api('post', '/enrollments', sa).send({ studentId: id, batchId }).expect(201);
      const email = `st-${rnd()}@${A.slug}.test`;
      await prisma.user.update({
        where: { id },
        data: { email, passwordHash: hash, status: 'active' },
      });
      return {
        id,
        tokens: await login(app, A, { id, email, password: TEST_PASSWORD } as TestUser),
      };
    };
    const a1 = await student(A.branchA, batchA, 'Asha Verma');
    s1Id = a1.id;
    s1 = a1.tokens;
    s2 = (await student(A.branchA, batchA, 'Rohan Das')).tokens;
    s3 = (await student(A.branchB, batchB, 'Branch B Student')).tokens;

    const B = await createWorld(prisma, 'p8b');
    otherSa = await login(app, B, await createUser(prisma, B, 'super_admin'));
  });

  afterAll(async () => {
    await app.close();
  });

  it('modules and lessons: trainer manages only own batch; English only; students see only their batch', async () => {
    await api('post', `/lms/courses/${course}/modules`, ta)
      .send({ title: 'Course-wide' })
      .expect(403);
    await api('post', `/lms/courses/${course}/modules`, ta)
      .send({ title: 'Other batch', batchId: batchB })
      .expect(403);
    moduleA = (
      await api('post', `/lms/courses/${course}/modules`, ta)
        .send({ title: 'HTML Basics', batchId: batchA })
        .expect(201)
    ).body.data.id;
    await api('patch', `/lms/modules/${moduleA}`, tb).send({ title: 'Hijack' }).expect(403);

    const hindi = await api('post', `/lms/modules/${moduleA}/lessons`, ta)
      .send({ title: 'पाठ एक', lessonType: 'text', body: 'Hello' })
      .expect(400);
    expect(JSON.stringify(hindi.body)).toContain('English');
    await api('post', `/lms/modules/${moduleA}/lessons`, ta)
      .send({ title: 'Empty', lessonType: 'text' })
      .expect(422);
    textLesson = (
      await api('post', `/lms/modules/${moduleA}/lessons`, ta)
        .send({ title: 'What is HTML', lessonType: 'text', body: 'HTML is markup.' })
        .expect(201)
    ).body.data.id;

    const pdfFile = await upload(ta, PDF, 'notes.pdf');
    const s1File = await upload(s1, PDF, 'mine.pdf');
    await api('post', `/lms/modules/${moduleA}/lessons`, ta)
      .send({ title: 'Stolen', lessonType: 'pdf', fileId: s1File })
      .expect(404);
    pdfLesson = (
      await api('post', `/lms/modules/${moduleA}/lessons`, ta)
        .send({ title: 'HTML notes', lessonType: 'pdf', fileId: pdfFile })
        .expect(201)
    ).body.data.id;

    // draft lessons are invisible to students
    let outline = (await api('get', `/lms/student/courses/${course}`, s1).expect(200)).body.data;
    expect(outline.totalLessons).toBe(0);
    for (const id of [textLesson, pdfLesson])
      await api('post', `/lms/lessons/${id}/publish`, ta).expect(201);
    outline = (await api('get', `/lms/student/courses/${course}`, s1).expect(200)).body.data;
    expect(outline.totalLessons).toBe(2);
    const other = (await api('get', `/lms/student/courses/${course}`, s3).expect(200)).body.data;
    expect(other.totalLessons).toBe(0);
    await api('get', `/lms/student/lessons/${textLesson}`, s3).expect(404);
    await api('put', `/lms/student/lessons/${textLesson}/progress`, s3)
      .send({ completed: true })
      .expect(404);

    // a single notification per publish
    await api('post', `/lms/lessons/${textLesson}/publish`, ta).expect(201);
    expect(
      await prisma.notification.count({
        where: { data: { path: ['lessonId'], equals: textLesson } },
      }),
    ).toBe(2);
  });

  it('media: signed, expiring links; only authorised users get one; tampering fails', async () => {
    const m = (await api('get', `/lms/lessons/${pdfLesson}/media`, s1).expect(200)).body.data;
    expect(m.url).toMatch(/^\/api\/v1\/media\//);
    const res = await http(app).get(m.url).expect(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    const part = await http(app).get(m.url).set('Range', 'bytes=0-3').expect(206);
    expect(part.headers['content-range']).toBe(`bytes 0-3/${PDF.length}`);
    await http(app)
      .get(m.url.replace(/.$/, (c: string) => (c === 'A' ? 'B' : 'A')))
      .expect(404);
    await api('get', `/lms/lessons/${pdfLesson}/media`, s3).expect(404);
    await api('get', `/lms/lessons/${pdfLesson}/media`, otherSa).expect(404);
    await api('get', `/lms/lessons/${pdfLesson}/media`, tb).expect(404);
  });

  it('question bank: validation and branch ownership', async () => {
    await api('post', '/lms/questions', ta)
      .send({
        courseId: course,
        qtype: 'mcq_single',
        body: 'Pick one',
        marks: 2,
        options: [
          { body: 'A', isCorrect: true },
          { body: 'B', isCorrect: true },
        ],
      })
      .expect(422);
    const a = await api('post', '/lms/questions', ta)
      .send({
        courseId: course,
        qtype: 'mcq_single',
        body: 'HTML stands for?',
        marks: 2,
        negativeMarks: 0.5,
        topic: 'Intro',
        explanation: 'Hyper Text Markup Language',
        options: [
          { body: 'Hyper Text Markup Language', isCorrect: true },
          { body: 'High Tech Modern Language', isCorrect: false },
        ],
      })
      .expect(201);
    q1 = a.body.data.id;
    q1Correct = a.body.data.options[0].id;
    q1Wrong = a.body.data.options[1].id;
    expect(a.body.data.branchId).toBe(A.branchA);
    const b = await api('post', '/lms/questions', ta)
      .send({
        courseId: course,
        qtype: 'true_false',
        body: 'HTML is a programming language.',
        marks: 1,
        options: [
          { body: 'True', isCorrect: false },
          { body: 'False', isCorrect: true },
        ],
      })
      .expect(201);
    q2 = b.body.data.id;
    q2Wrong = b.body.data.options[0].id;
    q3 = (
      await api('post', '/lms/questions', ta)
        .send({
          courseId: course,
          qtype: 'long_answer',
          body: 'Explain semantic HTML.',
          marks: 5,
          answerKey: 'Tags that describe meaning.',
        })
        .expect(201)
    ).body.data.id;

    const listB = (await api('get', `/lms/questions?courseId=${course}`, tb).expect(200)).body.data;
    expect(listB.map((x: { id: string }) => x.id)).not.toContain(q1);
    await api('get', `/lms/questions/${q1}`, tb).expect(404);
    await api('patch', `/lms/questions/${q1}`, tb).send({ body: 'Hijacked question' }).expect(404);
    await api('get', '/lms/questions', s1).expect(403);
  });

  it('tests: server timer, attempt limits, no answer-key leak, auto + manual evaluation', async () => {
    testId = (
      await api('post', '/lms/assessments', ta)
        .send({
          kind: 'test',
          courseId: course,
          batchId: batchA,
          title: 'HTML Unit Test',
          durationMin: 30,
          passMarks: 4,
          maxAttempts: 1,
        })
        .expect(201)
    ).body.data.id;
    await api('post', `/lms/assessments/${testId}/publish`, ta).expect(422); // no questions
    await api('put', `/lms/assessments/${testId}/questions`, ta)
      .send({ items: [{ questionId: q1 }, { questionId: q2 }, { questionId: q3 }] })
      .expect(200);
    await api('post', `/lms/assessments/${testId}/publish`, ta).expect(201);
    await api('put', `/lms/assessments/${testId}/questions`, ta)
      .send({ items: [{ questionId: q1 }] })
      .expect(409);
    await api('patch', `/lms/questions/${q1}`, ta).send({ body: 'Changed' }).expect(409); // locked once used

    const active = (await api('get', '/lms/student/assessments?bucket=active', s1).expect(200)).body
      .data;
    expect(active.map((x: { id: string }) => x.id)).toContain(testId);
    await api('post', `/lms/student/assessments/${testId}/start`, s3).expect(404);

    const start = (await api('post', `/lms/student/assessments/${testId}/start`, s1).expect(201))
      .body.data;
    s1Attempt = start.attemptId;
    expect(start.remainingSec).toBeGreaterThan(29 * 60);
    const raw = JSON.stringify(start);
    for (const leak of ['isCorrect', 'answerKey', 'explanation', 'Tags that describe meaning'])
      expect(raw).not.toContain(leak);
    // resume returns the same attempt
    expect(
      (await api('post', `/lms/student/assessments/${testId}/start`, s1).expect(201)).body.data
        .attemptId,
    ).toBe(s1Attempt);
    // another student cannot touch this attempt
    await api('put', `/lms/student/attempts/${s1Attempt}/answers`, s2)
      .send({ questionId: q1, selectedOptionIds: [q1Correct] })
      .expect(404);

    await api('put', `/lms/student/attempts/${s1Attempt}/answers`, s1)
      .send({ questionId: q1, selectedOptionIds: [q1Correct, q1Wrong] })
      .expect(422);
    await api('put', `/lms/student/attempts/${s1Attempt}/answers`, s1)
      .send({ questionId: q1, selectedOptionIds: [q1Correct] })
      .expect(200);
    await api('put', `/lms/student/attempts/${s1Attempt}/answers`, s1)
      .send({ questionId: q2, selectedOptionIds: [q2Wrong] })
      .expect(200);
    await api('put', `/lms/student/attempts/${s1Attempt}/answers`, s1)
      .send({ questionId: q3, answerText: 'Meaningful tags like header and article.' })
      .expect(200);

    const sub = (await api('post', `/lms/student/attempts/${s1Attempt}/submit`, s1).expect(201))
      .body.data;
    expect(sub.pendingReview).toBe(true);
    expect(sub.score).toBe('2.00');
    expect(JSON.stringify(sub)).not.toContain('isCorrect":true,"body'); // options without key
    expect(sub.questions[0].options[0]).not.toHaveProperty('isCorrect');
    expect(sub.questions[2]).not.toHaveProperty('answerKey');
    // duplicate submit is harmless
    expect(
      (await api('post', `/lms/student/attempts/${s1Attempt}/submit`, s1).expect(201)).body.data
        .score,
    ).toBe('2.00');
    expect(
      (await api('post', `/lms/student/assessments/${testId}/start`, s1).expect(409)).body.error
        .code,
    ).toBe('NO_ATTEMPTS_LEFT');

    // manual grading
    await api('post', `/lms/attempts/${s1Attempt}/grade`, ta)
      .send({ answers: [{ questionId: q1, marksAwarded: 2 }] })
      .expect(422);
    await api('post', `/lms/attempts/${s1Attempt}/grade`, ta)
      .send({ answers: [{ questionId: q3, marksAwarded: 6 }] })
      .expect(422);
    await api('post', `/lms/attempts/${s1Attempt}/grade`, tb)
      .send({ answers: [{ questionId: q3, marksAwarded: 3 }] })
      .expect(403);
    const g = (
      await api('post', `/lms/attempts/${s1Attempt}/grade`, ta)
        .send({ answers: [{ questionId: q3, marksAwarded: 3, feedback: 'Good examples.' }] })
        .expect(201)
    ).body.data;
    expect(g).toMatchObject({ status: 'graded', score: '5.00', percentage: '62.50', passed: true });
    expect(
      await prisma.auditLog.count({ where: { action: 'lms.attempt.graded', entityId: s1Attempt } }),
    ).toBe(1);

    // server-side deadline: device clock is irrelevant
    const st2 = (await api('post', `/lms/student/assessments/${testId}/start`, s2).expect(201)).body
      .data;
    await prisma.assessmentAttempt.update({
      where: { id: st2.attemptId },
      data: { deadlineAt: new Date(Date.now() - 120_000) },
    });
    const late = await api('put', `/lms/student/attempts/${st2.attemptId}/answers`, s2)
      .send({ questionId: q1, selectedOptionIds: [q1Correct] })
      .expect(409);
    expect(late.body.error.code).toBe('ATTEMPT_EXPIRED');
    const row = await prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: st2.attemptId } });
    expect(row.status).not.toBe('in_progress');
    expect(row.autoSubmitted).toBe(true);

    // staff view (attempt list) is scoped
    await api('get', `/lms/assessments/${testId}/attempts`, tb).expect(403);
    expect(
      (await api('get', `/lms/assessments/${testId}/attempts`, ta).expect(200)).body.meta.total,
    ).toBe(2);
  });

  it('quiz: immediate feedback and locked answers', async () => {
    const quiz = (
      await api('post', '/lms/assessments', ta)
        .send({
          kind: 'quiz',
          courseId: course,
          batchId: batchA,
          title: 'Quick HTML quiz',
          immediateFeedback: true,
        })
        .expect(201)
    ).body.data.id;
    await api('put', `/lms/assessments/${quiz}/questions`, ta)
      .send({ items: [{ questionId: q1 }] })
      .expect(200);
    await api('post', `/lms/assessments/${quiz}/publish`, ta).expect(201);
    const at = (await api('post', `/lms/student/assessments/${quiz}/start`, s1).expect(201)).body
      .data.attemptId;
    const fb = (
      await api('put', `/lms/student/attempts/${at}/answers`, s1)
        .send({ questionId: q1, selectedOptionIds: [q1Correct] })
        .expect(200)
    ).body.data;
    expect(fb.feedback).toMatchObject({ isCorrect: true, correctOptionIds: [q1Correct] });
    expect(
      (
        await api('put', `/lms/student/attempts/${at}/answers`, s1)
          .send({ questionId: q1, selectedOptionIds: [q1Wrong] })
          .expect(409)
      ).body.error.code,
    ).toBe('ANSWER_LOCKED');
    const r = (await api('post', `/lms/student/attempts/${at}/submit`, s1).expect(201)).body.data;
    expect(r).toMatchObject({ status: 'graded', score: '2.00', percentage: '100.00' });
  });

  it('assignments: ownership, deadlines, resubmission, grading', async () => {
    assignment = (
      await api('post', '/lms/assignments', ta)
        .send({
          batchId: batchA,
          courseId: course,
          title: 'Build a page',
          instructions: 'Use semantic tags.',
          dueAt: new Date(Date.now() + 86_400_000).toISOString(),
          maxMarks: 10,
        })
        .expect(201)
    ).body.data.id;
    await api('post', '/lms/assignments', tb)
      .send({
        batchId: batchA,
        courseId: course,
        title: 'Hijack',
        dueAt: new Date(Date.now() + 86_400_000).toISOString(),
        maxMarks: 10,
      })
      .expect(403);
    await api('get', `/lms/student/assignments/${assignment}`, s1).expect(404); // draft
    await api('post', `/lms/assignments/${assignment}/publish`, ta).expect(201);
    await api('get', `/lms/student/assignments/${assignment}`, s3).expect(404);

    const taFile = await upload(ta, PDF, 'ref.pdf');
    await api('post', `/lms/student/assignments/${assignment}/submit`, s1)
      .send({ fileIds: [taFile] })
      .expect(404);
    await api('post', `/lms/student/assignments/${assignment}/submit`, s1).send({}).expect(422);
    const myFile = await upload(s1, PDF, 'page.pdf');
    const sub = (
      await api('post', `/lms/student/assignments/${assignment}/submit`, s1)
        .send({ fileIds: [myFile], answerText: 'Done' })
        .expect(201)
    ).body.data;
    submissionId = sub.id;
    expect(
      (
        await api('post', `/lms/student/assignments/${assignment}/submit`, s1)
          .send({ answerText: 'again' })
          .expect(409)
      ).body.error.code,
    ).toBe('ALREADY_SUBMITTED');
    await api('get', `/lms/submissions/${submissionId}/files/${myFile}/url`, s2).expect(404);
    await api('get', `/lms/submissions/${submissionId}/files/${myFile}/url`, s1).expect(200);
    await api('get', `/lms/submissions/${submissionId}/files/${myFile}/url`, ta).expect(200);
    await api('get', `/lms/submissions/${submissionId}`, tb).expect(403);

    await api('post', `/lms/submissions/${submissionId}/grade`, ta).send({ marks: 11 }).expect(422);
    await api('post', `/lms/submissions/${submissionId}/return`, ta)
      .send({ feedback: 'Add a footer.' })
      .expect(201);
    const re = (
      await api('post', `/lms/student/assignments/${assignment}/submit`, s1)
        .send({ fileIds: [myFile], answerText: 'Fixed' })
        .expect(201)
    ).body.data;
    expect(re.version).toBe(2);
    const graded = (
      await api('post', `/lms/submissions/${submissionId}/grade`, ta)
        .send({ marks: 8.5, feedback: 'Nice work.' })
        .expect(201)
    ).body.data;
    expect(graded).toMatchObject({ status: 'reviewed', marks: '8.50' });
    const mine = (await api('get', `/lms/student/assignments?filter=reviewed`, s1).expect(200)).body
      .data;
    expect(mine[0]).toMatchObject({ id: assignment, myStatus: 'reviewed', myMarks: '8.50' });

    // past due date is enforced by the backend
    await prisma.assignment.update({
      where: { id: assignment },
      data: { dueAt: new Date(Date.now() - 60_000) },
    });
    expect(
      (
        await api('post', `/lms/student/assignments/${assignment}/submit`, s2)
          .send({ answerText: 'late' })
          .expect(409)
      ).body.error.code,
    ).toBe('DEADLINE_PASSED');
  });

  it('progress, completion rules and certificates come from real records', async () => {
    await api('patch', `/lms/courses/${course}/settings`, ta)
      .send({ level: 'beginner' })
      .expect(403);
    await api('patch', `/lms/courses/${course}/settings`, sa)
      .send({
        completionRules: {
          minLessonPercent: 100,
          requiredAssessmentIds: [testId],
          requiredAssignmentIds: [assignment],
        },
      })
      .expect(200);

    let c = (await api('get', `/lms/student/courses/${course}/completion`, s1).expect(200)).body
      .data;
    expect(c.completed).toBe(false); // lessons not done yet
    expect(
      (await api('post', `/lms/student/courses/${course}/certificate`, s1).expect(409)).body.error
        .code,
    ).toBe('COURSE_NOT_COMPLETED');

    for (const l of [textLesson, pdfLesson])
      await api('put', `/lms/student/lessons/${l}/progress`, s1)
        .send({ completed: true })
        .expect(200);
    const dash = (await api('get', '/lms/student/dashboard', s1).expect(200)).body.data;
    expect(dash.overallPercent).toBe(100);

    c = (await api('get', `/lms/student/courses/${course}/completion`, s1).expect(200)).body.data;
    expect(c).toMatchObject({ completed: true, eligible: true, lessonPercent: 100 });
    const cert = (await api('post', `/lms/student/courses/${course}/certificate`, s1).expect(201))
      .body.data;
    expect(cert.certificateNo).toMatch(/^CERT-.+-\d{4}-00001$/);
    // idempotent
    expect(
      (await api('post', `/lms/student/courses/${course}/certificate`, s1).expect(201)).body.data
        .id,
    ).toBe(cert.id);
    expect(
      (await api('post', `/lms/student/courses/${course}/certificate`, s2).expect(409)).body.error
        .code,
    ).toBe('COURSE_NOT_COMPLETED');

    const pdf = await api('get', `/lms/certificates/${cert.id}/pdf`, s1).expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    await api('get', `/lms/certificates/${cert.id}`, s2).expect(404);
    await api('get', `/lms/certificates/${cert.id}`, otherSa).expect(404);
    const v = (
      await http(app).get(`/api/v1/lms/certificates/verify/${cert.verifyCode}`).expect(200)
    ).body.data;
    expect(v).toMatchObject({
      valid: true,
      studentName: 'Asha Verma',
      courseTitle: 'Web Development',
    });
    expect(JSON.stringify(v)).not.toContain(s1Id);

    const prog = (await api('get', `/lms/progress/students?courseId=${course}`, ta).expect(200))
      .body.data;
    const row = prog.find((p: { student: { userId: string } }) => p.student.userId === s1Id);
    expect(row).toMatchObject({ progressPercent: 100, completedLessons: 2 });
    expect(prog.every((p: { batch: { id: string } }) => p.batch.id === batchA)).toBe(true);
    const progB = (await api('get', `/lms/progress/students?courseId=${course}`, tb).expect(200))
      .body.data;
    expect(progB.map((p: { student: { userId: string } }) => p.student.userId)).not.toContain(s1Id);
  });

  it('admin reports: branch and tenant isolation, aggregates only', async () => {
    const baSum = (await api('get', '/lms/reports/summary', ba).expect(200)).body.data;
    expect(baSum.map((r: { branch: { id: string } }) => r.branch.id)).toEqual([A.branchA]);
    expect(baSum[0]).toMatchObject({ courseCompletions: 1, certificatesIssued: 1 });
    await api('get', `/lms/reports/summary?branchId=${A.branchB}`, ba).expect(403);
    await api('get', '/lms/reports/summary', ta).expect(403);
    await api('get', '/lms/reports/summary', s1).expect(403);
    const saSum = (await api('get', '/lms/reports/summary', sa).expect(200)).body.data;
    expect(saSum.length).toBe(2);
    const courses = (await api('get', '/lms/reports/courses', sa).expect(200)).body.data;
    expect(courses[0]).toMatchObject({ completions: 1 });
    expect(JSON.stringify(courses)).not.toContain('Asha');
    const other = (await api('get', '/lms/reports/courses', otherSa).expect(200)).body.data;
    expect(other).toEqual([]);
    expect((await api('get', '/lms/assessments', otherSa).expect(200)).body.meta.total).toBe(0);
  });
});
