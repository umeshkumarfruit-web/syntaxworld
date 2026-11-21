import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/fees_repository.dart';
import '../domain/fee_models.dart';

final _d = DateFormat('d MMM yyyy');
final _dt = DateFormat('d MMM, h:mm a');

class FeesScreen extends ConsumerWidget {
  const FeesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final fees = ref.watch(myFeesProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Meri fees')),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(myFeesProvider.future),
        child: fees.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => ListView(children: [
            EmptyState(
              message: ApiError.from(e).friendly,
              icon: Icons.wifi_off,
              onRetry: () => ref.invalidate(myFeesProvider),
            ),
          ]),
          data: (f) => f.accounts.isEmpty
              ? ListView(children: const [EmptyState(message: 'Abhi koi fee account nahi hai')])
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    HeroCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('Kul baaki fees', style: TextStyle(color: Colors.white70)),
                          const SizedBox(height: 6),
                          MoneyText(f.totalBalance, size: 30, onDark: true, weight: FontWeight.w700),
                        ],
                      ),
                    ),
                    for (final a in f.accounts) ...[const SizedBox(height: 16), _AccountCard(a)],
                  ],
                ),
        ),
      ),
    );
  }
}

class _AccountCard extends StatelessWidget {
  const _AccountCard(this.a);

  final FeeAccount a;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(a.batchName, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                ),
                StatusChip(a.status),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                _Stat('Net', a.netAmount),
                _Stat('Paid', a.paidAmount),
                _Stat('Baaki', a.balanceAmount),
              ],
            ),
            const Divider(height: 28),
            const Text('EMI schedule', style: TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 6),
            for (final i in a.installments)
              ListTile(
                contentPadding: EdgeInsets.zero,
                dense: true,
                leading: CircleAvatar(
                  radius: 16,
                  backgroundColor: SwColors.indigo.withValues(alpha: 0.1),
                  child: Text('${i.seq}', style: const TextStyle(color: SwColors.indigo, fontSize: 13)),
                ),
                title: MoneyText(i.amountDue, size: 15),
                subtitle: Text(
                  i.status == 'overdue'
                      ? '${_d.format(i.dueDate)} · ${i.daysOverdue} din se overdue'
                      : 'Due ${_d.format(i.dueDate)}',
                ),
                trailing: StatusChip(i.status),
              ),
            if (a.payments.isNotEmpty) ...[
              const Divider(height: 28),
              const Text('Payments', style: TextStyle(fontWeight: FontWeight.w600)),
              for (final p in a.payments.reversed)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: MoneyText(p.amount, size: 15),
                  subtitle: Text('${_dt.format(p.receivedAt)} · ${p.mode.toUpperCase()} · ${p.receiptNo ?? '-'}'),
                  trailing: StatusChip(p.status),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat(this.label, this.value);

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(color: SwColors.muted, fontSize: 12)),
          const SizedBox(height: 2),
          MoneyText(value, size: 14),
        ],
      ),
    );
  }
}
