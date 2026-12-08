/// All user-facing text for the login type switch and the trainer area.
/// The app is English-only (en_US). Keep every new trainer string here.
abstract final class S {
  // ---------------------------------------------------------------- app / login
  static const appName = 'Student App';
  static const loginTitle = 'Welcome back';
  static const loginSubtitle = 'Log in to continue';
  static const loginAsLabel = 'I am a';
  static const student = 'Student';
  static const trainer = 'Trainer';
  static const trainerLoginHint = 'Trainer accounts are created by your branch office.';
  static const notAStudentApp = 'This app is for students and trainers. Staff should use the admin web panel.';

  // ---------------------------------------------------------------- trainer navigation
  static const navDashboard = 'Dashboard';
  static const navBatches = 'My Batches';
  static const navAttendance = 'Attendance';
  static const navLearning = 'Learning';
  static const navProfile = 'Profile';

  // ---------------------------------------------------------------- dashboard
  static String hello(String name) => 'Hello, $name';
  static const employeeId = 'Employee ID';
  static const todaysClasses = "Today's classes";
  static const noClassesToday = 'No classes scheduled for today.';
  static const holidayToday = 'Holiday';
  static const markAttendance = 'Mark attendance';
  static const attendanceMarked = 'Attendance marked';
  static const viewAttendance = 'View';
  static const overview = 'Overview';
  static const assignedBatches = 'Assigned batches';
  static const assignedStudents = 'Students';
  static const pendingAttendance = 'Attendance pending';
  static const sessionsThisMonth = 'Marked this month';
  static const quickActions = 'Quick actions';
  static const viewAll = 'View all';
  static const profileLoadFailed = 'Could not load your profile';
  static const myStudents = 'My students';
  static const timetable = 'Timetable';
  static const notifications = 'Notifications';
  static const notices = 'Notices';
  static const help = 'Help';
  static const notAssigned = 'You are not assigned to any batch yet';
  static const notAssignedHint = 'Your branch office assigns batches to trainers.';

  // ---------------------------------------------------------------- my day (staff check-in)
  static const myDay = 'My day';
  static const checkIn = 'Check in';
  static const checkOut = 'Check out';
  static const notCheckedIn = 'You have not checked in today.';
  static String checkedInAt(String t) => 'Checked in at $t';
  static String checkedOutAt(String t) => 'Checked out at $t';
  static const late = 'Late';
  static const locationWhyTitle = 'Use your location?';
  static const locationWhyBody =
      'Your location is read once, only when you tap Check in or Check out, so the branch can confirm '
      'you are at the branch. It is never tracked in the background.';
  static const continueLabel = 'Continue';
  static const cancel = 'Cancel';
  static const locationDenied =
      'Location permission was not given. You can still check in; the branch office will see that no location was shared.';
  static const locationOff = 'Location is turned off. You can still check in without location.';
  static const checkInWithoutLocation = 'Check in without location';
  static const outsideBranch = 'You appear to be outside the branch area. The branch office will review this.';
  static const checkedInOk = 'Checked in';
  static const checkedInAtBranch = 'Checked in at branch';
  static const selfCheckInsNote =
      'Students who checked in at the branch are already marked. Mark the rest (for example online class).';
  static const checkedOutOk = 'Checked out';

  // ---------------------------------------------------------------- batches
  static const batchDetails = 'Batch details';
  static const course = 'Course';
  static const branch = 'Branch';
  static const startDate = 'Start date';
  static const endDate = 'End date';
  static const notFixed = 'Not fixed yet';
  static const classDays = 'Class days';
  static const classTiming = 'Class timing';
  static const classroom = 'Classroom';
  static const notRecorded = 'Not recorded';
  static const notScheduled = 'Not scheduled yet';
  static const students = 'Students';
  static String studentsCount(int n) => n == 1 ? '1 student' : '$n students';
  static const noStudentsInBatch = 'No students in this batch yet.';
  static const batchAnnouncements = 'Notices';
  static const noBatches = 'No assigned batches';

  // ---------------------------------------------------------------- students
  static const searchStudents = 'Search by name or Student ID';
  static const allBatches = 'All batches';
  static const noStudentsFound = 'No students found';
  static const studentProfile = 'Student profile';
  static const studentId = 'Student ID';
  static const enrollment = 'Enrollment';
  static const enrolledOn = 'Enrolled on';
  static const attendanceSummary = 'Attendance summary';
  static const recentClasses = 'Recent classes';
  static const noAttendanceYet = 'No attendance recorded yet.';
  static const privacyNote = 'Contact details are visible only to the branch office.';
  static const learningProgressSoon = 'Learning progress will appear here when the learning module is released.';

