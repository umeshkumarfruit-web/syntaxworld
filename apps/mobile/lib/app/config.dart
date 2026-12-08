/// Shown in Profile and Help (keep in sync with pubspec.yaml version)
const appVersion = '1.0.4+23';

/// Build ke waqt `--dart-define` se. Dev: phone USB par `adb reverse tcp:4000 tcp:4000`,
/// isliye phone ka 127.0.0.1 = PC ka backend.
class AppConfig {
  const AppConfig({required this.apiBaseUrl, required this.instituteSlug, required this.isProd});

  final String apiBaseUrl;
  final String instituteSlug;
  final bool isProd;

  static const dev = AppConfig(
    apiBaseUrl: String.fromEnvironment('API_BASE_URL', defaultValue: 'http://127.0.0.1:4000/api/v1'),
    instituteSlug: String.fromEnvironment('INSTITUTE_SLUG', defaultValue: 'syntax-world'),
    isProd: false,
  );

  static const prod = AppConfig(
    apiBaseUrl: String.fromEnvironment('API_BASE_URL'),
    instituteSlug: String.fromEnvironment('INSTITUTE_SLUG', defaultValue: 'syntax-world'),
    isProd: true,
  );
}
