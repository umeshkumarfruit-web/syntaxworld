import 'dart:math' as math;

import 'package:flutter_animate/flutter_animate.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';

import '../../../app/theme/app_theme.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/money.dart';
import '../../../shared/widgets/glass.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/fees_repository.dart';
import '../domain/fee_models.dart';
import '../../../app/theme/brand.dart';

final _d = DateFormat('d MMM yyyy');
final _dt = DateFormat('d MMM yyyy, h:mm a');

class FeesScreen extends ConsumerWidget {
  const FeesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final fees = ref.watch(myFeesProvider);
    final plan = fees.value?.accounts.map((a) => a.feePlanName).whereType<String>().toSet().join(', ');
    return GlassPage(
      subtitle: (plan == null || plan.isEmpty) ? 'Fees and payments' : plan,
      title: 'Fee status',
      glow: const Color(0xFF5B4CFF),
      glow2: const Color(0xFFFF9F43),
      glow2Opacity: 0.22,
      onRefresh: () async {
        ref.invalidate(onlineOrdersProvider);
        final _ = await ref.refresh(myFeesProvider.future);
      },
      children: [
        AsyncView(
          value: fees,
          onRetry: () => ref.invalidate(myFeesProvider),
          loading: const SkeletonList(count: 3, height: 150),
          data: (f) => f.accounts.isEmpty
              ? const EmptyState(
                  message: 'No fee account yet',
                  hint: 'Your fees appear here after your admission is confirmed by the branch.',
                  icon: Icons.account_balance_wallet_outlined,
                )
              : _FeesBody(f),
        ),
      ],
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
    final sections = <Widget>[
      _Summary(f),
      if (next != null) _NextInstallment(inst: next.inst, account: next.account),
      for (final a in f.accounts) _AccountCard(a),
      const _PendingOnline(),
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const GlassSectionHeader('Payment history'),
          if (payments.isEmpty)
            const EmptyState(
              message: 'No payments yet',
              hint: 'Receipts will show up here once a payment is recorded.',
              icon: Icons.receipt_long_outlined,
            )
          else
            for (final (i, p) in payments.indexed) ...[if (i > 0) const SizedBox(height: 10), _PaymentTile(p)],
        ],
      ),
      PaddedCard(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(Icons.info_outline_rounded, color: AppColors.primarySoft, size: 20),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                f.accounts.any((a) => a.onlinePaymentAvailable)
                    ? 'Pay online with "Pay now", or by cash or UPI at your branch office. '
                          'Branch payments appear here once the branch records them.'
                    : 'Pay by cash or UPI at your branch office. Payments appear here once the branch records them. '
                          'Online payment is not available for your branch yet.',
                style: const TextStyle(fontSize: 12.5, height: 1.45, color: AppColors.muted),
              ),
            ),
          ],
        ),
      ),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (i, w) in sections.indexed) ...[if (i > 0) const SizedBox(height: 18), w.fadeUp(i)],
      ],
    );
  }
}

/// Paid % ring (animates in) with a slowly spinning dashed orbit and a breathing glow
class _Summary extends StatelessWidget {
  const _Summary(this.f);

  final MyFees f;

