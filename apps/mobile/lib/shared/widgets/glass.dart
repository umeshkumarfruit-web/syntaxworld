import 'dart:io' show Platform;
import 'dart:ui' show ImageFilter;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter_animate/flutter_animate.dart';
import 'package:material_ui/material_ui.dart';

import '../../app/theme/app_theme.dart';

/// Endless (decorative) animations: off in widget tests and when the phone has
/// "Remove animations" on. One-shot entry animations always run.
final bool _inTest = !kIsWeb && Platform.environment.containsKey('FLUTTER_TEST');

/// Entry stagger delay (zero in widget tests so no timer outlives a test)
Duration staggerDelay(int ms) => _inTest ? Duration.zero : Duration(milliseconds: ms);

bool loopsAllowed(BuildContext context) => !_inTest && !MediaQuery.disableAnimationsOf(context);

/// `onPlay` for looping effects: repeats only when [loopsAllowed]
void Function(AnimationController) loop(BuildContext context, {bool reverse = false}) {
  final ok = loopsAllowed(context);
  return (c) {
    if (ok) {
      c.repeat(reverse: reverse);
    } else {
      c.stop();
    }
  };
}

/// Press karne par thoda chhota (scale .95), chhodne par wapas
class PressScale extends StatefulWidget {
  const PressScale({super.key, required this.child, this.onTap, this.scale = 0.95, this.label});

  final Widget child;
  final VoidCallback? onTap;
  final double scale;

  /// Screen reader ke liye (icon-only buttons)
  final String? label;

  @override
  State<PressScale> createState() => _PressScaleState();
}

class _PressScaleState extends State<PressScale> {
  bool _down = false;

  void _set(bool v) {
    if (_down != v) setState(() => _down = v);
  }

  @override
  Widget build(BuildContext context) {
    final enabled = widget.onTap != null;
    return Semantics(
      button: enabled,
      label: widget.label,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        onTapDown: enabled ? (_) => _set(true) : null,
        onTapUp: enabled ? (_) => _set(false) : null,
        onTapCancel: enabled ? () => _set(false) : null,
        child: AnimatedScale(
          scale: _down ? widget.scale : 1,
          duration: const Duration(milliseconds: 180),
          curve: Curves.easeOut,
          child: widget.child,
        ),
      ),
    );
  }
}

/// White 5% card with 8% border. [tint] = coloured variant (gold fees card etc.)
class GlassCard extends StatelessWidget {
  const GlassCard({
    super.key,
    required this.child,
    this.onTap,
    this.tint,
    this.padding = const EdgeInsets.all(14),
    this.radius = AppRadius.card,
  });

  final Widget child;
  final VoidCallback? onTap;
  final Color? tint;
  final EdgeInsets padding;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final box = Container(
      width: double.infinity,
      padding: padding,
      decoration: glassDecoration(tint: tint, radius: radius),
      child: child,
    );
    return onTap == null ? box : PressScale(onTap: onTap, child: box);
  }
}

/// Section title + optional "Action →" link
class GlassSectionHeader extends StatelessWidget {
  const GlassSectionHeader(this.title, {super.key, this.action, this.onAction});

  final String title;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        children: [
          Expanded(
            child: Text(title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
          ),
          if (action != null)
            PressScale(
              onTap: onAction,
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 44),
                child: Center(
                  child: Text(
                    '$action →',
                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: AppColors.primarySoft),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Small rounded label (Enrolled, Completed, Live...)
class GlassPill extends StatelessWidget {
  const GlassPill(this.label, {super.key, this._color, this.dot = false});

  final String label;
  final Color? _color;

  /// Default AppColors.greenSoft (light/dark ke hisaab se)
  Color get color => _color ?? AppColors.greenSoft;
  final bool dot;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(20)),
      child: Text(
        dot ? '● $label' : label,
        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: color),
      ),
    );
  }
}

