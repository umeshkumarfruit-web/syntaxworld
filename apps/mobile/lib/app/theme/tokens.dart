import 'package:material_ui/material_ui.dart';

/// SyntaxWorld design tokens (docs/10-ui-ux-module-map.md)
abstract final class SwColors {
  static const midnight = Color(0xFF0B1226);
  static const midnight2 = Color(0xFF1E2360);
  static const indigo = Color(0xFF5B5BF0);
  static const indigoHi = Color(0xFF6D5DFC);
  static const indigoLo = Color(0xFF4B48E0);
  static const indigoSoft = Color(0xFF8B8BFF);
  static const gold = Color(0xFFE8B65A);
  static const goldDark = Color(0xFFF2C97A);
  static const goldText = Color(0xFF9A6B12);
  static const pearl = Color(0xFFF6F5FB);
  static const ink = Color(0xFF12152B);
  static const muted = Color(0xFF5B6478);
  static const line = Color(0xFFE4E2EF);
  static const success = Color(0xFF12805C);
  static const warning = Color(0xFFB86E00);
  static const danger = Color(0xFFC2334D);

  static const heroGradient = LinearGradient(
    colors: [midnight, midnight2],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );
  static const buttonGradient = LinearGradient(
    colors: [indigoHi, indigoLo],
    begin: Alignment.topCenter,
    end: Alignment.bottomCenter,
  );
}

abstract final class SwRadius {
  static const card = 20.0;
  static const control = 12.0;
}
