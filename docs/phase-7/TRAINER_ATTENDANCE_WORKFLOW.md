# Attendance workflow (trainer)

## Student attendance

1. **Attendance → Today** (or Dashboard → Today's classes) lists today's classes of assigned batches.
   Holidays are shown as cancelled; no button.
2. **Mark attendance** opens the roster. Everyone starts as **Present**; tap Late / Absent / Excused per student,
   or "Mark all present".
3. Nothing is sent until **Review and submit**. The review dialog shows the counts (Present, Late, Absent, Excused).
4. **Submit** sends one `POST /attendance/sessions` with every student.
5. After submit the session opens read-only with the note "Submitted attendance cannot be edited in the app.
   Ask your branch office for a correction."
6. Leaving the screen with unsaved changes asks "Discard attendance?".

Server rules (the app cannot bypass them):

| Rule | Result |
|---|---|
| Not today | 422 `ONLY_TODAY` |
| Batch not assigned to this trainer / other branch | 404 |
| Already submitted (double tap, two phones) | 409 `SESSION_EXISTS` → "Attendance for this class has already been submitted." |
| Trainer tries a correction | 403 (`attendance.correct` is admin-only) |

## Trainer's own day (My day card)

1. Tap **Check in**. The first time, a dialog explains why location is needed.
2. Android asks for permission ("While using the app" is enough).
3. The app reads the location **once**, rounds it to 6 decimals and sends it. The server compares it with the branch
   geofence and returns a verdict. The app never decides inside or outside itself.
4. Permission denied, GPS off or no fix → the trainer can choose **Check in without location**; the server records it
   with a risk flag for the admin to review.
5. **Check out** works the same way. After check-out the card shows a green tick.

No background location, no continuous tracking, and location is never read when the app opens.
