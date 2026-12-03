import 'package:flutter_animate/flutter_animate.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../app/theme/app_theme.dart';
import '../../app/theme/tokens.dart';
import '../../core/errors/api_error.dart';
import '../../core/utils/money.dart';
import 'glass.dart';
import 'loaders.dart';

export 'loaders.dart';

/// Primary action: indigo -> violet gradient, soft glow, press-scale
class AppButton extends StatelessWidget {
  const AppButton({super.key, required this.label, required this.onPressed, this.busy = false, this.icon});

  final String label;
  final VoidCallback? onPressed;
  final bool busy;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final enabled = onPressed != null && !busy;
    return Semantics(
      button: true,
      enabled: enabled,
      label: label,
      excludeSemantics: true,
      child: AnimatedOpacity(
        duration: const Duration(milliseconds: 200),
        opacity: enabled || busy ? 1 : 0.5,
        child: PressScale(
          onTap: enabled ? onPressed : null,
          scale: 0.96,
          child: Container(
            height: 54,
            decoration: BoxDecoration(
              gradient: SwColors.buttonGradient,
              borderRadius: BorderRadius.circular(AppRadius.tile),
              boxShadow: [
                BoxShadow(
                  color: SwColors.indigo.withValues(alpha: enabled ? 0.45 : 0.15),
                  blurRadius: 22,
                  offset: const Offset(0, 10),
                ),
              ],
            ),
            child: Center(
              child: AnimatedSwitcher(
                duration: const Duration(milliseconds: 220),
                child: busy
                    ? const AppLoader.small(key: ValueKey('busy'))
                    : Row(
                        key: const ValueKey('label'),
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (icon != null) ...[Icon(icon, color: Colors.white, size: 20), const SizedBox(width: 8)],
                          Flexible(
                            child: Text(
                              label,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 15.5),
                            ),
                          ),
                        ],
                      ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Gold call-to-action (Pay now etc.) with a slow breathing glow
class GoldButton extends StatelessWidget {
  const GoldButton({super.key, required this.label, required this.onPressed, this.icon});

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: label,
      excludeSemantics: true,
      child: PressScale(
        onTap: onPressed,
        scale: 0.96,
        child:
            Container(
                  height: 54,
                  decoration: BoxDecoration(
                    gradient: const LinearGradient(colors: [AppColors.gold, Color(0xFFFF8A3D)]),
                    borderRadius: BorderRadius.circular(AppRadius.tile),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      if (icon != null) ...[
                        Icon(icon, color: const Color(0xFF1A1205), size: 20),
                        const SizedBox(width: 8),
                      ],
                      Text(
                        label,
                        style: const TextStyle(color: Color(0xFF1A1205), fontWeight: FontWeight.w800, fontSize: 15.5),
                      ),
                    ],
                  ),
                )
                .animate(onPlay: loop(context, reverse: true))
                .boxShadow(
                  duration: 1300.ms,
                  curve: Curves.easeInOut,
                  begin: const BoxShadow(color: Color(0x59FFB547), blurRadius: 22, offset: Offset(0, 10)),
                  end: const BoxShadow(color: Color(0xB3FFB547), blurRadius: 38, offset: Offset(0, 10)),
                  borderRadius: BorderRadius.circular(AppRadius.tile),
                ),
      ),
    );
  }
}

/// Gradient hero card (Student ID style) with decorative ring and a slow shimmer sweep
class HeroCard extends StatelessWidget {
  const HeroCard({super.key, required this.child, this.shimmer = true});

  final Widget child;
  final bool shimmer;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(AppRadius.hero);
    Widget card = Container(
      width: double.infinity,
      decoration: BoxDecoration(
        borderRadius: radius,
        boxShadow: [
          BoxShadow(color: SwColors.heroTop.withValues(alpha: 0.4), blurRadius: 40, offset: const Offset(0, 18)),
        ],
      ),
      child: ClipRRect(
        borderRadius: radius,
        child: Container(
          decoration: BoxDecoration(
            gradient: SwColors.heroGradient,
            borderRadius: radius,
            border: Border.all(color: const Color(0x1FFFFFFF)),
          ),
          child: Stack(
            children: [
              Positioned(
                right: -60,
                bottom: -80,
                child: Container(
                  width: 180,
                  height: 180,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    border: Border.all(color: const Color(0x0FFFFFFF), width: 28),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(20),
                child: DefaultTextStyle.merge(
                  style: const TextStyle(color: Colors.white),
                  child: child,
                ),
              ),
            ],
          ),
        ),
      ),
    );
    if (shimmer) {
      card = card
          .animate(onPlay: loop(context))
          .shimmer(delay: 2200.ms, duration: 1600.ms, angle: 0.35, color: const Color(0x30FFFFFF));
    }
    return card;
  }
}

/// Money is always shown in gold (design rule)
class MoneyText extends StatelessWidget {
  const MoneyText(this.amount, {super.key, this.size = 16, this.onDark = false, this.weight = FontWeight.w700});

  final String amount;
  final double size;
  final bool onDark;
  final FontWeight weight;

  @override
  Widget build(BuildContext context) {
    return Text(
      inr(amount),
      style: TextStyle(
        fontSize: size,
        fontWeight: weight,
        color: onDark ? SwColors.goldDark : SwColors.goldText,
        fontFeatures: const [FontFeature.tabularFigures()],
      ),
    );
  }
}

class StatusChip extends StatelessWidget {
  const StatusChip(this.status, {super.key});

  final String status;

  static const _labels = {
    'paid': 'Paid',
    'partial': 'Partial',
    'pending': 'Pending',
    'overdue': 'Overdue',
    'waived': 'Waived',
    'open': 'Open',
    'settled': 'Settled',
    'refunded': 'Refunded',
    'cancelled': 'Cancelled',
    'success': 'Success',
    'voided': 'Voided',
    'approved': 'Approved',
    'rejected': 'Rejected',
    'running': 'Live',
    'upcoming': 'Upcoming',
    'completed': 'Completed',
    'active': 'Active',
    'present': 'Present',
    'absent': 'Absent',
    'late': 'Late',
    'excused': 'Excused',
    'published': 'Open for admission',
  };

  Color get _color => switch (status) {
    'paid' ||
    'settled' ||
    'success' ||
    'approved' ||
    'present' ||
    'active' ||
    'running' ||
    'completed' ||
    'published' => AppColors.greenSoft,
    'partial' || 'pending' || 'late' || 'upcoming' => AppColors.gold,
    'overdue' || 'voided' || 'rejected' || 'absent' || 'cancelled' => const Color(0xFFFCA5A5),
    'open' || 'excused' => const Color(0xFF93C5FD),
    _ => AppColors.muted,
  };

  @override
  Widget build(BuildContext context) {
    // always a text label with the colour (never colour alone)
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: _color.withValues(alpha: 0.15), borderRadius: BorderRadius.circular(99)),
      child: Text(
        _labels[status] ?? status,
        style: TextStyle(color: _color, fontSize: 11.5, fontWeight: FontWeight.w700),
      ),
    );
  }
}

/// Dashed glass panel with a gently floating icon
class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.message, this.icon = Icons.inbox_outlined, this.onRetry, this.hint});

  final String message;
  final String? hint;
  final IconData icon;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 26),
        decoration: BoxDecoration(
          color: const Color(0x0AFFFFFF),
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: const Color(0x24FFFFFF)),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
                  width: 58,
                  height: 58,
                  decoration: BoxDecoration(
                    color: AppColors.primary.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Icon(icon, size: 26, color: AppColors.primarySoft),
                )
                .animate(onPlay: loop(context, reverse: true))
                .moveY(begin: 0, end: -8, duration: 1500.ms, curve: Curves.easeInOut),
            const SizedBox(height: 12),
            Text(
              message,
              textAlign: TextAlign.center,
              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
            ),
            if (hint != null) ...[
              const SizedBox(height: 6),
              Text(
                hint!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: AppColors.muted, fontSize: 12.5, height: 1.5),
              ),
            ],
            if (onRetry != null) ...[
              const SizedBox(height: 14),
              OutlinedButton.icon(onPressed: onRetry, icon: const Icon(Icons.refresh), label: const Text('Try again')),
            ],
          ],
        ),
      ),
    ).animate().fadeIn(duration: 400.ms).scaleXY(begin: 0.96, end: 1, duration: 400.ms, curve: Curves.easeOut);
  }
}

