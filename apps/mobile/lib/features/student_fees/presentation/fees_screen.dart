import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/money.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/fees_repository.dart';
import '../domain/fee_models.dart';

final _d = DateFormat('d MMM yyyy');
final _dt = DateFormat('d MMM yyyy, h:mm a');

class FeesScreen extends ConsumerWidget {
  const FeesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final fees = ref.watch(myFeesProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Fees and payments')),
      body: RefreshIndicator(
        onRefresh: () {
          ref.invalidate(onlineOrdersProvider);
          return ref.refresh(myFeesProvider.future);
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(
              value: fees,
              onRetry: () => ref.invalidate(myFeesProvider),
              data: (f) => f.accounts.isEmpty
                  ? const EmptyState(
                      message: 'No fee account yet',
                      hint: 'Your fees appear here after your admission is confirmed by the branch.',
                      icon: Icons.account_balance_wallet_outlined,
                    )
                  : _FeesBody(f),
            ),
          ],
        ),
      ),
    );
  }
}

class _FeesBody extends StatelessWidget {
  const _FeesBody(this.f);

  final MyFees f;

  @override
  Widget build(BuildContext context) {
    final next = f.nextDue;
    final payments = f.allPayments;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        HeroCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Remaining balance', style: TextStyle(color: Colors.white70)),
              const SizedBox(height: 6),
              MoneyText(f.totalBalance, size: 30, onDark: true, weight: FontWeight.w700),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(child: _HeroStat('Total payable', paiseToAmount(f.totalPayablePaise))),
                  Expanded(child: _HeroStat('Paid', paiseToAmount(f.totalPaidPaise))),
                ],
              ),
              if (next != null) ...[
                const Divider(color: Colors.white24, height: 24),
                Text(
                  'Next installment: ${inr(next.inst.remaining)} due ${_d.format(next.inst.dueDate)}',
                  style: TextStyle(
                    color: next.inst.status == 'overdue' ? const Color(0xFFFDA4AF) : Colors.white,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ],
          ),
        ),
        for (final a in f.accounts) ...[const SizedBox(height: 16), _AccountCard(a)],
        const _PendingOnline(),
        const SectionHeader('Payment history'),
        if (payments.isEmpty)
          PaddedCard(
            child: Text(
              'No payments recorded yet.',
              style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant),
            ),
          )
        else
          for (final p in payments) ...[_PaymentTile(p), const SizedBox(height: 8)],
        const SizedBox(height: 12),
        PaddedCard(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(Icons.info_outline, color: SwColors.indigo),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  f.accounts.any((a) => a.onlinePaymentAvailable)
                      ? 'Pay online with "Pay online", or by cash or UPI at your branch office. '
                            'Branch payments appear here once the branch records them.'
                      : 'Pay by cash or UPI at your branch office. Payments appear here once the branch records them. '
                            'Online payment is not available for your branch yet.',
                  style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _HeroStat extends StatelessWidget {
  const _HeroStat(this.label, this.amount);

  final String label;
  final String amount;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(label, style: const TextStyle(color: Colors.white60, fontSize: 12)),
      MoneyText(amount, onDark: true),
    ],
  );
}

class _AccountCard extends StatelessWidget {
  const _AccountCard(this.a);

  final FeeAccount a;

  @override
  Widget build(BuildContext context) {
    return PaddedCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(a.batchName, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
              ),
              StatusChip(a.status),
            ],
          ),
          if (a.feePlanName != null)
            Text(a.feePlanName!, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
          const Divider(height: 22),
          InfoRow(
            'Course fee',
            null,
            trailing: Align(alignment: Alignment.centerRight, child: MoneyText(a.grossAmount)),
          ),
          if (a.hasDiscount)
            InfoRow(
              'Discount',
              null,
              trailing: Align(
                alignment: Alignment.centerRight,
                child: Text(
                  '- ${inr(a.discountAmount)}',
                  style: const TextStyle(color: SwColors.success, fontWeight: FontWeight.w600),
                ),
              ),
            ),
          InfoRow(
            'Total payable',
            null,
            trailing: Align(alignment: Alignment.centerRight, child: MoneyText(a.netAmount)),
          ),
          InfoRow(
            'Paid',
            null,
            trailing: Align(alignment: Alignment.centerRight, child: MoneyText(a.paidAmount)),
          ),
          InfoRow(
            'Balance',
            null,
            trailing: Align(
              alignment: Alignment.centerRight,
              child: MoneyText(a.balanceAmount, weight: FontWeight.w700),
            ),
          ),
          if (a.onlinePaymentAvailable) ...[
            const SizedBox(height: 12),
            AppButton(label: 'Pay online', icon: Icons.payment, onPressed: () => context.push('/fees/pay/${a.id}')),
          ],
          if (a.installments.isNotEmpty) ...[
            const SizedBox(height: 10),
            const Text('Installments', style: TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 4),
            for (final i in a.installments)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(
                  children: [
                    CircleAvatar(radius: 13, child: Text('${i.seq}', style: const TextStyle(fontSize: 12))),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          MoneyText(i.amountDue, size: 14),
                          Text(
                            'Due ${_d.format(i.dueDate)}'
                            '${i.status == 'overdue' ? ' · ${i.daysOverdue} days overdue' : ''}'
                            '${toPaise(i.amountPaid) > 0 && i.status != 'paid' ? ' · paid ${inr(i.amountPaid)}, left ${inr(i.remaining)}' : ''}',
                            style: TextStyle(
                              fontSize: 12,
                              color: i.status == 'overdue'
                                  ? SwColors.danger
                                  : Theme.of(context).colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                    StatusChip(i.status),
                  ],
                ),
              ),
          ],
        ],
      ),
    );
  }
}

