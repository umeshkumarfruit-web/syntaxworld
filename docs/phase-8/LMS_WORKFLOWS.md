# Phase 8 LMS: workflows, grading, progress and certificates

## 1. Content (trainer)
1. Trainer app → **Learning** → course → batch chip.
2. **Lessons** tab: add a module, then add lessons (video MP4 upload with progress, video link, PDF, text, or link). New lessons are drafts.
3. Publish a lesson. Students of that batch get a notification the first time it is published.
4. **Study materials** tab: upload PDF, DOCX, PPTX, XLSX, images or MP4, then publish.
5. Course-wide items (head office) show a lock icon and are read-only for trainers.

## 2. Tests and quizzes
1. Question bank → add questions (MCQ single, MCQ multiple, true/false, short answer, long answer). Questions have marks, negative marks, difficulty, topic and an explanation.
2. Create a test or quiz: duration, start and end time, attempt limit, pass marks, shuffle, show answers, instant feedback (quiz only).
3. Select questions (draft only). Publish. The API checks that there is at least one question, the times are valid and every objective question has a correct option.
4. After publishing, only the title, instructions, end time and result visibility can be changed. Questions are locked.

**Taking a test (student)**
- `start` creates the attempt and sets `deadlineAt = min(start + duration, closesAt)` on the **server**. The app counts down from `remainingSec` that the server sends. The phone clock is never used.
- Answers save one by one. When the app reopens, the same attempt resumes with the saved answers.
- After the deadline (+30 s network grace) the server rejects answers and finalizes the attempt (`autoSubmitted = true`). This also happens lazily when anyone reads it.
- Submit is idempotent: a double tap or a retry never creates two submissions.
- The answer key, `isCorrect` and explanations are **never** sent while the test is running. Results show correct answers only if the trainer enabled it, and only after the result release time.

## 3. Grading rules (`scoring.ts`)
- Objective question: all selected options must equal the correct set exactly → full marks. Otherwise → `−negativeMarks`. No answer → 0.
- Short and long answers wait for manual grading (`marksAwarded = null`). The attempt shows "Waiting for trainer review" until every subjective answer has marks.
- Total = sum of marks, never below 0. Percentage = total ÷ total marks × 100, rounded to 2 decimals (half up). `passed` = score ≥ pass marks (null if no pass marks are set or review is pending).
- All maths uses `Decimal`, never floating point.

## 4. Assignments
1. Trainer creates the assignment (instructions, reference files, due date, max marks, resubmission and late-submission options) and publishes it. Students get a notification.
2. Student submits files and/or text. Each resubmission creates a new **version**. Late submissions are flagged `isLate` and are only accepted if `allowLate` is on.
3. Trainer: Start review → Grade (marks + feedback) **or** Return for correction (feedback required, which reopens the submission for the student).
4. Students can only open their own files. Other files return 404.

## 5. Progress calculation
- Lesson progress is stored per student per lesson. Video: the app sends real playing seconds (`watchedSec`) and the position. A video completes at **90%** watched. Seeking to the end does not count.
- Course progress % = completed published lessons ÷ published lessons visible to the student (course-wide + their batch), rounded down.
- The dashboard shows overall %, upcoming tests, pending assignments, recent results and trainer feedback.

## 6. Completion rules
Set per course in `courses.completion_rules` (Super Admin):

| Rule | Default |
|---|---|
| `minLessonPercent` | 100 |
| `requiredAssessmentIds` | all published tests of the course for the student's batch |
| `requiredAssignmentIds` | none |
| `minScorePercent` | not set |

A course is never complete when it has no lessons and no required items. Every rule must pass. When eligible, a `CourseCompletion` row is saved with a snapshot of the facts (unique per student and course).

## 7. Certificates
- The student taps **Get certificate** once the course is complete. An admin can also issue one (`POST /lms/certificates`).
- Number: `CERT-{BRANCHCODE}-{YEAR}-{00001}` from the branch counter (no gaps or duplicates under concurrency). A random verification code is also generated.
- The PDF has the student name, course, branch, completion date, certificate number and verification code. Anyone can check it at `/lms/certificates/verify/:code`.
- One certificate per completion. Asking again returns the same certificate.
