import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../app/theme/tokens.dart';
import '../../core/errors/api_error.dart';
import '../../core/utils/money.dart';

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
      child: Opacity(
        opacity: enabled ? 1 : 0.6,
        child: DecoratedBox(
          decoration: BoxDecoration(
            gradient: SwColors.buttonGradient,
            borderRadius: BorderRadius.circular(SwRadius.control),
          ),
          child: Material(
            color: Colors.transparent,
            child: InkWell(
              borderRadius: BorderRadius.circular(SwRadius.control),
              onTap: enabled ? onPressed : null,
              child: SizedBox(
                height: 52,
                child: Center(
                  child: busy
                      ? const SizedBox(
                          width: 22,
                          height: 22,
                          child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white),
                        )
                      : Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (icon != null) ...[Icon(icon, color: Colors.white, size: 20), const SizedBox(width: 8)],
                            Text(
                              label,
                              style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 16),
                            ),
                          ],
                        ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Midnight gradient card (top of home / fees)
class HeroCard extends StatelessWidget {
  const HeroCard({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(gradient: SwColors.heroGradient, borderRadius: BorderRadius.circular(SwRadius.card)),
      child: DefaultTextStyle.merge(
        style: const TextStyle(color: Colors.white),
        child: child,
      ),
    );
  }
}

/// Money is always shown in gold (design rule)
class MoneyText extends StatelessWidget {
  const MoneyText(this.amount, {super.key, this.size = 16, this.onDark = false, this.weight = FontWeight.w600});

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
    'running': 'Running',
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
    'published' => SwColors.success,
    'partial' || 'pending' || 'late' || 'upcoming' => SwColors.warning,
    'overdue' || 'voided' || 'rejected' || 'absent' => SwColors.danger,
    'open' || 'excused' => SwColors.indigo,
    _ => SwColors.muted,
  };

  @override
  Widget build(BuildContext context) {
    // always a text label with the colour (never colour alone)
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(color: _color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(99)),
      child: Text(
        _labels[status] ?? status,
        style: TextStyle(color: _color, fontSize: 12, fontWeight: FontWeight.w600),
      ),
    );
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.message, this.icon = Icons.inbox_outlined, this.onRetry, this.hint});

  final String message;
  final String? hint;
  final IconData icon;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return Padding(
      padding: const EdgeInsets.all(32),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 48, color: muted),
          const SizedBox(height: 12),
          Text(
            message,
            textAlign: TextAlign.center,
            style: TextStyle(color: muted, fontWeight: FontWeight.w500),
          ),
          if (hint != null) ...[
            const SizedBox(height: 6),
            Text(
              hint!,
              textAlign: TextAlign.center,
              style: TextStyle(color: muted, fontSize: 13),
            ),
          ],
          if (onRetry != null) ...[
            const SizedBox(height: 12),
            OutlinedButton.icon(onPressed: onRetry, icon: const Icon(Icons.refresh), label: const Text('Try again')),
          ],
        ],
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
      loading: () =>
          loading ??
          const Padding(
            padding: EdgeInsets.all(32),
            child: Center(child: CircularProgressIndicator()),
          ),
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
      padding: const EdgeInsets.only(top: 20, bottom: 8),
      child: Row(
        children: [
          Expanded(
            child: Text(title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
          ),
          if (action != null) TextButton(onPressed: onAction, child: Text(action!)),
        ],
      ),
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
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 7),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (icon != null) ...[Icon(icon, size: 20, color: muted), const SizedBox(width: 12)],
          Expanded(
            flex: 4,
            child: Text(label, style: TextStyle(color: muted, fontSize: 14)),
          ),
          Expanded(
            flex: 6,
            child:
                trailing ??
                Text(
                  (value == null || value!.trim().isEmpty) ? 'Not provided' : value!,
                  textAlign: TextAlign.right,
                  style: const TextStyle(fontWeight: FontWeight.w500, fontSize: 14),
                ),
          ),
        ],
      ),
    );
  }
}

class PaddedCard extends StatelessWidget {
  const PaddedCard({super.key, required this.child, this.onTap, this.padding = const EdgeInsets.all(16)});

  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(padding: padding, child: child),
      ),
    );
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
    final c = color ?? Theme.of(context).colorScheme.primary;
    return PaddedCard(
      onTap: onTap,
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(color: c.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10)),
            child: Icon(icon, color: c, size: 20),
          ),
          const SizedBox(height: 10),
          Text(label, style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant)),
          const SizedBox(height: 2),
          DefaultTextStyle.merge(
            style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
            child: value,
          ),
          if (sub != null) ...[
            const SizedBox(height: 2),
            Text(
              sub!,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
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
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return PaddedCard(
      child: Row(
        children: [
          Icon(icon, color: muted),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
                const SizedBox(height: 2),
                Text(description, style: TextStyle(fontSize: 13, color: muted)),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
            decoration: BoxDecoration(color: muted.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(99)),
            child: Text(
              'Coming soon',
              style: TextStyle(fontSize: 11, color: muted, fontWeight: FontWeight.w600),
            ),
          ),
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
        content: Text(message),
        backgroundColor: error ? SwColors.danger : null,
        behavior: SnackBarBehavior.floating,
      ),
    );
}
