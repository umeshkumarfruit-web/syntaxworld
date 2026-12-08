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

/// `GET /me/profile/documents`. Office verifies against the original.
class StudentDocument {
  const StudentDocument({
    required this.id,
    required this.fileId,
    required this.docType,
    required this.status,
    required this.note,
    required this.createdAt,
    required this.fileName,
    required this.mimeType,
    required this.canView,
  });

  final String id;
  final String fileId;
  final String docType;
  final String status; // pending | verified | rejected
  final String? note;
  final String createdAt;
  final String? fileName;
  final String? mimeType;
  final bool canView;

  static const labels = {
    'photo': 'Passport photo',
    'aadhaar': 'Aadhaar card',
    'id_proof': 'Other ID proof',
    'marksheet': 'Marksheet',
    'transfer_certificate': 'Transfer certificate (TC)',
    'birth_certificate': 'Birth certificate',
    'other': 'Other',
  };

  /// Types a student can upload (photo is changed from the profile)
  static const uploadTypes = ['aadhaar', 'id_proof', 'marksheet', 'transfer_certificate', 'birth_certificate', 'other'];

  String get label => labels[docType] ?? docType;
  bool get isImage => mimeType?.startsWith('image/') ?? docType == 'photo';
  bool get canRemove => status != 'verified' && docType != 'photo';

  factory StudentDocument.fromJson(Json j) {
    final f = j['file'] as Json?;
    return StudentDocument(
      id: j['id'] as String,
      fileId: j['fileId'] as String,
      docType: j['docType'] as String,
      status: j['verifyStatus'] as String,
      note: j['verifyNote'] as String?,
      createdAt: j['createdAt'] as String,
      fileName: f?['originalName'] as String?,
      mimeType: f?['mimeType'] as String?,
      canView: (j['canView'] ?? false) as bool,
    );
  }
}