/// Content jaise dikhne wale skeleton rows (icon + 2 lines), light sweep ke saath
class SkeletonList extends StatelessWidget {
  const SkeletonList({super.key, this.count = 3, this.height = 76});

  final int count;
  final double height;

  @override
  Widget build(BuildContext context) {
    final tall = height >= 110;
    final icon = tall ? 44.0 : (height - 32).clamp(24.0, 46.0);
    return Semantics(
      label: 'Loading',
      child: ShimmerSweep(
        child: Column(
          children: [
            for (var i = 0; i < count; i++) ...[
              if (i > 0) const SizedBox(height: 10),
              Container(
                height: height,
                padding: const EdgeInsets.symmetric(horizontal: 14),
                decoration: glassDecoration(),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Row(
                      children: [
                        SkeletonBox(height: icon, width: icon, radius: 14),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              FractionallySizedBox(
                                widthFactor: i.isEven ? 0.7 : 0.55,
                                child: const SkeletonBox(height: 12),
                              ),
                              const SizedBox(height: 8),
                              FractionallySizedBox(
                                widthFactor: i.isEven ? 0.4 : 0.5,
                                child: const SkeletonBox(height: 10),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    if (tall) ...[
                      const SizedBox(height: 14),
                      SkeletonBox(height: (height - 92).clamp(18.0, 70.0), width: double.infinity, radius: 12),
                    ],
                  ],
                ),
              ).animate(delay: staggerDelay(i * 70)).fadeIn(duration: 350.ms),
            ],
          ],
        ),
      ),
    );
  }
}

/// Loading / error (with retry) / data for an [AsyncValue]. Keeps old data while refreshing.
class AsyncView<T> extends StatelessWidget {
  const AsyncView({super.key, required this.value, required this.data, this.onRetry, this.loading});