/// Peeche aurora: base gradient + 3 halke rang ke glow, dheere tairte hue
class AmbientBackground extends StatelessWidget {
  const AmbientBackground({
    super.key,
    this.primary = const Color(0xFF5B4CFF),
    this.secondary = const Color(0xFFFF9F43),
    this.secondaryOpacity = 0.16,
    this.tertiary = AppColors.cyan,
    this.tertiaryOpacity = 0.10,
  });

  /// Top-right glow
  final Color primary;

  /// Left-middle glow
  final Color secondary;
  final double secondaryOpacity;

  /// Bottom-right glow
  final Color tertiary;
  final double tertiaryOpacity;

  Widget _blob(Color c, double size, double opacity) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      gradient: RadialGradient(
        colors: [
          c.withValues(alpha: opacity),
          c.withValues(alpha: opacity * 0.35),
          c.withValues(alpha: 0),
        ],
        stops: const [0, 0.45, 1],
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    return IgnorePointer(
      child: DecoratedBox(
        decoration: BoxDecoration(gradient: AppColors.bgGradient),
        child: Stack(
          clipBehavior: Clip.hardEdge,
          children: [
            Positioned(
              top: -200,
              right: -200,
              child: _blob(primary, 520, 0.42)
                  .animate(onPlay: loop(context, reverse: true))
                  .move(begin: Offset.zero, end: const Offset(-26, 30), duration: 6000.ms, curve: Curves.easeInOut)
                  .scaleXY(begin: 1, end: 1.12, duration: 6000.ms, curve: Curves.easeInOut),
            ),
            Positioned(
              top: 260,
              left: -230,
              child: _blob(secondary, 440, secondaryOpacity)
                  .animate(onPlay: loop(context, reverse: true))
                  .move(
                    begin: const Offset(18, -22),
                    end: const Offset(40, 20),
                    duration: 7000.ms,
                    curve: Curves.easeInOut,
                  ),
            ),
            Positioned(
              bottom: -180,
              right: -160,
              child: _blob(tertiary, 420, tertiaryOpacity)
                  .animate(onPlay: loop(context, reverse: true))
                  .move(begin: Offset.zero, end: const Offset(-40, -30), duration: 8000.ms, curve: Curves.easeInOut)
                  .scaleXY(begin: 0.95, end: 1.1, duration: 8000.ms, curve: Curves.easeInOut),
            ),
          ],
        ),
      ),
    );
  }
}

/// Fade-up entry; [index] se stagger (80ms each)
extension FadeUp on Widget {
  Widget fadeUp(int index) =>
      animate(delay: staggerDelay(index * 80))
          .fadeIn(duration: 700.ms, curve: const Cubic(0.2, 0.8, 0.2, 1))
          .slideY(begin: 0.08, end: 0, duration: 700.ms, curve: const Cubic(0.2, 0.8, 0.2, 1));
}

class GlassNavItem {
  const GlassNavItem(this.icon, this.label);

  final IconData icon;
  final String label;
}

/// Blur ke peeche rang thode zyada saturated (iOS jaisa glass)
const List<double> _saturate = [
  1.35, -0.29, -0.06, 0, 0, //
  -0.11, 1.17, -0.06, 0, 0, //
  -0.11, -0.29, 1.40, 0, 0, //
  0, 0, 0, 1, 0, //
];

/// Floating glass bottom bar; active tab par gradient pill
class GlassNavBar extends StatelessWidget {
  const GlassNavBar({super.key, required this.items, required this.currentIndex, required this.onTap});