class _PaymentTile extends ConsumerStatefulWidget {
  const _PaymentTile(this.p);

  final FeePayment p;

  @override
  ConsumerState<_PaymentTile> createState() => _PaymentTileState();
}

class _PaymentTileState extends ConsumerState<_PaymentTile> {
  bool _busy = false;

  Future<void> _receipt() async {
    setState(() => _busy = true);
    try {
      final file = await ref.read(feesRepositoryProvider).downloadReceipt(widget.p);
      await SharePlus.instance.share(
        ShareParams(
          files: [XFile(file.path, mimeType: 'application/pdf')],
          subject: 'Syntax World fee receipt ${widget.p.receiptNo ?? ''}',
        ),
      );
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.p;
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return PaddedCard(
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(children: [MoneyText(p.amount), const SizedBox(width: 8), StatusChip(p.status)]),
                const SizedBox(height: 4),
                Text('${_dt.format(p.receivedAt)} · ${p.modeLabel}', style: TextStyle(fontSize: 13, color: muted)),
                if (p.reference != null) Text('Ref: ${p.reference}', style: TextStyle(fontSize: 12, color: muted)),
                if (p.receiptNo != null) Text('Receipt ${p.receiptNo}', style: TextStyle(fontSize: 12, color: muted)),
              ],
            ),
          ),
          if (p.hasReceipt)
            _busy
                ? const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 2))
                : IconButton(
                    tooltip: 'Download or share receipt',
                    onPressed: _receipt,
                    icon: const Icon(Icons.picture_as_pdf_outlined),
                  ),
        ],
      ),
    );
  }
}

/// Online attempts that are not settled yet (waiting / failed / under review), with "Check status"
class _PendingOnline extends ConsumerWidget {
  const _PendingOnline();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final orders = ref.watch(onlineOrdersProvider).value ?? const <OnlineOrder>[];
    final pending = orders.where((o) => o.isPending).toList();
    if (pending.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SectionHeader('Pending online payments'),
        for (final o in pending) ...[_OnlineTile(o), const SizedBox(height: 8)],
      ],
    );
  }
}

class _OnlineTile extends ConsumerStatefulWidget {
  const _OnlineTile(this.o);

  final OnlineOrder o;

  @override
  ConsumerState<_OnlineTile> createState() => _OnlineTileState();
}

class _OnlineTileState extends ConsumerState<_OnlineTile> {
  bool _busy = false;

  Future<void> _check() async {
    setState(() => _busy = true);
    try {
      final n = await ref.read(feesRepositoryProvider).checkStatus(widget.o.id);
      if (mounted) {
        showSnack(context, n.isPaid ? 'Payment confirmed.' : 'Status: ${n.statusLabel}');
      }
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      ref
        ..invalidate(onlineOrdersProvider)
        ..invalidate(myFeesProvider);
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final o = widget.o;
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return PaddedCard(
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    MoneyText(o.amount),
                    const SizedBox(width: 8),
                    Text(o.statusLabel, style: const TextStyle(fontWeight: FontWeight.w600)),
                  ],
                ),
                const SizedBox(height: 4),
                Text('${_dt.format(o.createdAt)} · Online', style: TextStyle(fontSize: 13, color: muted)),
                if (o.status == 'needs_review')
                  Text(
                    'Received. The branch office will adjust or refund it.',
                    style: TextStyle(fontSize: 12, color: muted),
                  )
                else if (o.failureReason != null)
                  Text(o.failureReason!, style: TextStyle(fontSize: 12, color: muted)),
              ],
            ),
          ),
          if (o.status != 'needs_review')
            _busy
                ? const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 2))
                : TextButton(onPressed: _check, child: const Text('Check status')),
        ],
      ),
    );
  }
}
