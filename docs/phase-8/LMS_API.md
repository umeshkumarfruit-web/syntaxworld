# Phase 8 LMS API

Base: `/api/v1`. All routes need a JWT unless marked public. The full schema is in Swagger (`/api/v1/docs`).
Errors use the standard shape `{ error: { code, message, status } }`. All text inputs must be English (validation error 400: "... must be written in English").

## Trainer / admin (`/lms`)

| Area | Routes |
|---|---|
| Courses | `GET courses` · `GET courses/:courseId/outline?batchId=` · `PATCH courses/:courseId/settings` (completion rules, Super Admin) |
| Modules | `POST courses/:courseId/modules` · `PATCH/DELETE modules/:id` · `PUT modules/:moduleId/lessons/order` |
| Lessons | `POST modules/:moduleId/lessons` · `PATCH/DELETE lessons/:id` · `POST lessons/:id/publish|unpublish` · `GET lessons/:id/media` |
| Materials | `GET/POST materials` · `PATCH/DELETE materials/:id` · `POST materials/:id/publish|unpublish` · `GET materials/:id/media` |
| Question bank | `GET/POST questions` · `GET/PATCH questions/:id` · `POST questions/:id/archive|restore` · `GET courses/:courseId/topics` |
| Tests & quizzes | `GET/POST assessments` · `GET/PATCH assessments/:id` · `PUT assessments/:id/questions` · `POST assessments/:id/publish|close|archive` · `GET assessments/:id/attempts` · `GET attempts/:id` · `POST attempts/:id/grade` |
| Assignments | `GET/POST assignments` · `GET/PATCH/DELETE assignments/:id` · `POST assignments/:id/publish` · `GET assignments/:id/submissions` · `GET assignments/:id/attachments/:fileId/url` |
| Submissions | `GET submissions/:id` · `GET submissions/:id/files/:fileId/url` · `POST submissions/:id/review|grade|return` |
| Progress | `GET progress/students?courseId=&batchId=` |
| Certificates | `POST certificates` (admin issue) · `GET certificates/:id` · `GET certificates/:id/pdf` |
| Reports (read-only) | `GET reports/summary?branchId=` · `GET reports/courses?branchId=` |

## Student (`/lms/student`)

| Area | Routes |
|---|---|
| Dashboard | `GET dashboard` |
| Courses | `GET courses` · `GET courses/:courseId` · `GET courses/:courseId/completion` · `POST courses/:courseId/certificate` · `GET certificates` |
| Lessons | `GET lessons/:id` (with previous/next) · `PUT lessons/:id/progress` `{positionSec, watchedSec, completed}` |
| Materials | `GET materials?courseId=` · `POST materials/:id/viewed` |
| Tests & quizzes | `GET assessments?kind=test|quiz&bucket=active|upcoming|completed` · `GET assessments/:id` · `POST assessments/:id/start` · `GET attempts/:id` · `PUT attempts/:id/answers` · `POST attempts/:id/submit` · `GET attempts/:id/result` |
| Assignments | `GET assignments?filter=pending|submitted|reviewed` · `GET assignments/:id` · `POST assignments/:id/submit` `{fileIds, answerText}` |

## Public

- `GET /lms/certificates/verify/:code`: confirms a certificate (name, course, date). It shows no other personal data.
- `GET /media/:token`: signed, expiring file link (default 1 hour, `MEDIA_URL_TTL_SEC`). Supports `Range` for video seeking.

## Important error codes

| Code | Meaning |
|---|---|
| `ATTEMPT_EXPIRED` | Server time is past the deadline (plus 30 s grace). The attempt was auto-submitted |
| `ATTEMPT_SUBMITTED` / `ANSWER_LOCKED` | Answer can no longer change (quiz with instant feedback locks after the first answer) |
| `NO_ATTEMPTS_LEFT`, `TEST_NOT_OPEN`, `TEST_CLOSED`, `ATTEMPT_IN_PROGRESS` | Start is not allowed |
| `INVALID_TEST_CONFIG` | Publish blocked (no questions, bad times, objective question without a correct option) |
| `MARKS_TOO_HIGH` | Grade is above the question or assignment maximum |
| `QUESTION_IN_USE` (409) | The question is used in a published test. Create a new version instead |
| `DEADLINE_PASSED`, `ALREADY_SUBMITTED` | Assignment submit is not allowed |
| `VIDEO_NOT_WATCHED` | The video lesson needs 90% real watch time before it can be marked complete |
| `COURSE_NOT_COMPLETED` | Completion rules are not met yet, so no certificate |
| `FILE_TOO_LARGE` | Upload is over the limit (`UPLOAD_MAX_MB`, video `VIDEO_UPLOAD_MAX_MB`) |
