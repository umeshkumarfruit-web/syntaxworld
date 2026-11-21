import 'package:material_ui/material_ui.dart';

import '../../app/theme/tokens.dart';
import '../../core/utils/money.dart';

class AppButton extends StatelessWidget {
  const AppButton({super.key, required this.label, required this.onPressed, this.busy = false});

  final String label;
  final VoidCallback? onPressed;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final enabled = onPressed != null && !busy;
    return Opacity(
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
                    : Text(
                        label,
                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 16),
                      ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Midnight gradient card (home par sabse upar)
class HeroCard extends StatelessWidget {
  const HeroCard({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        gradient: SwColors.heroGradient,
        borderRadius: BorderRadius.circular(SwRadius.card),
      ),
      child: DefaultTextStyle.merge(style: const TextStyle(color: Colors.white), child: child),
    );
  }
}

/// Paisa hamesha gold mein (design rule)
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
  };

  Color get _color => switch (status) {
        'paid' || 'settled' || 'success' => SwColors.success,
        'partial' || 'pending' => SwColors.warning,
        'overdue' || 'voided' => SwColors.danger,
        'open' => SwColors.indigo,
        _ => SwColors.muted,
      };

  @override
  Widget build(BuildContext context) {
    // rang ke saath hamesha text label (sirf rang se matlab nahi)
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(
        color: _color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(99),
      ),
      child: Text(
        _labels[status] ?? status,
        style: TextStyle(color: _color, fontSize: 12, fontWeight: FontWeight.w600),
      ),
    );
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.message, this.icon = Icons.inbox_outlined, this.onRetry});

  final String message;
  final IconData icon;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(32),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 48, color: SwColors.muted),
          const SizedBox(height: 12),
          Text(message, textAlign: TextAlign.center, style: const TextStyle(color: SwColors.muted)),
          if (onRetry != null) ...[
            const SizedBox(height: 12),
            OutlinedButton(onPressed: onRetry, child: const Text('Dobara koshish')),
          ],
        ],
      ),
    );
  }
}
