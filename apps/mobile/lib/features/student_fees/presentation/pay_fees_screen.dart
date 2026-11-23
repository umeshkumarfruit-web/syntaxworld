import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/money.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/checkout_launcher.dart';
import '../data/fees_repository.dart';
import '../domain/fee_models.dart';

/// Online payments below this need the full pending amount (same rule as the server)
const minOnlinePaise = 10000;

enum _Choice { next, full, custom }

/// Returns an error message, or null when [paise] can be paid online against [balancePaise].
String? validateOnlineAmount(int? paise, int balancePaise) {
  if (paise == null || paise <= 0) return 'Enter a valid amount';
  if (paise > balancePaise) return 'Amount is more than your pending fees (${formatInr(balancePaise)})';
  if (paise < minOnlinePaise && paise != balancePaise) {
    return 'Minimum online payment is ${formatInr(minOnlinePaise, showPaise: false)}';
  }
  return null;
}

int? _parsePaise(String v) {
  final t = v.trim().replaceAll(',', '');
  if (!RegExp(r'^\d{1,8}(\.\d{1,2})?$').hasMatch(t)) return null;
  return toPaise(t);
}

class PayFeesScreen extends ConsumerWidget {
  const PayFeesScreen({super.key, required this.accountId});

  final String accountId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final fees = ref.watch(myFeesProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Pay fees')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          AsyncView(
            value: fees,
            onRetry: () => ref.invalidate(myFeesProvider),
            data: (f) {
              final a = f.accounts.where((x) => x.id == accountId).firstOrNull;
              if (a == null || toPaise(a.balanceAmount) <= 0) {
                return const EmptyState(
                  message: 'Nothing to pay',
                  hint: 'There are no pending fees on this account.',
                  icon: Icons.check_circle_outline,
                );
              }
              if (!a.onlinePaymentAvailable) {
                return const EmptyState(
                  message: 'Online payment is not available',
                  hint: 'Online payment is not available for your branch. Please pay at the branch office.',
                  icon: Icons.storefront_outlined,
                );
              }
              return _PayForm(a);
            },
          ),
        ],
      ),
    );
  }
}

class _PayForm extends ConsumerStatefulWidget {
  const _PayForm(this.a);

  final FeeAccount a;

  @override
  ConsumerState<_PayForm> createState() => _PayFormState();
}

class _PayFormState extends ConsumerState<_PayForm> {
  final _custom = TextEditingController();
  late _Choice _choice;
  bool _busy = false;
  String? _error;
  OnlineOrder? _result;

  int get _balance => toPaise(widget.a.balanceAmount);
  int? get _nextPaise {
    final n = widget.a.nextDue;
    if (n == null) return null;
    final p = toPaise(n.remaining);
    return (p > 0 && p < _balance) ? p : null;
  }

  @override
  void initState() {
    super.initState();
    _choice = _nextPaise != null ? _Choice.next : _Choice.full;
  }

  @override
  void dispose() {
    _custom.dispose();
    super.dispose();
  }

  int? get _amount => switch (_choice) {
    _Choice.next => _nextPaise,
    _Choice.full => _balance,
    _Choice.custom => _parsePaise(_custom.text),
  };

  void _refreshLists() {
    ref
      ..invalidate(myFeesProvider)
      ..invalidate(onlineOrdersProvider);
  }

