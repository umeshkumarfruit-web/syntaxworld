import '../../../core/api/api_x.dart';
import '../../../shared/models/ref.dart';

class Guardian {
  const Guardian({required this.name, required this.phone, required this.relation, required this.isPrimary});

  final String name;
  final String phone;
  final String relation;
  final bool isPrimary;

  factory Guardian.fromJson(Json j) => Guardian(
    name: j['name'] as String,
    phone: j['phone'] as String,
    relation: j['relation'] as String,
    isPrimary: (j['isPrimary'] ?? false) as bool,
  );
}

/// `GET /me/profile`. Student ID, branch and batches are controlled by the backend (read-only here).
class StudentProfile {
  const StudentProfile({
    required this.id,
    required this.studentCode,
    required this.fullName,
    required this.email,
    required this.phone,
    required this.dob,
    required this.gender,
    required this.address,
    required this.photoFileId,
    required this.homeBranch,
    required this.batches,
    required this.guardians,
  });

  final String id;
  final String studentCode;
  final String fullName;
  final String? email;
  final String? phone;
  final String? dob;
  final String? gender;
  final String? address;
  final String? photoFileId;
  final NamedRef homeBranch;
  final List<NamedRef> batches;
  final List<Guardian> guardians;

  bool get isEnrolled => batches.isNotEmpty;
  Guardian? get primaryGuardian => guardians.where((g) => g.isPrimary).firstOrNull ?? guardians.firstOrNull;

  String get initials {
    final parts = fullName.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return '?';
    return (parts.first[0] + (parts.length > 1 ? parts.last[0] : '')).toUpperCase();
  }

  factory StudentProfile.fromJson(Json j) => StudentProfile(
    id: j['id'] as String,
    studentCode: j['studentCode'] as String,
    fullName: j['fullName'] as String,
    email: j['email'] as String?,
    phone: j['phone'] as String?,
    dob: j['dob'] as String?,
    gender: j['gender'] as String?,
    address: j['address'] as String?,
    photoFileId: j['photoFileId'] as String?,
    homeBranch: NamedRef.fromJson(j['homeBranch'] as Json),
    batches: [for (final b in (j['batches'] as List? ?? const [])) NamedRef.fromJson(b as Json)],
    guardians: [for (final g in (j['guardians'] as List? ?? const [])) Guardian.fromJson(g as Json)],
  );
}
