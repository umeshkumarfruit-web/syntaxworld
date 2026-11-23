import { NON_ENGLISH_RE } from './lms.dto';
import { attemptDeadline, displayState, scoreAnswer, seededShuffle, totalScore } from './scoring';

describe('LMS scoring', () => {
  const base = { marks: '2', negativeMarks: '0.5', correctOptionIds: ['a'] };

  it('scores single choice / true-false', () => {
    expect(
      scoreAnswer({
        ...base,
        qtype: 'mcq_single',
        selectedOptionIds: ['a'],
      }).marksAwarded?.toString(),
    ).toBe('2');
    const wrong = scoreAnswer({ ...base, qtype: 'true_false', selectedOptionIds: ['b'] });
    expect(wrong.isCorrect).toBe(false);
    expect(wrong.marksAwarded?.toString()).toBe('-0.5');
    expect(
      scoreAnswer({ ...base, qtype: 'mcq_single', selectedOptionIds: [] }).marksAwarded?.toString(),
    ).toBe('0');
  });

  it('multi choice needs the exact set (no partial credit)', () => {
    const q = { ...base, qtype: 'mcq_multi' as const, correctOptionIds: ['a', 'b'] };
    expect(scoreAnswer({ ...q, selectedOptionIds: ['b', 'a'] }).isCorrect).toBe(true);
    expect(scoreAnswer({ ...q, selectedOptionIds: ['a'] }).isCorrect).toBe(false);
    expect(scoreAnswer({ ...q, selectedOptionIds: ['a', 'b', 'c'] }).isCorrect).toBe(false);
  });

  it('subjective answers wait for manual review', () => {
    const r = scoreAnswer({ ...base, qtype: 'long_answer', selectedOptionIds: [] });
    expect(r).toEqual({ isCorrect: null, marksAwarded: null });
  });

  it('totals with exact decimals, clamps at 0 and decides pass/fail', () => {
    const s = scoreAnswer({ ...base, qtype: 'mcq_single', selectedOptionIds: ['a'] }).marksAwarded!;
    const t = totalScore({ awarded: [s, s, s.negated().div(4)], totalMarks: 6, passMarks: 3.5 });
    expect(t.score.toString()).toBe('3.5');
    expect(t.percentage.toString()).toBe('58.33');
    expect(t.passed).toBe(true);
    const neg = totalScore({ awarded: [s.negated()], totalMarks: 2, passMarks: 1 });
    expect(neg.score.toString()).toBe('0');
    expect(neg.passed).toBe(false);
    const pending = totalScore({ awarded: [s, null], totalMarks: 4, passMarks: 1 });
    expect(pending.complete).toBe(false);
    expect(pending.passed).toBeNull();
  });

  it('deadline is the earlier of duration and closing time', () => {
    const start = new Date('2026-01-01T10:00:00Z');
    expect(attemptDeadline(start, 30, null)?.toISOString()).toBe('2026-01-01T10:30:00.000Z');
    expect(attemptDeadline(start, 30, new Date('2026-01-01T10:10:00Z'))?.toISOString()).toBe(
      '2026-01-01T10:10:00.000Z',
    );
    expect(attemptDeadline(start, null, null)).toBeNull();
  });

  it('shuffle is deterministic per seed', () => {
    const a = seededShuffle([1, 2, 3, 4, 5, 6], 'x');
    expect(seededShuffle([1, 2, 3, 4, 5, 6], 'x')).toEqual(a);
    expect([...a].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('derives the test state from server time', () => {
    const now = new Date('2026-05-01T00:00:00Z');
    const later = new Date('2026-06-01T00:00:00Z');
    const earlier = new Date('2026-04-01T00:00:00Z');
    expect(displayState({ status: 'published', opensAt: later, closesAt: null }, now)).toBe(
      'scheduled',
    );
    expect(displayState({ status: 'published', opensAt: earlier, closesAt: later }, now)).toBe(
      'active',
    );
    expect(displayState({ status: 'published', opensAt: null, closesAt: earlier }, now)).toBe(
      'completed',
    );
    expect(displayState({ status: 'draft', opensAt: null, closesAt: null }, now)).toBe('draft');
  });

  it('flags non-English (Indic script) content', () => {
    expect(NON_ENGLISH_RE.test('Introduction to Python')).toBe(false);
    expect(NON_ENGLISH_RE.test(String.fromCharCode(0x92a, 0x93e, 0x920))).toBe(true);
  });
});
