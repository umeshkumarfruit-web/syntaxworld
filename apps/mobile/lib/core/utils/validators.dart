/// Form validators. They mirror the backend rules, but the backend is always the final check.
abstract final class Validators {
  static final _email = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]{2,}$');

  static String? required(String? v, [String label = 'This field']) =>
      (v == null || v.trim().isEmpty) ? '$label is required' : null;

  static String? email(String? v, {bool optional = false}) {
    final s = v?.trim() ?? '';
    if (s.isEmpty) return optional ? null : 'Email is required';
    if (s.length > 254 || !_email.hasMatch(s)) return 'Enter a valid email address';
    return null;
  }

  /// Indian mobile: 10 digits starting 6-9, optional +91 / 0 prefix
  static String? mobile(String? v, {bool optional = false}) {
    final s = (v ?? '').replaceAll(RegExp(r'[\s-]'), '');
    if (s.isEmpty) return optional ? null : 'Mobile number is required';
    return normalizeMobile(s) == null ? 'Enter a valid 10-digit mobile number' : null;
  }

  /// "+91 98765-43210" / "09876543210" / "9876543210" -> "+919876543210"; invalid -> null
  static String? normalizeMobile(String v) {
    var s = v.replaceAll(RegExp(r'[\s-]'), '');
    if (s.startsWith('+91')) {
      s = s.substring(3);
    } else if (s.length == 12 && s.startsWith('91')) {
      s = s.substring(2);
    } else if (s.length == 11 && s.startsWith('0')) {
      s = s.substring(1);
    }
    return RegExp(r'^[6-9]\d{9}$').hasMatch(s) ? '+91$s' : null;
  }

  /// Same rules as backend `passwordProblems`
  static List<String> passwordProblems(String p) => [
    if (p.length < 10) 'at least 10 characters',
    if (p.length > 128) 'at most 128 characters',
    if (!RegExp('[A-Za-z]').hasMatch(p)) 'at least one letter',
    if (!RegExp(r'\d').hasMatch(p)) 'at least one number',
  ];

  static String? password(String? v) {
    if (v == null || v.isEmpty) return 'Password is required';
    final p = passwordProblems(v);
    return p.isEmpty ? null : 'Password needs ${p.join(', ')}';
  }

  static String? confirm(String? v, String original) => (v ?? '') != original ? 'Passwords do not match' : null;

  static String? fullName(String? v) {
    final s = v?.trim() ?? '';
    if (s.length < 2) return 'Enter your full name';
    if (s.length > 120) return 'Name is too long';
    return null;
  }
}
