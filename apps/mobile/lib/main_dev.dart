import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'app/app.dart';
import 'app/config.dart';
import 'core/providers.dart';

/// flutter run -t lib/main_dev.dart   (phone USB: adb reverse tcp:4000 tcp:4000)
void main() => bootstrap(AppConfig.dev);

void bootstrap(AppConfig config) {
  WidgetsFlutterBinding.ensureInitialized();
  Intl.defaultLocale = 'en_US'; // English-only app; dates never follow the phone language
  runApp(ProviderScope(overrides: [configProvider.overrideWithValue(config)], child: const SyntaxWorldApp()));
}
