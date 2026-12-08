import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/money.dart';
import '../../../core/utils/dates.dart';
import '../../../shared/widgets/widgets.dart';
import '../../batches/data/batches_repository.dart';
import '../../profile/data/profile_repository.dart';
import '../../student_fees/data/checkout_launcher.dart';
import '../../student_fees/data/fees_repository.dart';
import '../data/courses_repository.dart';
import '../domain/course.dart';

class CourseDetailScreen extends ConsumerWidget {
  const CourseDetailScreen({super.key, required this.courseId});

  final String courseId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final course = ref.watch(courseProvider(courseId));
    return Scaffold(
      appBar: AppBar(title: const Text('Course details')),
      body: RefreshIndicator(
        onRefresh: () async {
          ref
            ..invalidate(courseAvailabilityProvider(courseId))
            ..invalidate(admissionRequestsProvider);
          return ref.refresh(courseProvider(courseId).future);
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(
              value: course,
              onRetry: () => ref.invalidate(courseProvider(courseId)),
              data: (c) => _Body(course: c),
            ),
          ],
        ),
      ),
    );
  }
}

class _Body extends ConsumerWidget {
  const _Body({required this.course});

  final Course course;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    final avail = ref.watch(courseAvailabilityProvider(course.id));
    final requests = ref.watch(admissionRequestsProvider);
    final profile = ref.watch(myProfileProvider).value;
    final pending = requests.value?.where((r) => r.courseId == course.id && r.pending).firstOrNull;
    final enrolledIn = (ref.watch(myBatchesProvider).value ?? const [])
        .where((b) => b.courses.any((c) => c.id == course.id))
        .firstOrNull;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        HeroCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(course.code, style: const TextStyle(color: Colors.white60, fontSize: 12)),
              const SizedBox(height: 4),
              Text(course.title, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
              const SizedBox(height: 12),
              Row(
                children: [
                  const Icon(Icons.schedule, size: 16, color: Colors.white70),
                  const SizedBox(width: 4),
                  Text(course.durationLabel, style: const TextStyle(color: Colors.white70)),
                  const Spacer(),
                  MoneyText(course.baseFee, onDark: true, size: 18, weight: FontWeight.w700),
                ],
              ),
            ],
          ),
        ),
        const SectionHeader('About this course'),
        PaddedCard(
          child: Text(
            (course.description ?? '').trim().isEmpty
                ? 'The institute has not added a description yet.'
                : course.description!,
            style: TextStyle(color: (course.description ?? '').trim().isEmpty ? muted : null, height: 1.4),
          ),
        ),
        const SectionHeader('Syllabus'),
        course.modules.isEmpty
            ? PaddedCard(
                child: Text('Modules have not been published yet.', style: TextStyle(color: muted)),
              )
            : PaddedCard(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Column(
                  children: [
                    for (final (i, m) in course.modules.indexed)
                      ListTile(
                        dense: true,
                        leading: CircleAvatar(
                          radius: 13,
                          backgroundColor: SwColors.indigo.withValues(alpha: 0.12),
                          child: Text('${i + 1}', style: TextStyle(fontSize: 12, color: SwColors.indigo)),
                        ),
                        title: Text(m.title),
                      ),
                  ],
                ),
              ),
        const SectionHeader('Fees and batches'),
        AsyncView(
          value: avail,
          onRetry: () => ref.invalidate(courseAvailabilityProvider(course.id)),
          data: (a) => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (a.feePlans.isNotEmpty)
                PaddedCard(
                  child: Column(
                    children: [
                      for (final p in a.feePlans)
                        InfoRow(
                          '${p.name} (${p.installmentCount} installment${p.installmentCount == 1 ? '' : 's'})',
                          null,
                          trailing: Align(alignment: Alignment.centerRight, child: MoneyText(p.totalAmount)),
                        ),
                    ],
                  ),
                ),
              const SizedBox(height: 10),
              if (a.batches.isEmpty)
                PaddedCard(
                  child: Text(
                    'No open batch at ${profile?.homeBranch.name ?? 'your branch'} right now. You can still request admission and the branch will contact you.',
                    style: TextStyle(color: muted),
                  ),
                )
              else
                for (final b in a.batches) ...[
                  _BatchTile(b, courseId: course.id, plans: a.feePlans),
                  const SizedBox(height: 8),
                ],
              const SizedBox(height: 12),
              if (enrolledIn != null)
                PaddedCard(
                  onTap: () => context.push('/my-batch'),
                  child: Row(
                    children: [
                      const Icon(Icons.verified_outlined, color: SwColors.success),
                      const SizedBox(width: 12),
                      Expanded(child: Text('You are enrolled in this course (${enrolledIn.name}).')),
                      const StatusChip('active'),
                    ],
                  ),
                )
              else ...[
                // Pay & confirm: shown with or without a pending request; payment = admission
                if (a.batches.any((b) => b.online?.available == true)) ...[
                  _PayCta(
                    batches: a.batches.where((b) => b.online?.available == true).toList(),
                    course: course,
                    plans: a.feePlans,
                  ),
                  const SizedBox(height: 10),
                ] else if (a.batches.any((b) => b.online != null && !b.enrolled && !b.full))
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Text(
                      'Online payment is not switched on for your branch yet. '
                      'Ask the branch to activate the payment gateway, or request admission below.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: muted, fontSize: 12),
                    ),
                  )
                else if (a.batches.isEmpty || a.feePlans.isEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Text(
                      a.batches.isEmpty
                          ? 'Online payment (full fee or EMI) opens as soon as the branch starts a batch for this course.'
                          : 'Online payment opens once the branch adds the fee plan for this course.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: muted, fontSize: 12),
                    ),
                  ),
                if (pending != null)
                  PaddedCard(
                    onTap: () => context.push('/admission-requests'),
                    child: Row(
                      children: [
                        const Icon(Icons.hourglass_top, color: SwColors.warning),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            'Admission request sent on ${Dates.day(pending.createdAt.toIso8601String())}. '
                            'Your branch will confirm it'
                            '${a.batches.any((b) => b.online?.available == true) ? ', or pay above to confirm it now.' : '.'}',
                          ),
                        ),
                        const StatusChip('pending'),
                      ],
                    ),
                  )
                else
                  AppButton(
                    label: 'Request admission',
                    icon: Icons.how_to_reg_outlined,
                    onPressed: () => _request(context, ref, a),
                  ),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Future<void> _request(BuildContext context, WidgetRef ref, CourseAvailability a) async {
    final open = a.batches.where((b) => !b.full).toList();
    final result = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _RequestSheet(course: course, batches: open),
    );
    if (result == true && context.mounted) {
      showSnack(context, 'Admission request sent. Your branch will confirm it.');
    }
  }
}

