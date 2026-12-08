import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../core/push/push_service.dart';
import 'router.dart';
import 'theme/brand.dart';
import 'theme/theme_mode.dart';
import 'theme/app_theme.dart';
import 'theme/tokens.dart';

Object? _lastKey;

void _rebuildAll(Element el) {
  el.markNeedsBuild();
  el.visitChildren(_rebuildAll);
}

class SyntaxWorldApp extends ConsumerWidget {
  const SyntaxWorldApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Lock-screen push: registers this phone after login (no-op without Firebase config)
    ref.watch(pushControllerProvider);
    final brand = ref.watch(brandProvider);
    SwColors.applyBrand(brand.color);
    final mode = ref.watch(themeModeProvider);
    final brightness = switch (mode) {
      ThemeMode.light => Brightness.light,
      ThemeMode.dark => Brightness.dark,
      ThemeMode.system => MediaQuery.platformBrightnessOf(context),
    };
    AppColors.brightness = brightness;
    final key = (brand.color, brightness);
    if (_lastKey != null && _lastKey != key) {
      // Router ke GlobalKey wale screens (tabs) naye nahi bante aur unke const widgets
      // purane rang pakde rehte hain - isliye agle frame mein har element dobara build karo
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final root = WidgetsBinding.instance.rootElement;
        if (root != null) _rebuildAll(root);
      });
    }
    _lastKey = key;
    return MaterialApp.router(
      // Rang (brand ya light/dark) badle toh poora tree naya bane (static rang bhi)
      key: ValueKey(key),
      title: brand.name,
      locale: const Locale('en', 'US'),
      debugShowCheckedModeBanner: false,
      theme: buildTheme(brightness),
      darkTheme: buildTheme(brightness),
      themeMode: mode,
      routerConfig: ref.watch(routerProvider),
    );
  }
}
