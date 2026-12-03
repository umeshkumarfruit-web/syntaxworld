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
    return MaterialApp.router(
      // Rang badle toh poora tree naya bane (static rang bhi)
      key: ValueKey(brand.color),
      title: brand.name,
      locale: const Locale('en', 'US'),
      debugShowCheckedModeBanner: false,
      theme: buildTheme(Brightness.light),
      darkTheme: buildTheme(Brightness.dark),
      themeMode: ref.watch(themeModeProvider),
      routerConfig: ref.watch(routerProvider),
    );
  }
}
