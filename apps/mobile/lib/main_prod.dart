import 'app/config.dart';
import 'main_dev.dart' show bootstrap;

/// flutter build apk -t lib/main_prod.dart --dart-define=API_BASE_URL=https://...
void main() {
  assert(AppConfig.prod.apiBaseUrl.startsWith('https://'), 'Production API must be HTTPS');
  if (!AppConfig.prod.apiBaseUrl.startsWith('https://')) {
    throw StateError('API_BASE_URL (https) is required for production builds');
  }
  bootstrap(AppConfig.prod);
}
