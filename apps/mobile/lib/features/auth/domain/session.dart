/// `/auth/me` ka jawab: kaun hai, kis role mein
class Session {
  const Session({
    required this.userId,
    required this.email,
    required this.phone,
    required this.instituteName,
    required this.roles,
    required this.permissions,
  });

  final String userId;
  final String? email;
  final String? phone;
  final String instituteName;
  final List<String> roles;
  final Set<String> permissions;

  bool get isStudent => roles.contains('student');
  bool get isTrainer => roles.contains('trainer');

  factory Session.fromJson(Map<String, dynamic> j) {
    final user = j['user'] as Map<String, dynamic>;
    return Session(
      userId: user['id'] as String,
      email: user['email'] as String?,
      phone: user['phone'] as String?,
      instituteName: (j['institute'] as Map<String, dynamic>)['name'] as String,
      roles: [for (final r in j['roles'] as List) (r as Map<String, dynamic>)['key'] as String],
      permissions: {for (final p in j['permissions'] as List) p as String},
    );
  }
}