/// One way to pay for admission: a fee plan, in full or only its first EMI
class _PayChoice {
  const _PayChoice(this.plan, {required this.emi});

  final FeePlanOption plan;
  final bool emi;

  String get amount => emi ? plan.firstInstallment : plan.totalAmount;
}

/// Plans the student can choose. Falls back to the batch's own online plan.
List<FeePlanOption> _plansFor(OpenBatch b, List<FeePlanOption> plans) {
  final usable = plans.where((p) => p.id.isNotEmpty).toList();
  if (usable.isNotEmpty) return usable;
  return [FeePlanOption(name: b.online?.feePlanName ?? 'Full fee', totalAmount: b.online!.price, installmentCount: 1)];
}

/// Choose full payment or EMI -> Razorpay (UPI first) -> server verifies -> enrolled.
/// Returns when the flow is over; the caller refreshes its lists.
Future<void> _payForAdmission(BuildContext context, WidgetRef ref, OpenBatch b, List<FeePlanOption> plans) async {
  final choice = await showModalBottomSheet<_PayChoice>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => _PaySheet(batch: b, plans: _plansFor(b, plans)),
  );
  if (choice == null || !context.mounted) return;
  final repo = ref.read(feesRepositoryProvider);
  try {
    final info = await repo.createBatchOrder(
      b.id,
      feePlanId: choice.plan.id.isEmpty ? null : choice.plan.id,
      emi: choice.emi,
    );
    final r = await ref.read(checkoutLauncherProvider).open(info.toCheckoutOptions());
    if (!context.mounted) return;
    switch (r) {
      case CheckoutSuccess():
        final o = await repo.verify(orderId: r.orderId, paymentId: r.paymentId, signature: r.signature);
        if (!context.mounted) return;
        if (o.isPaid) {
          await showDialog<void>(
            context: context,
            builder: (c) => AlertDialog(
              icon: const Icon(Icons.verified, color: SwColors.success, size: 40),
              title: const Text('Admission confirmed'),
              content: Text(
                'Payment received${o.receiptNo == null ? '' : ' (receipt ${o.receiptNo})'}. '
                'You are now in ${b.name} and the course is unlocked.'
                '${choice.emi ? ' Pay the remaining installments from Fees before their due dates.' : ''}',
              ),
              actions: [
                FilledButton(
                  onPressed: () {
                    Navigator.pop(c);
                    context.push('/my-batch');
                  },
                  child: const Text('Go to my batch'),
                ),
              ],
            ),
          );
        } else if (o.status == 'needs_review') {
          showSnack(
            context,
            'Payment received, but the seat could not be confirmed. The branch will contact you or refund it.',
            error: true,
          );
        } else {
          showSnack(context, 'Payment is being confirmed. Check Fees in a few minutes.');
        }
      case CheckoutExternalWallet():
        showSnack(context, 'Payment is being confirmed. Check Fees in a few minutes.');
      case CheckoutFailed(cancelled: true):
        showSnack(context, 'Payment cancelled. No money was taken.');
      case CheckoutFailed():
        showSnack(
          context,
          'Payment was not completed${r.message != null ? ': ${r.message}' : ''}. '
          'If money was deducted, you will be added automatically within a few minutes.',
          error: true,
        );
    }
  } catch (e) {
    if (context.mounted) showSnack(context, ApiError.from(e).friendly, error: true);
  }
}

