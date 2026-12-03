/// Chosen on the login screen. The backend checks it (403 WRONG_ACCOUNT_TYPE) before issuing tokens.
enum AccountType {
  student,
  trainer;

  static AccountType? parse(String? v) => switch (v) {
    'student' => AccountType.student,
    'trainer' => AccountType.trainer,
    _ => null,
  };
}

/// `/auth/me` response: who is logged in and with which roles
class Session {
  const Session({
    required this.userId,
    required this.email,
    required this.phone,
    required this.instituteName,
    required this.roles,
    required this.permissions,
    this.mode,
    this.brandName,
    this.brandColor,
    this.brandLogoFileId,
  });

  final String userId;
  final String? email;
  final String? phone;
  final String instituteName;
  final List<String> roles;
  final Set<String> permissions;

  /// Branch branding (Super Admin sets it per branch). null = institute default
  final String? brandName;
  final String? brandColor;
  final String? brandLogoFileId;

  /// Account type used to log in on this phone (decides Student or Trainer screens)
  final AccountType? mode;

  bool get isStudent => roles.contains('student');
  bool get isTrainer => roles.contains('trainer');

  /// Which app area to show. Requires the matching role, so a stale stored value cannot open the wrong area.
  bool get asTrainer => isTrainer && (mode == AccountType.trainer || (mode == null && !isStudent));
  bool get asStudent => isStudent && !asTrainer;

  Session withMode(AccountType? m) => Session(
    userId: userId,
    email: email,
    phone: phone,
    instituteName: instituteName,
    roles: roles,
    permissions: permissions,
    mode: m,
    brandName: brandName,
    brandColor: brandColor,
    brandLogoFileId: brandLogoFileId,
  );

  factory Session.fromJson(Map<String, dynamic> j) {
    final user = j['user'] as Map<String, dynamic>;
    final brand = j['branding'] as Map<String, dynamic>?;
    return Session(
      userId: user['id'] as String,
      email: user['email'] as String?,
      phone: user['phone'] as String?,
      instituteName: (j['institute'] as Map<String, dynamic>)['name'] as String,
      roles: [for (final r in j['roles'] as List) (r as Map<String, dynamic>)['key'] as String],
      permissions: {for (final p in j['permissions'] as List) p as String},
      brandName: brand?['name'] as String?,
      brandColor: brand?['color'] as String?,
      brandLogoFileId: brand?['logoFileId'] as String?,
    );
  }
}
