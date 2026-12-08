import 'dart:io';
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';

import '../../../app/theme/app_theme.dart';
import '../../../shared/widgets/glass.dart';
import '../../../shared/widgets/loaders.dart';

import 'package:flutter_animate/flutter_animate.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/theme/brand.dart';
import '../../../app/theme/tokens.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../profile/data/profile_repository.dart';

/// Branch logo: login ke baad server se (aur phone par save), login se pehle / offline saved copy.
final brandLogoProvider = FutureProvider<Uint8List?>((ref) async {
  final signedIn = ref.watch(authControllerProvider) is SignedIn;
  final id = ref.watch(brandProvider.select((b) => b.logoFileId));
  final file = File('${(await getApplicationSupportDirectory()).path}/brand_logo');
  if (signedIn && id == null) {
    // Branch ka logo hata diya gaya: purani copy bhi hatao
    if (await file.exists()) await file.delete();
    return null;
  }
  if (id != null) {
    try {
      final bytes = await ref.watch(photoProvider(id).future);
      await file.writeAsBytes(bytes, flush: true);
      return bytes;
    } catch (_) {
      // network / server error: saved copy dikhao
    }
  }
  return await file.exists() ? await file.readAsBytes() : null;
});

/// Branch ka logo (saved copy bhi, login se pehle) ya naam ke initials
class BrandMark extends ConsumerWidget {
  const BrandMark({super.key, this.size = 72});

  final double size;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final brand = ref.watch(brandProvider);
    final radius = BorderRadius.circular(size * 0.28);
    final initials = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: brand.color ?? SwColors.gold,
        borderRadius: radius,
        boxShadow: [
          BoxShadow(
            color: (brand.color ?? SwColors.gold).withValues(alpha: 0.35),
            blurRadius: 24,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: Text(
        brand.initials,
        style: TextStyle(
          color: brand.color == null ? SwColors.midnight : Colors.white,
          fontWeight: FontWeight.w800,
          fontSize: size * 0.38,
          letterSpacing: 1,
        ),
      ),
    );
    final bytes = ref.watch(brandLogoProvider).value;
    if (bytes == null) return initials;
    return ClipRRect(
      borderRadius: radius,
      child: Container(
        width: size,
        height: size,
        color: Colors.white,
        padding: EdgeInsets.all(size * 0.06),
        child: Image.memory(bytes, fit: BoxFit.contain, errorBuilder: (_, _, _) => initials),
      ),
    );
  }
}

/// Shown while the app checks the saved session with the backend
class SplashScreen extends ConsumerWidget {
  const SplashScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final name = ref.watch(brandProvider).name;
    return Scaffold(
      body: Stack(
        children: [
          const Positioned.fill(child: AmbientBackground(secondaryOpacity: 0.2)),
          SizedBox.expand(
            child: SafeArea(
              child: Column(
                children: [
                  const Spacer(flex: 3),
                  SizedBox.square(
                    dimension: 140,
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        // ghoomti aurora ring
                        Container(
                              width: 132,
                              height: 132,
                              decoration: const BoxDecoration(
                                shape: BoxShape.circle,
                                gradient: SweepGradient(
                                  colors: [
                                    Color(0x006C6CFF),
                                    AppColors.primary,
                                    AppColors.violet,
                                    AppColors.pink,
                                    Color(0x00F472B6),
                                  ],
                                ),
                              ),
                            )
                            .animate(onPlay: loop(context))
                            .rotate(duration: 2400.ms)
                            .animate()
                            .fadeIn(delay: 300.ms, duration: 600.ms),
                        Container(
                          width: 124,
                          height: 124,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: AppColors.bg,
                            boxShadow: [BoxShadow(color: AppColors.primary.withValues(alpha: 0.45), blurRadius: 60)],
                          ),
                        ),
                        const BrandMark(size: 88)
                            .animate()
                            .scaleXY(begin: 0.5, end: 1, duration: 700.ms, curve: Curves.easeOutBack)
                            .fadeIn(duration: 400.ms)
                            .then()
                            .shimmer(duration: 1400.ms, color: const Color(0x55FFFFFF)),
                      ],
                    ),
                  ),
                  const SizedBox(height: 22),
                  Text(
                    name,
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: -0.5),
                  ).fadeUp(3),
                  const SizedBox(height: 6),
                  ShaderMask(
                    shaderCallback: (r) =>
                        LinearGradient(colors: [AppColors.lavender, AppColors.pinkSoft, AppColors.goldSoft])
                            .createShader(r),
                    child: const Text(
                      'Learn. Build. Grow.',
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 15,
                        letterSpacing: 0.4,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ).fadeUp(4),
                  const Spacer(flex: 2),
                  const AppLoader(size: 38).animate().fadeIn(delay: 600.ms).scaleXY(begin: 0.6, end: 1, delay: 600.ms),
                  const SizedBox(height: 32),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
