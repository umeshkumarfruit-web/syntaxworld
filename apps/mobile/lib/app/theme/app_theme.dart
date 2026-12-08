import 'package:google_fonts/google_fonts.dart';
import 'package:material_ui/material_ui.dart';

import '../../shared/widgets/glass.dart' show FadeSlidePageTransitionsBuilder;

/// Jyoti Coaching design (dark glass) + light version. Design: claude.ai/artifact/P4y3D7gRcuKRyHkyGvtR1i
/// Neutral/text rang [brightness] ke hisaab se badalte hain; app.dart ise set karta hai
/// aur rang badalne par poora tree naya banata hai.
abstract final class AppColors {
  static Brightness brightness = Brightness.dark;
  static bool get isDark => brightness == Brightness.dark;
  static Color _p(int dark, int light) => Color(isDark ? dark : light);

  static Color get bg => _p(0xFF090C1C, 0xFFF4F5FB);
  static Color get sheet => _p(0xFF121630, 0xFFFFFFFF);

  /// Card = white 5% + white 8% border (light: white card + navy 10% border)
  static Color get card => _p(0x0DFFFFFF, 0xFFFFFFFF);
  static Color get cardBorder => _p(0x14FFFFFF, 0x1A1A1F45);
  static Color get glassBorder => _p(0x17FFFFFF, 0x241A1F45);

  /// Halka fill/track (dark par safed, light par navy)
  static Color get faint => _p(0x1AFFFFFF, 0x141A1F45);

  static const primary = Color(0xFF6C6CFF);
  static const violet = Color(0xFF8B5CF6);
  static Color get primarySoft => _p(0xFFA5A6FF, 0xFF4F46E5);
  static Color get lavender => _p(0xFFC7C9FF, 0xFF4338CA);

  static const gold = Color(0xFFFFB547);
  static Color get goldSoft => _p(0xFFFFC66B, 0xFFB45309);
  static Color get goldMuted => _p(0xFFE9C98F, 0xFF92600A);
  static const green = Color(0xFF34D399);
  static Color get greenSoft => _p(0xFF6EE7B7, 0xFF059669);
  static const pink = Color(0xFFF472B6);
  static Color get pinkSoft => _p(0xFFF9A8D4, 0xFFDB2777);
  static const danger = Color(0xFFF87171);
  static Color get dangerSoft => _p(0xFFFCA5A5, 0xFFDC2626);
  static Color get blueSoft => _p(0xFF93C5FD, 0xFF2563EB);
  static const cyan = Color(0xFF22D3EE);
  static Color get cyanSoft => _p(0xFF67E8F9, 0xFF0891B2);

  static Color get text => _p(0xFFF4F5FB, 0xFF141833);
  static Color get muted => _p(0xFF9AA3C7, 0xFF5B6488);
  static Color get navInactive => _p(0xFF8A93B8, 0xFF4B5378);
  /// Bottom nav: transparent glass (peeche ka content blur hokar dikhta hai)
  static Color get navBg => _p(0x59161A3A, 0x5CFFFFFF);
  static Color get navBorder => _p(0x29FFFFFF, 0xCCFFFFFF);
  static Color get navShadow => _p(0x66000000, 0x262A1F8F);

  /// Hamesha gehre card (Student ID) par - dono mode mein same
  static const idLavender = Color(0xFFC7C9FF);
  static const idGold = Color(0xFFFFC66B);
  static const idGreen = Color(0xFF6EE7B7);

  static const primaryGradient = LinearGradient(
    colors: [primary, violet],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );

  /// Student ID card (dono mode mein gehra, text safed)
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

