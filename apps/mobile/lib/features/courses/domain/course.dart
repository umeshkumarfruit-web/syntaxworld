import '../../../core/api/api_x.dart';
import '../../../shared/models/ref.dart';
import '../../batches/domain/batch.dart';

class CourseModule {
  const CourseModule({required this.id, required this.title, required this.position});

  final String id;
  final String title;
  final int position;

  factory CourseModule.fromJson(Json j) =>
      CourseModule(id: j['id'] as String, title: j['title'] as String, position: (j['position'] ?? 0) as int);
}

class Course {
  const Course({
    required this.id,
    required this.code,
    required this.title,
    required this.description,
    required this.baseFee,
    required this.durationDays,
    required this.status,
    required this.thumbnailId,
    required this.modules,
  });

  final String id;
  final String code;
  final String title;
  final String? description;
  final String baseFee;
  final int? durationDays;
  final String status;
  final String? thumbnailId;
  final List<CourseModule> modules;

  String get durationLabel {
    final d = durationDays;
    if (d == null || d <= 0) return 'Duration not set';
    if (d % 30 == 0) return '${d ~/ 30} month${d == 30 ? '' : 's'}';
    if (d % 7 == 0) return '${d ~/ 7} week${d == 7 ? '' : 's'}';
    return '$d days';
  }

  factory Course.fromJson(Json j) => Course(
    id: j['id'] as String,
    code: j['code'] as String,
    title: j['title'] as String,
    description: j['description'] as String?,
    baseFee: (j['baseFee'] ?? '0.00') as String,
    durationDays: j['durationDays'] as int?,
    status: j['status'] as String,
    thumbnailId: j['thumbnailId'] as String?,
    modules: [for (final m in (j['modules'] as List? ?? const [])) CourseModule.fromJson(m as Json)]
      ..sort((a, b) => a.position.compareTo(b.position)),
  );
}

class OpenBatch {
  const OpenBatch({
    required this.id,
    required this.code,
    required this.name,
    required this.startDate,
    required this.endDate,
    required this.status,
    required this.schedule,
    required this.seatsLeft,
    required this.branchName,
    this.enrolled = false,
    this.online,
  });

  final String id;
  final String code;
  final String name;
  final String startDate;
  final String? endDate;
  final String status;
  final Schedule? schedule;
  final int? seatsLeft;
  final String branchName;
  final bool enrolled;

  /// Set when the branch sells this batch in the app (full fee, instant access)
  final OnlineAdmission? online;

  bool get full => seatsLeft == 0;

  factory OpenBatch.fromJson(Json j) => OpenBatch(
    id: j['id'] as String,
    code: j['code'] as String,
    name: j['name'] as String,
    startDate: j['startDate'] as String,
    endDate: j['endDate'] as String?,
    status: j['status'] as String,
    schedule: Schedule.maybe(j['schedule']),
    seatsLeft: j['seatsLeft'] as int?,
    branchName: ((j['branch'] as Json?)?['name'] ?? '') as String,
    enrolled: (j['enrolled'] ?? false) as bool,
    online: j['onlineAdmission'] == null ? null : OnlineAdmission.fromJson(j['onlineAdmission'] as Json),
  );
}

class OnlineAdmission {
  const OnlineAdmission({required this.price, required this.feePlanName, required this.available});

  final String price;
  final String feePlanName;

  /// False when seats are full, already enrolled, or the branch has no payment gateway
  final bool available;

  factory OnlineAdmission.fromJson(Json j) => OnlineAdmission(
    price: j['price'] as String,
    feePlanName: (j['feePlanName'] ?? '') as String,
    available: (j['available'] ?? false) as bool,
  );
}

class FeePlanOption {
  const FeePlanOption({
    this.id = '',
    required this.name,
    required this.totalAmount,
    required this.installmentCount,
    String? firstInstallment,
  }) : firstInstallment = firstInstallment ?? totalAmount;

  final String id;
  final String name;
  final String totalAmount;
  final int installmentCount;

  /// Amount of EMI 1: paying this online confirms the admission
  final String firstInstallment;

  bool get isEmi => installmentCount > 1 && firstInstallment != totalAmount;

  factory FeePlanOption.fromJson(Json j) => FeePlanOption(
    id: (j['id'] ?? '') as String,
    name: j['name'] as String,
    totalAmount: j['totalAmount'] as String,
    installmentCount: (j['installmentCount'] ?? 1) as int,
    firstInstallment: j['firstInstallment'] as String?,
  );
}

/// `GET /me/courses/:id/batches`: open batches in the student's own branch + fee plans
class CourseAvailability {
  const CourseAvailability({required this.batches, required this.feePlans});

  final List<OpenBatch> batches;
  final List<FeePlanOption> feePlans;

  factory CourseAvailability.fromJson(Json j) => CourseAvailability(
    batches: [for (final b in j['batches'] as List) OpenBatch.fromJson(b as Json)],
    feePlans: [for (final p in j['feePlans'] as List) FeePlanOption.fromJson(p as Json)],
  );
}

class AdmissionRequest {
  const AdmissionRequest({
    required this.id,
    required this.status,
    required this.note,
    required this.decisionNote,
    required this.createdAt,
    required this.decidedAt,
    required this.courseId,
    required this.courseTitle,
    required this.batch,
    required this.branch,
  });

  final String id;
  final String status;
  final String? note;
  final String? decisionNote;
  final DateTime createdAt;
  final DateTime? decidedAt;
  final String courseId;
  final String courseTitle;
  final NamedRef? batch;
  final NamedRef branch;

  bool get pending => status == 'pending';

  factory AdmissionRequest.fromJson(Json j) => AdmissionRequest(
    id: j['id'] as String,
    status: j['status'] as String,
    note: j['note'] as String?,
    decisionNote: j['decisionNote'] as String?,
    createdAt: DateTime.parse(j['createdAt'] as String),
    decidedAt: j['decidedAt'] == null ? null : DateTime.parse(j['decidedAt'] as String),
    courseId: (j['course'] as Json)['id'] as String,
    courseTitle: (j['course'] as Json)['title'] as String,
    batch: NamedRef.maybe(j['batch']),
    branch: NamedRef.fromJson(j['branch'] as Json),
  );
}
