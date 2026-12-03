import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../app/theme/app_theme.dart';
import '../../app/theme/tokens.dart';
import 'glass.dart' show loopsAllowed;

/// Branded loader: gradient arc ghoomta hai, andar gold arc ulta ghoomta hai,
/// beech mein dot "saans" leta hai. "Remove animations" on ho toh static.
class AppLoader extends StatefulWidget {
  const AppLoader({super.key, this.size = 44, this.color});

  /// Button ke andar wala chhota loader (sirf ek arc, ek rang)
  const AppLoader.small({super.key, this.size = 22, this.color = Colors.white});

  final double size;

  /// Diya ho toh single-colour simple arc (buttons ke liye)
  final Color? color;

  @override
  State<AppLoader> createState() => _AppLoaderState();
}

class _AppLoaderState extends State<AppLoader> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1400));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (loopsAllowed(context)) {
      if (!_c.isAnimating) _c.repeat();
    } else {
      _c
        ..stop()
        ..value = 0.3;
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Loading',
      child: RepaintBoundary(
        child: SizedBox.square(
          dimension: widget.size,
          child: AnimatedBuilder(
            animation: _c,
            builder: (_, _) => CustomPaint(
              painter: _OrbitPainter(t: _c.value, mono: widget.color, a: SwColors.indigoHi, b: SwColors.indigoLo),
            ),
          ),
        ),
      ),
    );
  }
}

class _OrbitPainter extends CustomPainter {
  _OrbitPainter({required this.t, required this.mono, required this.a, required this.b});

  final double t;
  final Color? mono;
  final Color a;
  final Color b;

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final r = size.width / 2;
    final ease = Curves.easeInOutCubic.transform((t * 2) % 1);
    // arc lambai badhti-ghatati hai (Material jaisa, par smooth)
    final sweep = (t * 2 % 2 < 1 ? 0.25 + ease * 0.55 : 0.8 - ease * 0.55) * 2 * math.pi;
    final start = t * 2 * math.pi * 1.5;

    if (mono != null) {
      final stroke = math.max(2.0, size.width * 0.11);
      final rect = Rect.fromCircle(center: c, radius: r - stroke / 2);
      canvas.drawCircle(
        c,
        r - stroke / 2,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = stroke
          ..color = mono!.withValues(alpha: 0.18),
      );
      canvas.drawArc(
        rect,
        start,
        sweep,
        false,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = stroke
          ..strokeCap = StrokeCap.round
          ..color = mono!,
      );
      return;
    }

    final stroke = size.width * 0.09;
    final outer = Rect.fromCircle(center: c, radius: r - stroke / 2);

    // glow track
    canvas.drawCircle(
      c,
      r - stroke / 2,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke
        ..color = const Color(0x14FFFFFF),
    );

    // outer gradient arc (indigo -> violet -> pink)
    final grad = SweepGradient(
      startAngle: 0,
      endAngle: sweep,
      colors: [a.withValues(alpha: 0.05), a, b, AppColors.pink],
      stops: const [0, 0.35, 0.75, 1],
      transform: GradientRotation(start),
    );
    canvas.drawArc(
      outer,
      start,
      sweep,
      false,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke
        ..strokeCap = StrokeCap.round
        ..shader = grad.createShader(outer),
    );

    // arc ki nok par chamakta dot
    final tip = start + sweep;
    final tipPos = c + Offset(math.cos(tip), math.sin(tip)) * (r - stroke / 2);
    canvas.drawCircle(
      tipPos,
      stroke * 0.9,
      Paint()
        ..color = AppColors.pinkSoft.withValues(alpha: 0.5)
        ..maskFilter = MaskFilter.blur(BlurStyle.normal, stroke),
    );

    // inner gold arc, ulti disha
    final ir = r * 0.58;
    final inner = Rect.fromCircle(center: c, radius: ir);
    canvas.drawArc(
      inner,
      -t * 2 * math.pi * 2,
      math.pi * 0.7,
      false,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke * 0.75
        ..strokeCap = StrokeCap.round
        ..color = AppColors.gold,
    );

    // breathing core
    final pulse = 0.5 + 0.5 * math.sin(t * 2 * math.pi * 2);
    canvas.drawCircle(
      c,
      r * (0.1 + 0.06 * pulse),
      Paint()..color = AppColors.lavender.withValues(alpha: 0.6 + 0.4 * pulse),
    );
  }

  @override
  bool shouldRepaint(_OrbitPainter old) => old.t != t || old.mono != mono || old.a != a || old.b != b;
}