  final AsyncValue<T> value;
  final Widget Function(T data) data;
  final VoidCallback? onRetry;
  final Widget? loading;

  @override
  Widget build(BuildContext context) {
    return value.when(
      skipLoadingOnRefresh: true,
      skipLoadingOnReload: true,
      loading: () => loading ?? const SkeletonList(),
      error: (e, _) {
        final err = ApiError.from(e);
        return EmptyState(
          message: err.friendly,
          icon: err.isNetwork ? Icons.wifi_off : Icons.error_outline,
          onRetry: onRetry,
        );
      },
      data: data,
    );
  }
}

class SectionHeader extends StatelessWidget {
  const SectionHeader(this.title, {super.key, this.action, this.onAction});

  final String title;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 20),
      child: GlassSectionHeader(title, action: action, onAction: onAction),
    );
  }
}

/// Label / value row inside cards
class InfoRow extends StatelessWidget {
  const InfoRow(this.label, this.value, {super.key, this.icon, this.trailing});

  final String label;
  final String? value;
  final IconData? icon;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final empty = value == null || value!.trim().isEmpty;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 7),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          if (icon != null) ...[
            Container(
              width: 34,
              height: 34,
              decoration: BoxDecoration(
                color: AppColors.primary.withValues(alpha: 0.14),
                borderRadius: BorderRadius.circular(11),
              ),
              child: Icon(icon, size: 17, color: AppColors.primarySoft),
            ),
            const SizedBox(width: 12),
          ],
          Expanded(
            flex: 4,
            child: Text(label, style: const TextStyle(color: AppColors.muted, fontSize: 13)),
          ),
          Expanded(
            flex: 6,
            child:
                trailing ??
                Text(
                  empty ? 'Not provided' : value!,
                  textAlign: TextAlign.right,
                  style: TextStyle(
                    fontWeight: FontWeight.w600,
                    fontSize: 13.5,
                    color: empty ? AppColors.navInactive : AppColors.text,
                  ),
                ),
          ),
        ],
      ),
    );
  }
}

/// Glass card (white 5% + 8% border); tappable ones scale on press
class PaddedCard extends StatelessWidget {
  const PaddedCard({super.key, required this.child, this.onTap, this.padding = const EdgeInsets.all(16)});

  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    final box = ClipRRect(
      borderRadius: BorderRadius.circular(AppRadius.card),
      child: Material(
        // Material (not a plain box) so ListTiles / InkWells inside still show their splash
        color: AppColors.card,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.card),
          side: const BorderSide(color: AppColors.cardBorder),
        ),
        child: SizedBox(
          width: double.infinity,
          child: Padding(padding: padding, child: child),
        ),
      ),
    );
    return onTap == null ? box : PressScale(onTap: onTap, scale: 0.97, child: box);
  }
}

/// Small metric tile (dashboard)
class StatTile extends StatelessWidget {
  const StatTile({
    super.key,
    required this.icon,
    required this.label,
    required this.value,
    this.sub,
    this.onTap,
    this.color,
  });

  final IconData icon;
  final String label;
  final Widget value;
  final String? sub;
  final VoidCallback? onTap;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final c = color ?? AppColors.primarySoft;
    return PaddedCard(
      onTap: onTap,
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(color: c.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(13)),
            child: Icon(icon, color: c, size: 20),
          ),
          const SizedBox(height: 10),
          Text(label, style: const TextStyle(fontSize: 12, color: AppColors.muted)),
          const SizedBox(height: 2),
          DefaultTextStyle.merge(
            style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800),
            child: value,
          ),
          if (sub != null) ...[
            const SizedBox(height: 2),
            Text(
              sub!,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 11.5, color: AppColors.muted),
            ),
          ],
        ],
      ),
    );
  }
}

/// Clearly labelled placeholder for features whose backend is not built yet (no fake data)
class ComingSoon extends StatelessWidget {
  const ComingSoon({super.key, required this.title, required this.description, required this.icon});

  final String title;
  final String description;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return PaddedCard(
      child: Row(
        children: [
          Icon(icon, color: AppColors.muted),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 2),
                Text(description, style: const TextStyle(fontSize: 12.5, color: AppColors.muted)),
              ],
            ),
          ),
          const SizedBox(width: 8),
          const GlassPill('Coming soon', color: AppColors.muted),
        ],
      ),
    );
  }
}

void showSnack(BuildContext context, String message, {bool error = false}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Row(
          children: [
            Icon(
              error ? Icons.error_outline : Icons.check_circle_outline,
              color: error ? AppColors.danger : AppColors.green,
              size: 20,
            ),
            const SizedBox(width: 10),
            Expanded(child: Text(message)),
          ],
        ),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.tile),
          side: BorderSide(color: (error ? AppColors.danger : AppColors.green).withValues(alpha: 0.35)),
        ),
        behavior: SnackBarBehavior.floating,
      ),
    );
}