  @override
  Widget build(BuildContext context) {
    final total = f.totalPayablePaise;
    final pct = total <= 0 ? 0.0 : (f.totalPaidPaise / total).clamp(0.0, 1.0);
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: glassDecoration(radius: 28),
      child: Row(
        children: [
          SizedBox(
            width: 124,
            height: 124,
            child: Stack(
              alignment: Alignment.center,
              children: [
                Container(
                      width: 100,
                      height: 100,
                      decoration: const BoxDecoration(
                        shape: BoxShape.circle,
                        gradient: RadialGradient(colors: [Color(0x59FFB547), Color(0x00FFB547)]),
                      ),
                    )
                    .animate(onPlay: loop(context, reverse: true))
                    .scaleXY(begin: 1, end: 1.12, duration: 1500.ms, curve: Curves.easeInOut)
                    .fade(begin: 0.55, end: 0.9, duration: 1500.ms),
                CustomPaint(
                  size: const Size.square(124),
                  painter: _DashPainter(),
                ).animate(onPlay: loop(context)).rotate(duration: 8.seconds),
                TweenAnimationBuilder<double>(
                  tween: Tween(begin: 0, end: pct),
                  duration: const Duration(milliseconds: 1400),
                  curve: Curves.easeOutCubic,
                  builder: (_, v, _) => Stack(
                    alignment: Alignment.center,
                    children: [
                      CustomPaint(size: const Size.square(124), painter: _RingPainter(v)),
                      Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            '${(v * 100).round()}%',
                            style: const TextStyle(fontSize: 25, fontWeight: FontWeight.w800),
                          ),
                          const Text('paid', style: TextStyle(fontSize: 11, color: AppColors.muted)),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 18),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Total payable', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: Text(
                    inr(paiseToAmount(total)),
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                  ),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(child: _MiniStat('Paid', paiseToAmount(f.totalPaidPaise), AppColors.green)),
                    const SizedBox(width: 10),
                    Expanded(child: _MiniStat('Pending', f.totalBalance, AppColors.gold)),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _MiniStat extends StatelessWidget {
  const _MiniStat(this.label, this.amount, this.color);

  final String label;
  final String amount;
  final Color color;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(label, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
      FittedBox(
        fit: BoxFit.scaleDown,
        alignment: Alignment.centerLeft,
        child: Text(
          inr(amount),
          style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: color),
        ),
      ),
    ],
  );
}

class _RingPainter extends CustomPainter {
  _RingPainter(this.value);

  final double value;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Rect.fromCircle(center: size.center(Offset.zero), radius: size.width / 2 - 14);
    canvas.drawArc(
      rect,
      0,
      math.pi * 2,
      false,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 12
        ..color = const Color(0x14FFFFFF),
    );
    if (value <= 0) return;
    canvas.drawArc(
      rect,
      -math.pi / 2,
      math.pi * 2 * value,
      false,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 12
        ..strokeCap = StrokeCap.round
        ..shader = const SweepGradient(
          colors: [AppColors.green, AppColors.gold, AppColors.green],
          transform: GradientRotation(-math.pi / 2),
        ).createShader(rect),
    );
  }

  @override
  bool shouldRepaint(_RingPainter old) => old.value != value;
}

class _DashPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final r = size.width / 2 - 2;
    final p = Paint()
      ..color = const Color(0x99FFB547)
      ..strokeWidth = 3
      ..strokeCap = StrokeCap.round;
    const n = 24;
    for (var i = 0; i < n; i++) {
      final a = i * 2 * math.pi / n;
      final d = Offset(math.cos(a), math.sin(a));
      canvas.drawLine(c + d * r, c + d * (r - 0.5), p);
    }
  }

  @override
  bool shouldRepaint(_DashPainter old) => false;
}

/// Gold card for the next installment with a glowing "Pay now"
class _NextInstallment extends StatelessWidget {
  const _NextInstallment({required this.inst, required this.account});

  final Installment inst;
  final FeeAccount account;

  @override
  Widget build(BuildContext context) {
    final today = DateTime.now();
    final days = DateTime(
      inst.dueDate.year,
      inst.dueDate.month,
      inst.dueDate.day,
    ).difference(DateTime(today.year, today.month, today.day)).inDays;
    final (dueLabel, dueColor) = inst.status == 'overdue' || days < 0
        ? ('${inst.daysOverdue > 0 ? inst.daysOverdue : -days} days overdue', const Color(0xFFFCA5A5))
        : days == 0
        ? ('Due today', const Color(0xFFFCA5A5))
        : days == 1
        ? ('Due tomorrow', AppColors.goldSoft)
        : ('In $days days', AppColors.goldSoft);
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        gradient: const LinearGradient(colors: [Color(0x33FFB547), Color(0x0DFFB547)]),
        border: Border.all(color: const Color(0x4DFFB547)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Next installment${account.installments.length > 1 ? ' · ${inst.seq} of ${account.installments.length}' : ''}',
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.goldMuted),
                    ),
                    const SizedBox(height: 2),
                    MoneyText(inst.remaining, size: 24, onDark: true, weight: FontWeight.w800),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: dueColor.withValues(alpha: 0.18),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(
                  dueLabel,
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: dueColor),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            'Due ${_d.format(inst.dueDate)} · ${account.batchName}',
            style: const TextStyle(fontSize: 12, color: AppColors.goldMuted),
          ),
          if (account.onlinePaymentAvailable) ...[
            const SizedBox(height: 16),
            GoldButton(
              label: 'Pay now',
              icon: Icons.bolt_rounded,
              onPressed: () => context.push('/fees/pay/${account.id}'),
            ),
          ],
        ],
      ),
    );
  }
}

class _AccountCard extends StatelessWidget {
  const _AccountCard(this.a);

  final FeeAccount a;