void _refreshAfterPay(WidgetRef ref, String courseId) {
  ref
    ..invalidate(courseAvailabilityProvider(courseId))
    ..invalidate(myBatchesProvider)
    ..invalidate(myFeesProvider)
    ..invalidate(onlineOrdersProvider);
}

/// Main button next to "Request admission": pay now and get admission instantly
class _PayCta extends ConsumerStatefulWidget {
  const _PayCta({required this.batches, required this.course, required this.plans});

  final List<OpenBatch> batches;
  final Course course;
  final List<FeePlanOption> plans;

  @override
  ConsumerState<_PayCta> createState() => _PayCtaState();
}

class _PayCtaState extends ConsumerState<_PayCta> {
  bool _busy = false;

  Future<void> _go() async {
    var b = widget.batches.first;
    if (widget.batches.length > 1) {
      final picked = await showModalBottomSheet<OpenBatch>(
        context: context,
        showDragHandle: true,
        builder: (c) => SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Padding(
                padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
                child: Text('Choose your batch', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              ),
              for (final x in widget.batches)
                ListTile(
                  title: Text(x.name),
                  subtitle: Text(
                    'Starts ${Dates.day(x.startDate)}'
                    '${x.schedule == null ? '' : ' · ${x.schedule!.daysLabel} ${x.schedule!.timeLabel}'}',
                  ),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.pop(c, x),
                ),
            ],
          ),
        ),
      );
      if (picked == null) return;
      b = picked;
    }
    if (!mounted) return;
    setState(() => _busy = true);
    try {
      await _payForAdmission(context, ref, b, widget.plans);
    } finally {
      _refreshAfterPay(ref, widget.course.id);
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    final hasEmi = widget.plans.any((p) => p.isEmi);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AppButton(label: 'Pay & confirm admission', icon: Icons.bolt_rounded, busy: _busy, onPressed: _go),
        const SizedBox(height: 6),
        Text(
          hasEmi
              ? 'Pay the full fee or just the first EMI by UPI. Admission is confirmed and the course unlocks right after payment.'
              : 'Pay the fee by UPI. Admission is confirmed and the course unlocks right after payment.',
          textAlign: TextAlign.center,
          style: TextStyle(color: muted, fontSize: 12),
        ),
      ],
    );
  }
}

/// Full payment or EMI for one batch
class _PaySheet extends StatefulWidget {
  const _PaySheet({required this.batch, required this.plans});

  final OpenBatch batch;
  final List<FeePlanOption> plans;

  @override
  State<_PaySheet> createState() => _PaySheetState();
}

class _PaySheetState extends State<_PaySheet> {
  late final List<_PayChoice> _options = [
    for (final p in widget.plans) ...[_PayChoice(p, emi: false), if (p.isEmi) _PayChoice(p, emi: true)],
  ];
  late _PayChoice _sel = _options.first;

  String _title(_PayChoice c) => c.emi
      ? 'EMI · ${c.plan.name}'
      : (c.plan.installmentCount > 1 ? 'Pay full fee now · ${c.plan.name}' : 'Pay full fee · ${c.plan.name}');

  String _subtitle(_PayChoice c) => c.emi
      ? 'Pay ${inr(c.amount)} now, then ${c.plan.installmentCount - 1} more installment'
            '${c.plan.installmentCount - 1 == 1 ? '' : 's'} from Fees (total ${inr(c.plan.totalAmount)})'
      : 'One payment of ${inr(c.amount)}';

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Confirm your admission', style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 4),
            Text(widget.batch.name, style: TextStyle(color: muted)),
            const SizedBox(height: 12),
            Flexible(
              child: SingleChildScrollView(
                child: RadioGroup<_PayChoice>(
                  groupValue: _sel,
                  onChanged: (v) => setState(() => _sel = v ?? _sel),
                  child: Column(
                    children: [
                      for (final c in _options)
                        RadioListTile<_PayChoice>(
                          value: c,
                          contentPadding: EdgeInsets.zero,
                          title: Text(_title(c)),
                          subtitle: Text(_subtitle(c)),
                        ),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(height: 12),
            AppButton(
              label: 'Pay ${inr(_sel.amount)} by UPI',
              icon: Icons.lock_outline,
              onPressed: () => Navigator.pop(context, _sel),
            ),
            const SizedBox(height: 8),
            Text(
              'Secure Razorpay payment: UPI (GPay, PhonePe, Paytm), card or net banking.',
              textAlign: TextAlign.center,
              style: TextStyle(color: muted, fontSize: 12),
            ),
          ],
        ),
      ),
    );
  }
}

