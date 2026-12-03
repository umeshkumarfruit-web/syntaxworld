import 'dart:math';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Tokens sirf Android Keystore-backed secure storage mein (SharedPreferences kabhi nahi).
class TokenStore {
  TokenStore([FlutterSecureStorage? storage]) : _s = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _s;
  static const _access = 'sw_access';
  static const _refresh = 'sw_refresh';
  static const _device = 'sw_device_uid';
  static const _onboarded = 'sw_onboarding_done';
  static const _loginAs = 'sw_login_as';
  static const _brand = 'sw_last_brand';
  static const _theme = 'sw_theme_mode';

  String? _accessCache;

  Future<String?> get accessToken async => _accessCache ??= await _s.read(key: _access);
  Future<String?> get refreshToken => _s.read(key: _refresh);

  Future<void> save(String access, String refresh) async {
    _accessCache = access;
    await _s.write(key: _access, value: access);
    await _s.write(key: _refresh, value: refresh);
  }

  Future<void> clear() async {
    _accessCache = null;
    await _s.delete(key: _access);
    await _s.delete(key: _refresh);
    await _s.delete(key: _loginAs);
  }

  /// 'student' or 'trainer': the account type chosen at login (not a secret)
  Future<String?> get loginAs => _s.read(key: _loginAs);
  Future<void> setLoginAs(String v) => _s.write(key: _loginAs, value: v);

  /// Onboarding is shown only once per install (not a secret, kept here to avoid another package)
  /// Is phone par aakhri branch branding (naam + rang) - login screen ke liye
  Future<String?> get lastBrand => _s.read(key: _brand);
  Future<void> setLastBrand(String json) => _s.write(key: _brand, value: json);

  /// 'system' | 'light' | 'dark'
  Future<String?> get themeMode => _s.read(key: _theme);
  Future<void> setThemeMode(String v) => _s.write(key: _theme, value: v);

  Future<bool> get onboardingDone async => (await _s.read(key: _onboarded)) == '1';
  Future<void> setOnboardingDone() => _s.write(key: _onboarded, value: '1');

  /// Is install ki pehchaan (device binding / sessions list ke liye)
  Future<String> deviceUid() async {
    final existing = await _s.read(key: _device);
    if (existing != null) return existing;
    final r = Random.secure();
    final uid = List.generate(16, (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
    await _s.write(key: _device, value: uid);
    return uid;
  }
}