  @override
  Widget build(BuildContext context) {
    Widget line(String label, Widget value) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        children: [
          Expanded(
            child: Text(label, style: const TextStyle(fontSize: 13, color: AppColors.muted)),
          ),
          value,
        ],
      ),
    );
    return PaddedCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: AppColors.primary.withValues(alpha: 0.16),
                  borderRadius: BorderRadius.circular(13),
                ),
                child: const Icon(Icons.school_outlined, size: 20, color: AppColors.primarySoft),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(a.batchName, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                    if (a.feePlanName != null)
                      Text(a.feePlanName!, style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                  ],
                ),
              ),
              StatusChip(a.status),
            ],
          ),
          const Divider(height: 24),
          line('Course fee', MoneyText(a.grossAmount, size: 14)),
          if (a.hasDiscount)
            line(
              'Discount',
              Text(
                '- ${inr(a.discountAmount)}',
                style: const TextStyle(color: AppColors.green, fontWeight: FontWeight.w700, fontSize: 14),
              ),
            ),
          line('Total payable', MoneyText(a.netAmount, size: 14)),
          line(
            'Paid',
            Text(
              inr(a.paidAmount),
              style: const TextStyle(color: AppColors.green, fontWeight: FontWeight.w700, fontSize: 14),
            ),
          ),
          line('Balance', MoneyText(a.balanceAmount, size: 15, weight: FontWeight.w800)),
          if (a.installments.isNotEmpty) ...[
            const SizedBox(height: 12),
            const Text('Installments', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
            const SizedBox(height: 8),
            for (final (idx, i) in a.installments.indexed) _InstallmentRow(i, last: idx == a.installments.length - 1),
          ],
        ],
      ),
    );
  }
}

/// Timeline row: dot + line, amount, due date, status
class _InstallmentRow extends StatelessWidget {
  const _InstallmentRow(this.i, {required this.last});

  final Installment i;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final color = switch (i.status) {
      'paid' || 'waived' => AppColors.green,
      'overdue' => AppColors.danger,
      'partial' => AppColors.gold,
      _ => AppColors.muted,
    };
    final done = i.status == 'paid' || i.status == 'waived';
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 28,
            child: Column(
              children: [
                Container(
                  width: 24,
                  height: 24,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: color.withValues(alpha: 0.18),
                    shape: BoxShape.circle,
                    border: Border.all(color: color.withValues(alpha: 0.6)),
                  ),
                  child: done
                      ? Icon(Icons.check_rounded, size: 14, color: color)
                      : Text(
                          '${i.seq}',
                          style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: color),
                        ),
                ),
                if (!last) Expanded(child: Container(width: 2, color: const Color(0x14FFFFFF))),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: last ? 0 : 14),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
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
                            color: i.status == 'overdue' ? const Color(0xFFFCA5A5) : AppColors.muted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  StatusChip(i.status),
                ],
              ),
            ),
          ),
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
          subject: '${ref.read(brandProvider).name} fee receipt ${widget.p.receiptNo ?? ''}',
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
    const muted = AppColors.muted;
    return PaddedCard(
      child: Row(
        children: [
          Container(
            width: 42,
            height: 42,
            decoration: BoxDecoration(
              color: AppColors.green.withValues(alpha: 0.14),
              borderRadius: BorderRadius.circular(14),
            ),
            child: const Icon(Icons.south_west_rounded, size: 20, color: AppColors.greenSoft),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(children: [MoneyText(p.amount), const SizedBox(width: 8), StatusChip(p.status)]),
                const SizedBox(height: 4),
                Text(
                  '${_dt.format(p.receivedAt)} · ${p.modeLabel}',
                  style: const TextStyle(fontSize: 12.5, color: muted),
                ),
                if (p.reference != null)
                  Text('Ref: ${p.reference}', style: const TextStyle(fontSize: 12, color: muted)),
                if (p.receiptNo != null)
                  Text('Receipt ${p.receiptNo}', style: const TextStyle(fontSize: 12, color: muted)),
              ],
            ),
          ),
          if (p.hasReceipt)
            _busy
                ? const AppLoader(size: 24)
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
        const GlassSectionHeader('Pending online payments'),
        for (final (i, o) in pending.indexed) ...[if (i > 0) const SizedBox(height: 10), _OnlineTile(o)],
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
    const muted = AppColors.muted;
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
            _busy ? const AppLoader(size: 24) : TextButton(onPressed: _check, child: const Text('Check status')),
        ],
      ),
    );
  }
}
