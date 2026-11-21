import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';

/// Syntax World logo mark (no image asset needed)
class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.size = 72});

  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: SwColors.gold,
        borderRadius: BorderRadius.circular(size * 0.28),
        boxShadow: [
          BoxShadow(color: SwColors.gold.withValues(alpha: 0.35), blurRadius: 24, offset: const Offset(0, 8)),
        ],
      ),
      child: Text(
        'SW',
        style: TextStyle(
          color: SwColors.midnight,
          fontWeight: FontWeight.w800,
          fontSize: size * 0.38,
          letterSpacing: 1,
        ),
      ),
    );
  }
}

/// Shown while the app checks the saved session with the backend
class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      body: DecoratedBox(
        decoration: BoxDecoration(gradient: SwColors.heroGradient),
        child: SizedBox.expand(
          child: SafeArea(
            child: Column(
              children: [
                Spacer(flex: 3),
                BrandMark(size: 84),
                SizedBox(height: 20),
                Text(
                  'Syntax World',
                  style: TextStyle(color: Colors.white, fontSize: 30, fontWeight: FontWeight.w800),
                ),
                SizedBox(height: 6),
                Text('Learn. Build. Grow.', style: TextStyle(color: Colors.white70, fontSize: 15)),
                Spacer(flex: 2),
                SizedBox(
                  width: 26,
                  height: 26,
                  child: CircularProgressIndicator(strokeWidth: 2.5, color: SwColors.goldDark),
                ),
                SizedBox(height: 12),
                Text('Syntax World Student', style: TextStyle(color: Colors.white54, fontSize: 12)),
                SizedBox(height: 32),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
