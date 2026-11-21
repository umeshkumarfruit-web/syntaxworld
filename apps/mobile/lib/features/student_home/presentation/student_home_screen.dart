import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../shared/widgets/widgets.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../student_fees/data/fees_repository.dart';

class StudentHomeScreen extends ConsumerWidget {
  const StudentHomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final session = auth is SignedIn ? auth.session : null;
    final fees = ref.watch(myFeesProvider);

    return Scaffold(
      appBar: AppBar(
        title: Text(session?.instituteName ?? 'Syntax World'),
        actions: [
          IconButton(
            tooltip: 'Logout',
            icon: const Icon(Icons.logout),
            onPressed: () => ref.read(authControllerProvider.notifier).logout(),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(myFeesProvider.future),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              'Namaste${session?.email != null ? ', ${session!.email!.split('@').first}' : ''} 👋',
              style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 16),
            fees.when(
              loading: () => const HeroCard(
                child: SizedBox(height: 90, child: Center(child: CircularProgressIndicator(color: Colors.white))),
              ),
              error: (e, _) => EmptyState(
                message: ApiError.from(e).friendly,
                icon: Icons.wifi_off,
                onRetry: () => ref.invalidate(myFeesProvider),
              ),
              data: (f) {
                final dues = f.accounts.map((a) => a.nextDue).nonNulls.toList()
                  ..sort((x, y) => x.dueDate.compareTo(y.dueDate));
                final next = dues.isEmpty ? null : dues.first;
                final overdue = f.accounts.fold<int>(0, (s, a) => s + a.overdueCount);
                return HeroCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('Baaki fees', style: TextStyle(color: Colors.white70)),
                      const SizedBox(height: 4),
                      MoneyText(f.totalBalance, size: 30, onDark: true, weight: FontWeight.w700),
                      const SizedBox(height: 12),
                      if (next != null)
                        Text(
                          'Agli EMI: ${DateFormat('d MMM').format(next.dueDate)}',
                          style: const TextStyle(color: Colors.white),
                        ),
                      if (overdue > 0)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Text(
                            '$overdue EMI overdue',
                            style: const TextStyle(color: SwColors.goldDark, fontWeight: FontWeight.w600),
                          ),
                        ),
                    ],
                  ),
                );
              },
            ),
            const SizedBox(height: 16),
            Card(
              child: ListTile(
                leading: const Icon(Icons.receipt_long_outlined, color: SwColors.indigo),
                title: const Text('Fees aur EMI'),
                subtitle: const Text('Schedule, payments, receipts'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => context.push('/fees'),
              ),
            ),
            const SizedBox(height: 8),
            const Card(
              child: ListTile(
                leading: Icon(Icons.menu_book_outlined, color: SwColors.muted),
                title: Text('Courses aur material'),
                subtitle: Text('Jald aa raha hai'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