  final List<GlassNavItem> items;
  final int currentIndex;
  final ValueChanged<int> onTap;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(AppRadius.hero);
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 0, 12, 14),
        child: DecoratedBox(
          decoration: BoxDecoration(
            borderRadius: radius,
            boxShadow: [BoxShadow(color: AppColors.navShadow, blurRadius: 32, offset: const Offset(0, 14))],
          ),
          child: ClipRRect(
            borderRadius: radius,
            child: BackdropFilter(
              // frosted glass: peeche ka content blur + thoda zyada rangeen
              filter: ImageFilter.compose(
                outer: ImageFilter.blur(sigmaX: 22, sigmaY: 22),
                inner: const ColorFilter.matrix(_saturate),
              ),
              child: Container(
                height: 72,
                decoration: BoxDecoration(
                  // glass: upar chamak (light reflection), neeche transparent tint
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [
                      Color.alphaBlend(Colors.white.withValues(alpha: AppColors.isDark ? 0.10 : 0.35), AppColors.navBg),
                      AppColors.navBg,
                    ],
                  ),
                  borderRadius: radius,
                  border: Border.all(color: AppColors.navBorder, width: AppColors.isDark ? 1 : 1.2),
                ),
                foregroundDecoration: BoxDecoration(
                  borderRadius: radius,
                  // upar ki patli safed line - kaanch ke kinare jaisi
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    stops: const [0, 0.04, 0.3],
                    colors: [
                      Colors.white.withValues(alpha: AppColors.isDark ? 0.14 : 0.6),
                      Colors.white.withValues(alpha: AppColors.isDark ? 0.03 : 0.12),
                      Colors.white.withValues(alpha: 0),
                    ],
                  ),
                ),
                child: LayoutBuilder(
                  builder: (_, box) {
                    final w = box.maxWidth / items.length;
                    return Stack(
                      children: [
                        // ek hi pill jo active tab tak slide karti hai
                        AnimatedPositioned(
                          duration: const Duration(milliseconds: 420),
                          curve: Curves.easeOutBack,
                          left: w * currentIndex + (w - 52) / 2,
                          top: 10,
                          width: 52,
                          height: 32,
                          child: Container(
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(16),
                              gradient: AppColors.auroraGradient,
                              boxShadow: [
                                BoxShadow(
                                  color: AppColors.violet.withValues(alpha: 0.55),
                                  blurRadius: 18,
                                  offset: const Offset(0, 6),
                                ),
                              ],
                            ),
                          ),
                        ),
                        Row(
                          children: [
                            for (final (i, item) in items.indexed)
                              Expanded(
                                child: _NavButton(item: item, active: i == currentIndex, onTap: () => onTap(i)),
                              ),
                          ],
                        ),
                      ],
                    );
                  },
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _NavButton extends StatelessWidget {
  const _NavButton({required this.item, required this.active, required this.onTap});

  final GlassNavItem item;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = active ? AppColors.text : AppColors.navInactive;
    return Semantics(
      selected: active,
      child: PressScale(
        onTap: onTap,
        label: item.label,
        child: ExcludeSemantics(
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              SizedBox(
                width: 52,
                height: 32,
                child: AnimatedScale(
                  scale: active ? 1.12 : 1,
                  duration: const Duration(milliseconds: 300),
                  curve: Curves.easeOutBack,
                  child: Icon(item.icon, size: 20, color: color),
                ),
              ),
              const SizedBox(height: 3),
              SizedBox(
                height: 15,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 2),
                  // 'Attendance' jaise lambe label katne ki jagah thode chhote ho jaate hain
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(
                      item.label,
                      maxLines: 1,
                      softWrap: false,
                      style: TextStyle(
                        fontSize: 11,
                        height: 1.3,
                        fontWeight: active ? FontWeight.w700 : FontWeight.w600,
                        color: color,
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// 46x46 glass icon button (header actions)
class GlassIconButton extends StatelessWidget {
  const GlassIconButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onTap,
    this.badge = false,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onTap;

  /// Small gold dot (something new)
  final bool badge;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: PressScale(
        label: tooltip,
        onTap: onTap,
        child: Container(
          width: 46,
          height: 46,
          decoration: glassDecoration(radius: AppRadius.tile),
          child: Stack(
            alignment: Alignment.center,
            children: [
              Icon(icon, size: 21),
              if (badge)
                Positioned(
                  top: 11,
                  right: 12,
                  child: Container(
                    width: 8,
                    height: 8,
                    decoration: const BoxDecoration(color: AppColors.gold, shape: BoxShape.circle),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Tab-level page: glow background, big title, sections fade-up one after another.
/// Bottom padding includes the floating nav bar (Scaffold extendBody).
class GlassPage extends StatelessWidget {
  const GlassPage({
    super.key,
    required this.title,
    required this.children,
    this.subtitle,
    this.actions = const [],
    this.onRefresh,
    this.glow = const Color(0xFF5B4CFF),
    this.glow2 = const Color(0xFFFF9F43),
    this.glow2Opacity = 0.16,
    this.gap = 18,
  });

  final String title;
  final String? subtitle;
  final List<Widget> actions;
  final List<Widget> children;
  final Future<void> Function()? onRefresh;
  final Color glow;
  final Color glow2;
  final double glow2Opacity;
  final double gap;

  @override
  Widget build(BuildContext context) {
    final pad = MediaQuery.paddingOf(context);
    final header = Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (subtitle != null)
                Text(
                  subtitle!,
                  style: TextStyle(fontSize: 12, color: AppColors.muted, fontWeight: FontWeight.w500),
                ),
              Text(
                title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, letterSpacing: -0.5),
              ),
            ],
          ),
        ),
        for (final (i, a) in actions.indexed) ...[if (i > 0) const SizedBox(width: 10), a],
      ],
    );
    Widget list = SingleChildScrollView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: EdgeInsets.fromLTRB(20, pad.top + 18, 20, pad.bottom + 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          header.fadeUp(0),
          for (final (i, c) in children.indexed) ...[SizedBox(height: gap), c.fadeUp(i + 1)],
        ],
      ),
    );
    if (onRefresh != null) {
      list = RefreshIndicator(
        color: AppColors.primary,
        backgroundColor: AppColors.sheet,
        edgeOffset: pad.top,
        onRefresh: onRefresh!,
        child: list,
      );
    }
    return Scaffold(
      body: Stack(
        children: [
          Positioned.fill(
            child: AmbientBackground(primary: glow, secondary: glow2, secondaryOpacity: glow2Opacity),
          ),
          list,
        ],
      ),
    );
  }
}

/// Bottom-nav tab badalne par halka fade + rise (tab ka state nahi jaata - child ka key nahi badalta)
class TabSwitchFade extends StatefulWidget {
  const TabSwitchFade({super.key, required this.index, required this.child});

  final int index;
  final Widget child;

  @override
  State<TabSwitchFade> createState() => _TabSwitchFadeState();
}

class _TabSwitchFadeState extends State<TabSwitchFade> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 320), value: 1);
  late final _curve = CurvedAnimation(parent: _c, curve: Curves.easeOutCubic);

  @override
  void didUpdateWidget(TabSwitchFade old) {
    super.didUpdateWidget(old);
    if (old.index != widget.index) _c.forward(from: 0);
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FadeTransition(
      opacity: Tween(begin: 0.35, end: 1.0).animate(_curve),
      child: SlideTransition(
        position: Tween(begin: const Offset(0, 0.015), end: Offset.zero).animate(_curve),
        child: widget.child,
      ),
    );
  }
}

/// New screens fade in while sliding up a little (old screen fades out)
class FadeSlidePageTransitionsBuilder extends PageTransitionsBuilder {
  const FadeSlidePageTransitionsBuilder();

  @override
  Widget buildTransitions<T>(
    PageRoute<T> route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    final a = CurvedAnimation(parent: animation, curve: Curves.easeOutCubic, reverseCurve: Curves.easeInCubic);
    final out = CurvedAnimation(parent: secondaryAnimation, curve: Curves.easeOutCubic);
    return FadeTransition(
      opacity: Tween(begin: 1.0, end: 0.6).animate(out),
      child: ScaleTransition(
        scale: Tween(begin: 1.0, end: 0.97).animate(out),
        child: FadeTransition(
          opacity: a,
          child: SlideTransition(
            position: Tween(begin: const Offset(0, 0.04), end: Offset.zero).animate(a),
            child: child,
          ),
        ),
      ),
    );
  }
}
