import 'package:google_fonts/google_fonts.dart';
import 'package:material_ui/material_ui.dart';

import '../../shared/widgets/glass.dart' show FadeSlidePageTransitionsBuilder;

/// Jyoti Coaching design (dark glass). Design: claude.ai/artifact/P4y3D7gRcuKRyHkyGvtR1i
abstract final class AppColors {
  static const bg = Color(0xFF090C1C);
  static const sheet = Color(0xFF121630);

  /// Card = white 5% + white 8% border
  static const card = Color(0x0DFFFFFF);
  static const cardBorder = Color(0x14FFFFFF);
  static const glassBorder = Color(0x17FFFFFF);

  static const primary = Color(0xFF6C6CFF);
  static const violet = Color(0xFF8B5CF6);
  static const primarySoft = Color(0xFFA5A6FF);
  static const lavender = Color(0xFFC7C9FF);

  static const gold = Color(0xFFFFB547);
  static const goldSoft = Color(0xFFFFC66B);
  static const goldMuted = Color(0xFFE9C98F);
  static const green = Color(0xFF34D399);
  static const greenSoft = Color(0xFF6EE7B7);
  static const pink = Color(0xFFF472B6);
  static const pinkSoft = Color(0xFFF9A8D4);
  static const danger = Color(0xFFF87171);
  static const cyan = Color(0xFF22D3EE);
  static const cyanSoft = Color(0xFF67E8F9);

  static const text = Color(0xFFF4F5FB);
  static const muted = Color(0xFF9AA3C7);
  static const navInactive = Color(0xFF8A93B8);
  static const navBg = Color(0xD1121630);

  static const primaryGradient = LinearGradient(
    colors: [primary, violet],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );

  /// Student ID card
  static const idCardGradient = LinearGradient(
    colors: [Color(0xFF4F46E5), Color(0xFF2A1F8F), Color(0xFF160F4D)],
    stops: [0, 0.55, 1],
    begin: Alignment(-0.7, -1),
    end: Alignment(0.7, 1),
  );

  static const goldGradient = LinearGradient(colors: [gold, Color(0xFFFFD58A)]);

  /// Aurora (indigo -> violet -> pink) - highlights, progress, loaders
  static const auroraGradient = LinearGradient(
    colors: [primary, violet, pink],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );

  /// Screen ke peeche base: upar halka indigo, neeche gehra navy
  static const bgGradient = LinearGradient(
    colors: [Color(0xFF0E1230), bg, Color(0xFF070914)],
    stops: [0, 0.45, 1],
    begin: Alignment.topCenter,
    end: Alignment.bottomCenter,
  );
}

abstract final class AppRadius {
  static const tile = 16.0;
  static const card = 20.0;
  static const hero = 26.0;
  static const control = 14.0;
}

abstract final class AppText {
  static TextStyle mono({double size = 19, Color color = AppColors.goldSoft}) =>
      GoogleFonts.jetBrainsMono(fontSize: size, fontWeight: FontWeight.w600, color: color, letterSpacing: 0.5);
}

/// Card decoration: glass by default, or tinted (e.g. gold for fees)
/// Fill top-left se halka chamakta hai (glass par roshni jaisa)
BoxDecoration glassDecoration({Color? tint, double radius = AppRadius.card}) => BoxDecoration(
  gradient: LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: tint == null
        ? const [Color(0x14FFFFFF), Color(0x08FFFFFF)]
        : [tint.withValues(alpha: 0.14), tint.withValues(alpha: 0.05)],
  ),
  borderRadius: BorderRadius.circular(radius),
  border: Border.all(color: tint == null ? AppColors.cardBorder : tint.withValues(alpha: 0.22)),
);