  /// Screen ke peeche base
  static LinearGradient get bgGradient => LinearGradient(
    colors: isDark
        ? const [Color(0xFF0E1230), Color(0xFF090C1C), Color(0xFF070914)]
        : const [Color(0xFFE9EBFF), Color(0xFFF4F5FB), Color(0xFFFFFFFF)],
    stops: const [0, 0.45, 1],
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
  static TextStyle mono({double size = 19, Color? color}) => GoogleFonts.jetBrainsMono(
    fontSize: size,
    fontWeight: FontWeight.w600,
    color: color ?? AppColors.goldSoft,
    letterSpacing: 0.5,
  );
}

/// Card decoration: glass by default, or tinted (e.g. gold for fees)
/// Fill top-left se halka chamakta hai (glass par roshni jaisa)
BoxDecoration glassDecoration({Color? tint, double radius = AppRadius.card}) => BoxDecoration(
  gradient: LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: tint == null
        ? (AppColors.isDark
              ? const [Color(0x14FFFFFF), Color(0x08FFFFFF)]
              : const [Color(0xFFFFFFFF), Color(0xFFF8F9FF)])
        : [tint.withValues(alpha: 0.14), tint.withValues(alpha: 0.05)],
  ),
  borderRadius: BorderRadius.circular(radius),
  border: Border.all(color: tint == null ? AppColors.cardBorder : tint.withValues(alpha: 0.22)),
  // light mode: halki indigo shadow taaki safed card background se alag dikhe
  boxShadow: AppColors.isDark ? null : const [BoxShadow(color: Color(0x142A1F8F), blurRadius: 18, offset: Offset(0, 6))],
);

ThemeData buildAppTheme() {
  final b = AppColors.brightness;
  final base = ThemeData(useMaterial3: true, brightness: b);
  final scheme = ColorScheme.fromSeed(
    seedColor: AppColors.primary,
    brightness: b,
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
    borderSide: BorderSide(color: AppColors.cardBorder),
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
        side: BorderSide(color: AppColors.cardBorder),
      ),
    ),
    dividerTheme: DividerThemeData(color: AppColors.cardBorder, space: 1),
    listTileTheme: ListTileThemeData(iconColor: AppColors.muted, textColor: AppColors.text),
    iconTheme: IconThemeData(color: AppColors.text),
    progressIndicatorTheme: ProgressIndicatorThemeData(
      color: AppColors.primary,
      linearTrackColor: AppColors.faint,
      circularTrackColor: AppColors.faint,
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
        side: BorderSide(color: AppColors.glassBorder),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.control)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: AppColors.card,
      labelStyle: TextStyle(color: AppColors.muted),
      hintStyle: TextStyle(color: AppColors.muted),
      border: controlBorder,
      enabledBorder: controlBorder,
      focusedBorder: controlBorder.copyWith(borderSide: const BorderSide(color: AppColors.primary, width: 1.5)),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: AppColors.sheet,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.hero),
        side: BorderSide(color: AppColors.glassBorder),
      ),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: AppColors.sheet,
      surfaceTintColor: Colors.transparent,
      dragHandleColor: AppColors.glassBorder,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadius.hero))),
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: AppColors.sheet,
      contentTextStyle: TextStyle(color: AppColors.text),
      behavior: SnackBarBehavior.floating,
    ),
    badgeTheme: BadgeThemeData(backgroundColor: AppColors.gold, textColor: AppColors.bg),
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
        (s) => s.contains(WidgetState.selected) ? AppColors.primary : AppColors.faint,
      ),
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: ButtonStyle(
        backgroundColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.selected) ? AppColors.primary : AppColors.card,
        ),
        foregroundColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.selected) ? Colors.white : AppColors.text,
        ),
        side: WidgetStatePropertyAll(BorderSide(color: AppColors.cardBorder)),
      ),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: AppColors.card,
      selectedColor: AppColors.primary,
      side: BorderSide(color: AppColors.cardBorder),
      labelStyle: TextStyle(color: AppColors.text, fontWeight: FontWeight.w600),
    ),
    tabBarTheme: TabBarThemeData(
      labelColor: AppColors.text,
      unselectedLabelColor: AppColors.muted,
      indicatorColor: AppColors.primary,
      dividerColor: AppColors.cardBorder,
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: AppColors.sheet,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.control),
        side: BorderSide(color: AppColors.cardBorder),
      ),
    ),
  );
}

/// [b] ke rang se theme (AppColors.brightness thodi der ke liye badal kar)
ThemeData buildTheme(Brightness b) {
  final prev = AppColors.brightness;
  AppColors.brightness = b;
  try {
    return buildAppTheme();
  } finally {
    AppColors.brightness = prev;
  }
}