  Future<void> _pay() async {
    final paise = _amount;
    final err = validateOnlineAmount(paise, _balance);
    if (err != null) {
      setState(() => _error = err);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final repo = ref.read(feesRepositoryProvider);
    try {
      final info = await repo.createOrder(widget.a.id, amount: paiseToAmount(paise!));
      final r = await ref.read(checkoutLauncherProvider).open(info.toCheckoutOptions());
      if (!mounted) return;
      switch (r) {
        case CheckoutSuccess():
          final o = await repo.verify(orderId: r.orderId, paymentId: r.paymentId, signature: r.signature);
          if (mounted) setState(() => _result = o);
        case CheckoutExternalWallet():
          setState(() => _result = info.order);
        case CheckoutFailed(cancelled: true):
          showSnack(context, 'Payment cancelled. No money was taken.');
        case CheckoutFailed():
          setState(
            () => _error =
                'Payment was not completed${r.message != null ? ': ${r.message}' : ''}. '
                'If money was deducted, it will show here automatically within a few minutes.',
          );
      }
    } catch (e) {
      if (mounted) setState(() => _error = ApiError.from(e).friendly);
    } finally {
      _refreshLists();
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _check() async {
    final o = _result;
    if (o == null) return;
    setState(() => _busy = true);
    try {
      final n = await ref.read(feesRepositoryProvider).checkStatus(o.id);
      if (mounted) setState(() => _result = n);
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      _refreshLists();
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = _result;
    if (r != null) return _ResultView(order: r, busy: _busy, onCheck: _check);

    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    final next = _nextPaise;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        HeroCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(widget.a.batchName, style: const TextStyle(color: Colors.white70)),
              const SizedBox(height: 6),
              const Text('Pending fees', style: TextStyle(color: Colors.white60, fontSize: 12)),
              MoneyText(widget.a.balanceAmount, size: 28, onDark: true, weight: FontWeight.w700),
            ],
          ),
        ),
        const SectionHeader('How much do you want to pay?'),
        if (next != null)
          _Option(
            selected: _choice == _Choice.next,
            title: 'Next installment',
            subtitle: formatInr(next),
            onTap: () => setState(() => _choice = _Choice.next),
          ),
        _Option(
          selected: _choice == _Choice.full,
          title: 'Full pending amount',
          subtitle: formatInr(_balance),
          onTap: () => setState(() => _choice = _Choice.full),
        ),
        _Option(
          selected: _choice == _Choice.custom,
          title: 'Other amount',
          subtitle: 'Minimum ${formatInr(minOnlinePaise, showPaise: false)}',
          onTap: () => setState(() => _choice = _Choice.custom),
        ),
        if (_choice == _Choice.custom)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: TextField(
              controller: _custom,
              autofocus: true,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.]'))],
              decoration: const InputDecoration(labelText: 'Amount (₹)', prefixText: '₹ '),
              onChanged: (_) => setState(() => _error = null),
            ),
          ),
        if (_error != null) ...[
          const SizedBox(height: 12),
          Text(_error!, style: const TextStyle(color: SwColors.danger)),
        ],
        const SizedBox(height: 20),
        AppButton(
          label: _amount != null && _amount! > 0 ? 'Pay ${formatInr(_amount!)}' : 'Pay',
          icon: Icons.lock_outline,
          busy: _busy,
          onPressed: _pay,
        ),
        const SizedBox(height: 12),
        Text(
          'You pay securely on the Razorpay page (UPI, card or net banking). '
          'The money goes to your branch account. Your card or UPI details are never shared with the institute.',
          style: TextStyle(fontSize: 12, color: muted),
        ),
      ],
    );
  }
}

class _Option extends StatelessWidget {
  const _Option({required this.selected, required this.title, required this.subtitle, required this.onTap});

  final bool selected;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Semantics(
        selected: selected,
        button: true,
        child: PaddedCard(
          onTap: onTap,
          child: Row(
            children: [
              Icon(
                selected ? Icons.radio_button_checked : Icons.radio_button_unchecked,
                color: selected ? SwColors.indigo : SwColors.muted,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
              ),
              Text(subtitle),
            ],
          ),
        ),
      ),
    );
  }
}

class _ResultView extends StatelessWidget {
  const _ResultView({required this.order, required this.busy, required this.onCheck});

  final OnlineOrder order;
  final bool busy;
  final VoidCallback onCheck;

  @override
  Widget build(BuildContext context) {
    final (icon, color, title, body) = switch (order.status) {
      'paid' => (
        Icons.check_circle,
        SwColors.success,
        'Payment successful',
        'We received ${inr(order.amount)}.${order.receiptNo != null ? ' Receipt ${order.receiptNo}.' : ''}',
      ),
      'needs_review' => (
        Icons.info,
        SwColors.warning,
        'Payment received, under review',
        'Your payment of ${inr(order.amount)} reached us, but your fees changed in the meantime. '
            'The branch office will adjust or refund it.',
      ),
      'failed' => (
        Icons.error,
        SwColors.danger,
        'Payment failed',
        order.failureReason ?? 'The payment did not go through. No money was taken.',
      ),
      _ => (
        Icons.hourglass_top,
        SwColors.indigo,
        'Confirming your payment',
        'This can take a few minutes. If money was deducted, it will show here automatically.',
      ),
    };
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 24),
        Icon(icon, size: 72, color: color),
        const SizedBox(height: 12),
        Text(
          title,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 8),
        Text(body, textAlign: TextAlign.center),
        if (order.providerPaymentId != null) ...[
          const SizedBox(height: 8),
          Text(
            'Payment ID: ${order.providerPaymentId}',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
          ),
        ],
        const SizedBox(height: 24),
        if (order.status == 'created' || order.status == 'failed') ...[
          OutlinedButton.icon(
            onPressed: busy ? null : onCheck,
            icon: const Icon(Icons.refresh),
            label: const Text('Check status'),
          ),
          const SizedBox(height: 8),
        ],
        AppButton(label: 'Back to fees', onPressed: () => context.pop()),
      ],
    );
  }
}
