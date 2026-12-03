import 'package:material_ui/material_ui.dart';

import 'app_theme.dart';

/// Purane screens ke tokens, ab naye dark "glass" design (app_theme.dart AppColors) par.
/// Neutral rang AppColors se aate hain, isliye light/dark dono mein sahi.
abstract final class SwColors {
  static const midnight = Color(0xFF090C1C);
  static const midnight2 = Color(0xFF1A1F45);

  // Branch theme se badalte hain (applyBrand). Default: design ka indigo -> violet.
  static Color indigo = const Color(0xFF6C6CFF);
  static Color indigoHi = const Color(0xFF6C6CFF);
  static Color indigoLo = const Color(0xFF8B5CF6);
  static Color indigoSoft = const Color(0xFFA5A6FF);
  static Color heroTop = const Color(0xFF4F46E5);
  static Color heroBottom = const Color(0xFF160F4D);

  /// Branch ka rang lagao (null = default)
  static void applyBrand(Color? c) {
    if (c == null) {
      indigo = const Color(0xFF6C6CFF);
      indigoHi = const Color(0xFF6C6CFF);
      indigoLo = const Color(0xFF8B5CF6);
      indigoSoft = const Color(0xFFA5A6FF);
      heroTop = const Color(0xFF4F46E5);
      heroBottom = const Color(0xFF160F4D);
      return;
    }
    indigo = c;
    indigoHi = Color.lerp(c, Colors.white, 0.08)!;
    indigoLo = Color.lerp(c, const Color(0xFF8B5CF6), 0.5)!;
    indigoSoft = Color.lerp(c, Colors.white, 0.4)!;
    heroTop = Color.lerp(c, Colors.black, 0.15)!;
    heroBottom = Color.lerp(c, Colors.black, 0.75)!;
  }

  static const gold = Color(0xFFFFB547);
  static const goldDark = Color(0xFFFFC66B);

  /// Paise ka rang (background ke hisaab se padhne layak)
  static Color get goldText => AppColors.isDark ? gold : const Color(0xFFB45309);
  static Color get pearl => AppColors.bg;
  static Color get ink => AppColors.text;
  static Color get muted => AppColors.muted;
  static Color get line => AppColors.cardBorder;
  static const success = Color(0xFF34D399);
  static const warning = Color(0xFFFFB547);
  static const danger = Color(0xFFF87171);
  static const info = Color(0xFF60A5FA);

  static LinearGradient get heroGradient => LinearGradient(
    colors: [heroTop, Color.lerp(heroTop, heroBottom, 0.55)!, heroBottom],
    stops: const [0, 0.55, 1],
    begin: const Alignment(-0.7, -1),
    end: const Alignment(0.7, 1),
  );
  static LinearGradient get buttonGradient =>
      LinearGradient(colors: [indigoHi, indigoLo], begin: Alignment.topLeft, end: Alignment.bottomRight);
}

abstract final class SwRadius {
  static const card = 20.0;
  static const control = 14.0;
}
