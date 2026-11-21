# Learning materials, tests and assignments

Decision (approved): **Trainer core in Phase 7, LMS in Phase 8.**

The database already has the tables (LearningMaterial, Assessment, Question, QuestionOption, AssessmentAttempt,
Assignment, AssignmentSubmission, Lecture) but there are **no APIs** yet. The app therefore shows:

- **Learning tab** → "My courses" (real assigned courses) + three "Coming soon" cards: Study materials, Tests, Assignments.
- **Student profile** → "Learning progress will appear here when the learning module is released."

No sample or fake content is shown.

Phase 8 plan (needs approval before starting): upload material as files (stored in file storage, not in PostgreSQL),
publish per batch, MCQ tests with attempts and scoring, assignments with submissions and grading, plus the matching
screens in the trainer and student modes of this app.
