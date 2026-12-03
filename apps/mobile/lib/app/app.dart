import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'router.dart';
import 'theme/brand.dart';
import 'theme/theme_mode.dart';
import 'theme/app_theme.dart';
import 'theme/tokens.dart';

class SyntaxWorldApp extends ConsumerWidget {
  const SyntaxWorldApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final brand = ref.watch(brandProvider);
    SwColors.applyBrand(brand.color);
    final mode = ref.watch(themeModeProvider);
    final brightness = switch (mode) {
      ThemeMode.light => Brightness.light,
      ThemeMode.dark => Brightness.dark,
      ThemeMode.system => MediaQuery.platformBrightnessOf(context),
    };
    AppColors.brightness = brightness;
    return MaterialApp.router(
      // Rang (brand ya light/dark) badle toh poora tree naya bane (static rang bhi)
      key: ValueKey((brand.color, brightness)),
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