  // ---------------------------------------------------------------- attendance
  static const today = 'Today';
  static const history = 'History';
  static const noHistory = 'No attendance sessions yet';
  static const present = 'Present';
  static const absent = 'Absent';
  static const lateStatus = 'Late';
  static const excused = 'Leave';
  static const markAllPresent = 'Mark all present';
  static const loadMore = 'Load more';
  static String ofClasses(int n) => n == 1 ? 'of 1 class' : 'of $n classes';
  static const reviewAndSubmit = 'Review and submit';
  static const submit = 'Submit attendance';
  static const reviewTitle = 'Submit attendance?';
  static String reviewBody(int p, int l, int a, int e) =>
      'Present: $p, Late: $l, Absent: $a, Leave: $e.\n\nAfter submitting, only the branch office can change it.';
  static const submitted = 'Attendance submitted';
  static const alreadySubmitted = 'Attendance for this class has already been submitted.';
  static const onlyToday = "Trainers can mark only today's attendance.";
  static const sessionDetails = 'Attendance';
  static const finalizedNote =
      'Submitted attendance cannot be edited in the app. Ask your branch office for a correction.';
  static String markedBy(String who) => 'Marked by $who';
  static const discardTitle = 'Discard attendance?';
  static const discardBody = 'Your changes have not been submitted.';
  static const discard = 'Discard';
  static const keepEditing = 'Keep editing';

  // ---------------------------------------------------------------- timetable
  static const weeklyTimetable = 'Weekly timetable';
  static const next14Days = 'Next 14 days';
  static const noUpcomingClasses = 'No upcoming classes';
  static String noClass(String reason) => 'No class: $reason';
  static const timetableNote =
      'Built from batch schedules and the holiday list. Rescheduled classes are not recorded yet; check Notices for changes.';

  // ---------------------------------------------------------------- learning (Phase 8)
  static const learningTitle = 'Learning';
  static const materials = 'Learning materials';
  static const materialsDesc = 'Upload PDFs, notes, images and video links for your batches.';
  static const tests = 'Tests and quizzes';
  static const testsDesc = 'Create multiple-choice tests, publish them and review results.';
  static const assignments = 'Assignments';
  static const assignmentsDesc = 'Give assignments with due dates, review submissions and add feedback.';
  static const learningSoonNote = 'These tools will be available in the next update.';
  static const myCourses = 'My courses';

  // ---------------------------------------------------------------- profile
  static const profileTitle = 'Profile';
  static const contact = 'Contact';
  static const email = 'Email';
  static const phone = 'Mobile';
  static const notProvided = 'Not provided';
  static const work = 'Work';
  static const role = 'Role';
  static const status = 'Account status';
  static const courses = 'Courses';
  static const batches = 'Batches';
  static const joinedOn = 'Joined on';
  static const adminManaged = 'Name, mobile, branch and role are managed by your branch office.';
  static const changePhoto = 'Change photo';
  static const photoUpdated = 'Profile photo updated';
  static const changePassword = 'Change password';
  static const helpAndSupport = 'Help and support';
  static const logOut = 'Log out';
  static const logOutTitle = 'Log out?';
  static const logOutBody = 'You will need your password to log in again on this phone.';
  static String version(String v) => 'Version $v';

  // ---------------------------------------------------------------- help
  static const trainerFaq = [
    (
      'How do I mark attendance?',
      "Open Attendance, choose today's class, mark each student and tap Review and submit. You can mark only today's classes for your own batches.",
    ),
    (
      'I made a mistake in submitted attendance.',
      'Submitted attendance cannot be edited in the app. Ask your branch office; corrections are recorded with a reason.',
    ),
    (
      'Why do I not see a batch?',
      'You see only the batches your branch office has assigned to you. Ask the branch office to assign the batch.',
    ),
    (
      'Why is location needed for check-in?',
      'Location is read once when you check in or out, to confirm you are at the branch. It is not tracked in the background.',
    ),
    ('When can I upload notes and tests?', 'Learning materials, tests and assignments are coming in the next update.'),
  ];
  static const contactBranch = 'Contact your branch office for account, batch or attendance changes.';
  static const faq = 'Frequently asked questions';
  static const about = 'About';

  // ---------------------------------------------------------------- gallery permission
  static const galleryPermissionTitle = 'Allow photo access';
  static const galleryPermissionSettingsBody =
      'Photo access is turned off for this app. Open Settings and allow Photos to choose a picture from your gallery.';
  static const galleryPermissionDenied = 'Allow photo access to choose a picture from your gallery.';
  static const openSettings = 'Open settings';
}