/// Poori screen/section ka loader: beech mein orbit + halka label
class PageLoader extends StatelessWidget {
  const PageLoader({super.key, this.label, this.size = 56});

  final String? label;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              boxShadow: [BoxShadow(color: AppColors.primary.withValues(alpha: 0.25), blurRadius: 40)],
            ),
            child: AppLoader(size: size),
          ),
          if (label != null) ...[
            const SizedBox(height: 10),
            Text(
              label!,
              style: const TextStyle(color: AppColors.muted, fontSize: 13, fontWeight: FontWeight.w500),
            ),
          ],
        ],
      ),
    );
  }
}

/// Rounded gradient progress bar. [value] null = indeterminate (chamakti patti aage-peeche).
class GradientProgressBar extends StatefulWidget {
  const GradientProgressBar({super.key, this.value, this.height = 6, this.gradient});

  final double? value;
  final double height;
  final Gradient? gradient;

  @override
  State<GradientProgressBar> createState() => _GradientProgressBarState();
}

class _GradientProgressBarState extends State<GradientProgressBar> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1300));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(GradientProgressBar old) {
    super.didUpdateWidget(old);
    _sync();
  }

  void _sync() {
    if (widget.value == null && loopsAllowed(context)) {
      if (!_c.isAnimating) _c.repeat();
    } else {
      _c.stop();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final g = widget.gradient ?? LinearGradient(colors: [SwColors.indigoHi, SwColors.indigoLo, AppColors.pink]);
    final radius = BorderRadius.circular(widget.height);
    final bar = DecoratedBox(
      decoration: BoxDecoration(gradient: g, borderRadius: radius),
    );
    return Semantics(
      label: widget.value == null ? 'Loading' : '${((widget.value ?? 0) * 100).round()} percent',
      child: ClipRRect(
        borderRadius: radius,
        child: Container(
          height: widget.height,
          color: const Color(0x1FFFFFFF),
          child: LayoutBuilder(
            builder: (_, box) {
              final w = box.maxWidth;
              if (widget.value != null) {
                return TweenAnimationBuilder<double>(
                  tween: Tween(end: widget.value!.clamp(0.0, 1.0)),
                  duration: const Duration(milliseconds: 700),
                  curve: Curves.easeOutCubic,
                  builder: (_, v, _) => Align(
                    alignment: Alignment.centerLeft,
                    child: SizedBox(width: w * v, child: bar),
                  ),
                );
              }
              return AnimatedBuilder(
                animation: _c,
                builder: (_, _) {
                  final t = Curves.easeInOut.transform(_c.value);
                  final seg = w * 0.4;
                  return Stack(
                    children: [Positioned(left: -seg + (w + seg) * t, top: 0, bottom: 0, width: seg, child: bar)],
                  );
                },
              );
            },
          ),
        ),
      ),
    );
  }
}

/// Skeleton jo asli content jaisa dikhe (avatar + 2 lines), upar se light sweep
class SkeletonBox extends StatelessWidget {
  const SkeletonBox({super.key, this.width, this.height = 12, this.radius = 8, this.circle = false});

  final double? width;
  final double height;
  final double radius;
  final bool circle;

  @override
  Widget build(BuildContext context) => Container(
    width: circle ? height : width,
    height: height,
    decoration: BoxDecoration(
      color: const Color(0x14FFFFFF),
      shape: circle ? BoxShape.circle : BoxShape.rectangle,
      borderRadius: circle ? null : BorderRadius.circular(radius),
    ),
  );
}

/// Diagonal light sweep jo [child] ke upar chalta hai (skeletons ke liye)
class ShimmerSweep extends StatefulWidget {
  const ShimmerSweep({super.key, required this.child});

  final Widget child;

  @override
  State<ShimmerSweep> createState() => _ShimmerSweepState();
}

class _ShimmerSweepState extends State<ShimmerSweep> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1500));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (loopsAllowed(context)) {
      if (!_c.isAnimating) _c.repeat();
    } else {
      _c.stop();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _c,
      child: widget.child,
      builder: (_, child) {
        final x = -1.5 + 3 * _c.value;
        return ShaderMask(
          blendMode: BlendMode.srcATop,
          shaderCallback: (r) => LinearGradient(
            begin: Alignment(x - 0.6, -0.3),
            end: Alignment(x + 0.6, 0.3),
            colors: const [Color(0x00FFFFFF), Color(0x26C7C9FF), Color(0x00FFFFFF)],
          ).createShader(r),
          child: child,
        );
      },
    );
  }
}