ThemeData buildAppTheme() {
  final base = ThemeData(useMaterial3: true, brightness: Brightness.dark);
  final scheme = ColorScheme.fromSeed(
    seedColor: AppColors.primary,
    brightness: Brightness.dark,
    primary: AppColors.primary,
    onPrimary: Colors.white,
    secondary: AppColors.violet,
    tertiary: AppColors.gold,
    surface: AppColors.bg,
    onSurface: AppColors.text,
    onSurfaceVariant: AppColors.muted,
    surfaceContainerHighest: AppColors.sheet,
    error: AppColors.danger,
    outline: AppColors.glassBorder,
    outlineVariant: AppColors.cardBorder,
  );
  final text = GoogleFonts.plusJakartaSansTextTheme(base.textTheme)
      .apply(bodyColor: AppColors.text, displayColor: AppColors.text);
  final controlBorder = OutlineInputBorder(
    borderRadius: BorderRadius.circular(AppRadius.control),
    borderSide: const BorderSide(color: AppColors.cardBorder),
  );

  return base.copyWith(
    colorScheme: scheme,
    scaffoldBackgroundColor: AppColors.bg,
    canvasColor: AppColors.bg,
    textTheme: text,
    primaryTextTheme: text,
    appBarTheme: AppBarTheme(
      backgroundColor: AppColors.bg,
      foregroundColor: AppColors.text,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: GoogleFonts.plusJakartaSans(
        fontSize: 20,
        fontWeight: FontWeight.w800,
        color: AppColors.text,
        letterSpacing: -0.3,
      ),
    ),
    cardTheme: CardThemeData(
      color: AppColors.card,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.card),
        side: const BorderSide(color: AppColors.cardBorder),
      ),
    ),
    dividerTheme: const DividerThemeData(color: AppColors.cardBorder, space: 1),
    listTileTheme: const ListTileThemeData(iconColor: AppColors.muted, textColor: AppColors.text),
    iconTheme: const IconThemeData(color: AppColors.text),
    progressIndicatorTheme: ProgressIndicatorThemeData(
      color: AppColors.primary,
      linearTrackColor: const Color(0x1AFFFFFF),
      circularTrackColor: const Color(0x14FFFFFF),
      borderRadius: BorderRadius.circular(99),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: AppColors.primarySoft,
        textStyle: GoogleFonts.plusJakartaSans(fontSize: 13, fontWeight: FontWeight.w600),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        minimumSize: const Size(64, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.control)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: AppColors.text,
        side: const BorderSide(color: AppColors.glassBorder),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.control)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: AppColors.card,
      labelStyle: const TextStyle(color: AppColors.muted),
      hintStyle: const TextStyle(color: AppColors.muted),
      border: controlBorder,
      enabledBorder: controlBorder,
      focusedBorder: controlBorder.copyWith(borderSide: const BorderSide(color: AppColors.primary, width: 1.5)),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: AppColors.sheet,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.hero),
        side: const BorderSide(color: AppColors.glassBorder),
      ),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: AppColors.sheet,
      surfaceTintColor: Colors.transparent,
      dragHandleColor: Color(0x40FFFFFF),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadius.hero))),
    ),
    snackBarTheme: const SnackBarThemeData(
      backgroundColor: AppColors.sheet,
      contentTextStyle: TextStyle(color: AppColors.text),
      behavior: SnackBarBehavior.floating,
    ),
    badgeTheme: const BadgeThemeData(backgroundColor: AppColors.gold, textColor: AppColors.bg),
    pageTransitionsTheme: const PageTransitionsTheme(
      builders: {
        TargetPlatform.android: FadeSlidePageTransitionsBuilder(),
        TargetPlatform.iOS: FadeSlidePageTransitionsBuilder(),
      },
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith(
        (s) => s.contains(WidgetState.selected) ? Colors.white : AppColors.muted,
      ),
      trackColor: WidgetStateProperty.resolveWith(
        (s) => s.contains(WidgetState.selected) ? AppColors.primary : const Color(0x1FFFFFFF),
      ),
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: ButtonStyle(
        backgroundColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.selected) ? AppColors.primary : AppColors.card,
        ),
        foregroundColor: const WidgetStatePropertyAll(AppColors.text),
        side: const WidgetStatePropertyAll(BorderSide(color: AppColors.cardBorder)),
      ),
    ),
    chipTheme: const ChipThemeData(
      backgroundColor: AppColors.card,
      selectedColor: AppColors.primary,
      side: BorderSide(color: AppColors.cardBorder),
      labelStyle: TextStyle(color: AppColors.text, fontWeight: FontWeight.w600),
    ),
    tabBarTheme: const TabBarThemeData(
      labelColor: AppColors.text,
      unselectedLabelColor: AppColors.muted,
      indicatorColor: AppColors.primary,
      dividerColor: AppColors.cardBorder,
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: AppColors.sheet,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.control),
        side: const BorderSide(color: AppColors.cardBorder),
      ),
    ),
  );
}

/// Purana naam (app.dart isko bulata hai). Design sirf dark hai.
ThemeData buildTheme(Brightness _) => buildAppTheme();
