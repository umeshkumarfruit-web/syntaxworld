import 'package:material_ui/material_ui.dart';

import 'tokens.dart';

ThemeData _base(Brightness b) {
  final dark = b == Brightness.dark;
  final scheme = ColorScheme.fromSeed(
    seedColor: SwColors.indigo,
    brightness: b,
    primary: dark ? SwColors.indigoSoft : SwColors.indigo,
    surface: dark ? SwColors.midnight : Colors.white,
    error: SwColors.danger,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: dark ? SwColors.midnight : SwColors.pearl,
    appBarTheme: AppBarTheme(
      backgroundColor: dark ? SwColors.midnight : SwColors.pearl,
      foregroundColor: dark ? Colors.white : SwColors.ink,
      elevation: 0,
      centerTitle: false,
    ),
    cardTheme: CardThemeData(
      color: dark ? SwColors.midnight2 : Colors.white,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(SwRadius.card),
        side: BorderSide(color: dark ? Colors.white12 : SwColors.line),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: dark ? SwColors.midnight2 : Colors.white,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(SwRadius.control),
        borderSide: const BorderSide(color: SwColors.line),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(SwRadius.control),
        borderSide: BorderSide(color: dark ? Colors.white24 : SwColors.line),
      ),
    ),
  );
}

final lightTheme = _base(Brightness.light);
final darkTheme = _base(Brightness.dark);