class _BatchTile extends ConsumerStatefulWidget {
  const _BatchTile(this.b, {required this.courseId, this.plans = const []});

  final OpenBatch b;
  final String courseId;
  final List<FeePlanOption> plans;

  @override
  ConsumerState<_BatchTile> createState() => _BatchTileState();
}

class _BatchTileState extends ConsumerState<_BatchTile> {
  bool _busy = false;

  Future<void> _buy() async {
    setState(() => _busy = true);
    try {
      await _payForAdmission(context, ref, widget.b, widget.plans);
    } finally {
      _refreshAfterPay(ref, widget.courseId);
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final b = widget.b;
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    final online = b.online;
    return PaddedCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(b.name, style: const TextStyle(fontWeight: FontWeight.w600)),
              ),
              StatusChip(b.status),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            'Starts ${Dates.day(b.startDate)}${b.endDate == null ? '' : ' · Ends ${Dates.day(b.endDate)}'}',
            style: TextStyle(color: muted, fontSize: 13),
          ),
          if (b.schedule != null)
            Text('${b.schedule!.daysLabel} · ${b.schedule!.timeLabel}', style: TextStyle(color: muted, fontSize: 13)),
          Text(
            b.seatsLeft == null
                ? b.branchName
                : '${b.branchName} · ${b.full ? 'Batch full' : '${b.seatsLeft} seats left'}',
            style: TextStyle(color: b.full ? SwColors.danger : muted, fontSize: 13),
          ),
          if (b.enrolled) ...[
            const SizedBox(height: 8),
            const Row(
              children: [
                Icon(Icons.verified_outlined, size: 18, color: SwColors.success),
                SizedBox(width: 6),
                Text('You are in this batch'),
              ],
            ),
          ] else if (online != null && online.available) ...[
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(child: MoneyText(online.price, size: 18, weight: FontWeight.w700)),
                FilledButton.icon(
                  onPressed: _busy ? null : _buy,
                  icon: _busy ? const AppLoader.small(size: 16) : const Icon(Icons.shopping_cart_checkout, size: 18),
                  label: const Text('Pay now'),
                ),
              ],
            ),
            Text(
              widget.plans.any((p) => p.isEmi)
                  ? 'Full fee or EMI by UPI · instant admission'
                  : 'Full fee by UPI · instant admission',
              style: TextStyle(color: muted, fontSize: 12),
            ),
          ],
        ],
      ),
    );
  }
}

class _RequestSheet extends ConsumerStatefulWidget {
  const _RequestSheet({required this.course, required this.batches});

  final Course course;
  final List<OpenBatch> batches;

  @override
  ConsumerState<_RequestSheet> createState() => _RequestSheetState();
}

class _RequestSheetState extends ConsumerState<_RequestSheet> {
  String? _batchId;
  final _note = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(coursesRepositoryProvider)
          .requestAdmission(courseId: widget.course.id, batchId: _batchId, note: _note.text);
      ref.invalidate(admissionRequestsProvider);
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) setState(() => _error = ApiError.from(e).friendly);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, MediaQuery.viewInsetsOf(context).bottom + 24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Request admission', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 4),
          Text(widget.course.title),
          const SizedBox(height: 16),
          DropdownButtonFormField<String?>(
            initialValue: _batchId,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Preferred batch'),
            items: [
              const DropdownMenuItem(value: null, child: Text('Any batch (branch will decide)')),
              for (final b in widget.batches)
                DropdownMenuItem(
                  value: b.id,
                  child: Text(
                    '${b.name}${b.schedule == null ? '' : ' · ${b.schedule!.timeLabel}'}',
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
            ],
            onChanged: (v) => setState(() => _batchId = v),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _note,
            maxLength: 500,
            maxLines: 3,
            decoration: const InputDecoration(labelText: 'Message to the branch (optional)'),
          ),
          Text(
            'This sends a request only. Your seat and fees are confirmed by the branch office.',
            style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
          ),
          const SizedBox(height: 12),
          if (_error != null) ...[
            Text(_error!, style: const TextStyle(color: SwColors.danger)),
            const SizedBox(height: 8),
          ],
          AppButton(label: 'Send request', busy: _busy, onPressed: _send),
        ],
      ),
    );
  }
}
