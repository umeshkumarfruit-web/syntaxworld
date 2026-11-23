import { detectFileType } from '../storage/file-type';
import { evaluateRules } from './progress.service';

describe('course completion rules', () => {
  const facts = { totalLessons: 10, completedLessons: 10, assessments: [], assignments: [] };

  it('never completes an empty course just because it was opened', () => {
    expect(evaluateRules({}, { ...facts, totalLessons: 0, completedLessons: 0 }).eligible).toBe(
      false,
    );
  });

  it('defaults to 100% lessons', () => {
    expect(evaluateRules({}, facts).eligible).toBe(true);
    expect(evaluateRules({}, { ...facts, completedLessons: 9 }).eligible).toBe(false);
    expect(
      evaluateRules({ minLessonPercent: 80 }, { ...facts, completedLessons: 8 }).eligible,
    ).toBe(true);
  });

  it('requires passing required tests, reviewed assignments and the minimum average', () => {
    const tests = [
      { id: 't1', title: 'Unit test 1', passed: true, bestPercent: 70 },
      { id: 't2', title: 'Unit test 2', passed: true, bestPercent: 50 },
    ];
    const asg = [{ id: 'a1', title: 'Project', reviewed: true }];
    const ok = evaluateRules(
      { minScorePercent: 60 },
      { ...facts, assessments: tests, assignments: asg },
    );
    expect(ok.averageScore).toBe(60);
    expect(ok.eligible).toBe(true);
    expect(
      evaluateRules({ minScorePercent: 61 }, { ...facts, assessments: tests, assignments: asg })
        .eligible,
    ).toBe(false);
    expect(
      evaluateRules({}, { ...facts, assessments: [{ ...tests[0], passed: false }] }).eligible,
    ).toBe(false);
    expect(
      evaluateRules({}, { ...facts, assignments: [{ ...asg[0], reviewed: false }] }).eligible,
    ).toBe(false);
  });
});

describe('Phase 8 upload types', () => {
  it('accepts MP4 and Office files, rejects other containers', () => {
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom\0\0\0\0')]);
    expect(detectFileType(mp4)?.mime).toBe('video/mp4');
    expect(
      detectFileType(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypqt  ')])),
    ).toBeNull();
    const zip = (name: string) =>
      Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(`....${name}....`)]);
    expect(detectFileType(zip('word/document.xml'))?.ext).toBe('docx');
    expect(detectFileType(zip('ppt/presentation.xml'))?.ext).toBe('pptx');
    expect(detectFileType(zip('evil/payload.exe'))).toBeNull();
  });
});
