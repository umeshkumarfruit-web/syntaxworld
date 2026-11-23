# Phase 8 LMS: test report

Date: 2026-11-23. Machine: Windows 11, 8 GB RAM.

| Suite | Command | Result |
|---|---|---|
| Backend typecheck and lint | `npm run typecheck; npm run lint` | Pass |
| Backend unit (scoring, deadlines, shuffle, completion rules) | `npm test -- src/lms` | 29 / 29 pass |
| Backend e2e, Phase 8 | `npm run test:e2e -- test/phase8-lms.e2e-spec.ts` (test DB) | 8 / 8 pass |
| Backend e2e, full regression (Phases 1 to 8) | `npm run test:e2e` (test DB) | 139 / 139 pass |
| Mobile static analysis | `flutter analyze` | No issues |
| Mobile tests (incl. English-only scan, LMS widgets) | `flutter test` | 48 / 48 pass |
| Admin web typecheck | `npx tsc --noEmit` | Pass |

## What the Phase 8 e2e tests prove
1. **Content isolation**: a trainer cannot create or change content of another batch (403), and students outside the batch get 404. Course-wide content is Super Admin only. Hindi or Devanagari input is rejected.
2. **Media**: signed links work, reject tampering, and support HTTP Range (206). A student cannot get links for unpublished content.
3. **Question bank**: a question used in a published test cannot be edited (409 `QUESTION_IN_USE`).
4. **Tests**: no answer key or `isCorrect` while the test is running. Auto-evaluation is correct, including negative marks and the floor at 0. Manual grading for subjective answers. The server deadline rejects late answers and auto-submits. Double submit is safe. There is only one in-progress attempt per student.
5. **Quiz**: instant feedback, and the answer locks after feedback.
6. **Assignments**: versioned resubmission, late rules, return for correction, and another student's file returns 404.
7. **Completion and certificates**: not eligible until the rules pass. The certificate number is sequential per branch. The same certificate is returned on repeat requests. The PDF downloads. Public verification works.
8. **Reports**: a Branch Admin sees only their own branch (403 for another branch). Trainers and students get 403. Other institutes are isolated.

## Mobile tests added (`test/lms_test.dart`)
- The English validator matches the backend rule.
- My Learning shows progress, courses and pending assignments from the API.
- Attempt screen: the countdown comes from the server's `remainingSec`, an answer is saved with the selected option, and submit asks for confirmation before anything is sent.
- The question form sends options with the correct answer marked.

## Not covered by automated tests (manual check recommended)
- Real video playback on a device (the `video_player` plugin needs a device or emulator).
- File picker and share sheet (native plugins).
