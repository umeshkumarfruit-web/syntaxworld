import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../core/utils/money.dart';
import '../../../shared/widgets/widgets.dart';
import '../../attendance/data/attendance_repository.dart';
import '../../batches/data/batches_repository.dart';
import '../../batches/domain/batch.dart';
import '../../notifications/data/notifications_repository.dart';
import '../../profile/data/profile_repository.dart';
import '../../profile/domain/profile.dart';
import '../../profile/presentation/avatar.dart';
import '../../student_fees/data/fees_repository.dart';

/// Refreshes everything the dashboard shows
Future<void> refreshDashboard(WidgetRef ref) async {
  ref
    ..invalidate(myProfileProvider)
    ..invalidate(myBatchesProvider)
    ..invalidate(holidaysProvider)
    ..invalidate(myAttendanceProvider)
    ..invalidate(myFeesProvider)
    ..invalidate(recentAnnouncementsProvider)
    ..invalidate(unreadCountProvider);
  try {
    await ref.read(myProfileProvider.future);
  } catch (_) {
    // the screen shows the error state
  }
}

class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final profile = ref.watch(myProfileProvider);
    return Scaffold(
      body: RefreshIndicator(
        onRefresh: () => refreshDashboard(ref),
        child: profile.when(
          skipLoadingOnRefresh: true,
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) {
            final err = ApiError.from(e);
            return ListView(
              children: [
                const SafeArea(child: SizedBox(height: 24)),
                if (err.isNotFound)
                  const _PendingProfile()
                else
                  EmptyState(
                    message: err.friendly,
                    icon: err.isNetwork ? Icons.wifi_off : Icons.error_outline,
                    onRetry: () => ref.invalidate(myProfileProvider),
                  ),
              ],
            );
          },
          data: (p) => _Dashboard(profile: p),
        ),
      ),
    );
  }
}

/// Account exists but the institute has not created the student profile yet
class _PendingProfile extends StatelessWidget {
  const _PendingProfile();

  @override
  Widget build(BuildContext context) {
    return const Padding(
      padding: EdgeInsets.all(16),
      child: HeroCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.hourglass_top, color: SwColors.goldDark, size: 32),
            SizedBox(height: 12),
            Text('Admission pending', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
            SizedBox(height: 6),
            Text(
              'Your account is ready, but your student profile has not been created yet. '
              'Please visit your branch office to complete admission. Your Student ID will appear here.',
              style: TextStyle(color: Colors.white70, height: 1.4),
            ),
          ],
        ),
      ),
    );
  }
}

class _Dashboard extends ConsumerWidget {
  const _Dashboard({required this.profile});

  final StudentProfile profile;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final unread = ref.watch(unreadCountProvider).value ?? 0;
    return ListView(
      padding: EdgeInsets.fromLTRB(16, MediaQuery.paddingOf(context).top + 12, 16, 24),
      children: [
        // ---------------- header
        Row(
          children: [
            StudentAvatar(profile: profile, radius: 24),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Hello, ${profile.fullName.split(' ').first}',
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
                  ),
                  Text(
                    profile.homeBranch.name,
                    style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 13),
                  ),
                ],
              ),
            ),
            IconButton(
              tooltip: unread > 0 ? '$unread unread notifications' : 'Notifications',
              onPressed: () => context.push('/notifications'),
              icon: Badge(
                isLabelVisible: unread > 0,
                label: Text('$unread'),
                child: const Icon(Icons.notifications_outlined),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        HeroCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Student ID', style: TextStyle(color: Colors.white60, fontSize: 12)),
              const SizedBox(height: 2),
              SelectableText(
                profile.studentCode,
                style: const TextStyle(
                  color: SwColors.goldDark,
                  fontSize: 22,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 0.5,
                ),
              ),
              const SizedBox(height: 14),
              _BatchSummary(profile: profile),
            ],
          ),
        ),
        if (!profile.isEnrolled) ...[
          const SizedBox(height: 16),
          PaddedCard(
            onTap: () => context.go('/courses'),
            child: const Row(
              children: [
                Icon(Icons.school_outlined, color: SwColors.indigo),
                SizedBox(width: 12),
                Expanded(child: Text('You are not enrolled in a course yet. Browse courses and request admission.')),
                Icon(Icons.chevron_right),
              ],
            ),
          ),
        ],
        const _TodaySection(),
        const SectionHeader('Overview'),
        const _StatsGrid(),
        const _FeeSummary(),
        const _Announcements(),
        const SectionHeader('Quick actions'),
        const _QuickActions(),
      ],
    );
  }
}

class _BatchSummary extends ConsumerWidget {
  const _BatchSummary({required this.profile});

  final StudentProfile profile;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!profile.isEnrolled) {
      return const Text('No active batch', style: TextStyle(color: Colors.white70));
    }
    final batches = ref.watch(myBatchesProvider);
    return batches.when(
      loading: () => const LinearProgressIndicator(color: SwColors.goldDark, backgroundColor: Colors.white12),
      error: (e, _) => Text(ApiError.from(e).friendly, style: const TextStyle(color: Colors.white70)),
      data: (list) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final b in list) ...[
            Text(
              b.courses.map((c) => c.name).join(', '),
              style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15),
            ),
            const SizedBox(height: 2),
            Text(
              '${b.name} · ${b.trainers.isEmpty ? 'Trainer not assigned yet' : b.trainers.join(', ')}',
              style: const TextStyle(color: Colors.white70, fontSize: 13),
            ),
            const SizedBox(height: 6),
          ],
        ],
      ),
    );
  }
}

class _TodaySection extends ConsumerWidget {
  const _TodaySection();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final slots = ref.watch(timetableProvider);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionHeader('Today\'s classes', action: 'Timetable', onAction: () => context.push('/timetable')),
        AsyncView(
          value: slots,
          onRetry: () => ref.invalidate(timetableProvider),
          loading: const LinearProgressIndicator(),
          data: (all) {
            final now = DateTime.now();
            final today = all.where((s) => Dates.ymd(s.day) == Dates.ymd(now)).toList();
            final next = nextClass(all, now);
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (today.isEmpty)
                  PaddedCard(
                    child: Text(
                      all.isEmpty ? 'No classes scheduled.' : 'No class today.',
                      style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant),
                    ),
                  )
                else
                  for (final s in today) ...[_SlotTile(slot: s), const SizedBox(height: 8)],
                if (next != null && Dates.ymd(next.day) != Dates.ymd(now)) ...[
                  const SizedBox(height: 8),
                  PaddedCard(
                    child: Row(
                      children: [
                        const Icon(Icons.upcoming_outlined, color: SwColors.indigo),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            'Next class: ${Dates.weekday(next.day)}, ${Dates.hm(next.start)} · ${next.batch.name}',
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            );
          },
        ),
      ],
    );
  }
}

class _SlotTile extends StatelessWidget {
  const _SlotTile({required this.slot});

  final ClassSlot slot;

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final live = !slot.cancelled && now.isAfter(slot.startsAt) && now.isBefore(slot.endsAt);
    final done = now.isAfter(slot.endsAt);
    return PaddedCard(
      child: Row(
        children: [
          Container(
            width: 4,
            height: 40,
            decoration: BoxDecoration(
              color: slot.cancelled ? SwColors.danger : (live ? SwColors.success : SwColors.indigo),
              borderRadius: BorderRadius.circular(4),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(slot.batch.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                Text(
                  slot.cancelled
                      ? 'Holiday: ${slot.holiday!.title}'
                      : '${Dates.hm(slot.start)} – ${Dates.hm(slot.end)}',
                  style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant),
                ),
              ],
            ),
          ),
          if (slot.cancelled)
            const StatusChip('cancelled')
          else if (live)
            const StatusChip('running')
          else if (done)
            const StatusChip('completed'),
        ],
      ),
    );
  }
}

class _StatsGrid extends ConsumerWidget {
  const _StatsGrid();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final att = ref.watch(myAttendanceProvider);
    final fees = ref.watch(myFeesProvider);
    final batches = ref.watch(myBatchesProvider);
    final unread = ref.watch(unreadCountProvider);
    String pending(AsyncValue v) => v.isLoading ? '…' : '—';
    final pct = att.value?.overall.pct;
    return GridView.count(
      padding: EdgeInsets.zero,
      crossAxisCount: MediaQuery.sizeOf(context).width > 600 ? 4 : 2,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 10,
      crossAxisSpacing: 10,
      childAspectRatio: 1.25,
      children: [
        StatTile(
          icon: Icons.event_available_outlined,
          label: 'Attendance',
          value: Text(
            att.hasValue
                ? (pct == null ? 'Not started' : '${pct.toStringAsFixed(pct % 1 == 0 ? 0 : 1)}%')
                : pending(att),
          ),
          sub: att.value == null || !att.value!.overall.started ? null : '${att.value!.overall.total} classes recorded',
          color: SwColors.success,
          onTap: () => context.go('/attendance'),
        ),
        StatTile(
          icon: Icons.account_balance_wallet_outlined,
          label: 'Fees pending',
          value: fees.hasValue
              ? (fees.value!.accounts.isEmpty
                    ? const Text('No fees')
                    : MoneyText(fees.value!.totalBalance, size: 18, weight: FontWeight.w700))
              : Text(pending(fees)),
          sub: fees.value?.nextDue == null
              ? null
              : 'Next due ${Dates.day(Dates.ymd(fees.value!.nextDue!.inst.dueDate))}',
          color: SwColors.goldText,
          onTap: () => context.push('/fees'),
        ),
        StatTile(
          icon: Icons.menu_book_outlined,
          label: 'My courses',
          value: Text(
            batches.hasValue
                ? '${{for (final b in batches.value!) ...b.courses.map((c) => c.id)}.length}'
                : pending(batches),
          ),
          sub: 'Learning materials',
          onTap: () => context.go('/learning'),
        ),
        StatTile(
          icon: Icons.notifications_outlined,
          label: 'Notifications',
          value: Text(unread.hasValue ? '${unread.value}' : pending(unread)),
          sub: 'Unread',
          color: SwColors.warning,
          onTap: () => context.push('/notifications'),
        ),
      ],
    );
  }
}

class _FeeSummary extends ConsumerWidget {
  const _FeeSummary();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final fees = ref.watch(myFeesProvider).value;
    if (fees == null || fees.accounts.isEmpty) return const SizedBox.shrink();
    final next = fees.nextDue;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionHeader('Fee status', action: 'View all', onAction: () => context.push('/fees')),
        PaddedCard(
          onTap: () => context.push('/fees'),
          child: Column(
            children: [
              InfoRow(
                'Total payable',
                null,
                trailing: Align(
                  alignment: Alignment.centerRight,
                  child: MoneyText(paiseToAmount(fees.totalPayablePaise)),
                ),
              ),
              InfoRow(
                'Paid',
                null,
                trailing: Align(alignment: Alignment.centerRight, child: MoneyText(paiseToAmount(fees.totalPaidPaise))),
              ),
              InfoRow(
                'Pending',
                null,
                trailing: Align(
                  alignment: Alignment.centerRight,
                  child: MoneyText(fees.totalBalance, weight: FontWeight.w700),
                ),
              ),
              if (next != null) ...[
                const Divider(height: 20),
                InfoRow(
                  'Next installment',
                  null,
                  trailing: Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      MoneyText(next.inst.remaining),
                      Text(
                        'Due ${Dates.day(Dates.ymd(next.inst.dueDate))}',
                        style: TextStyle(
                          fontSize: 12,
                          color: next.inst.status == 'overdue'
                              ? SwColors.danger
                              : Theme.of(context).colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

class _Announcements extends ConsumerWidget {
  const _Announcements();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final list = ref.watch(recentAnnouncementsProvider);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionHeader('Announcements', action: 'View all', onAction: () => context.push('/announcements')),
        AsyncView(
          value: list,
          onRetry: () => ref.invalidate(recentAnnouncementsProvider),
          loading: const LinearProgressIndicator(),
          data: (items) => items.isEmpty
              ? PaddedCard(
                  child: Text(
                    'No announcements right now.',
                    style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant),
                  ),
                )
              : PaddedCard(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                  child: Column(
                    children: [
                      for (final (i, a) in items.indexed) ...[
                        if (i > 0) const Divider(height: 1),
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          leading: const Icon(Icons.campaign_outlined, color: SwColors.indigo),
                          title: Text(a.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                          subtitle: Text('${a.audienceLabel} · ${Dates.relative(a.publishAt)}'),
                          onTap: () => context.push('/announcements'),
                        ),
                      ],
                    ],
                  ),
                ),
        ),
      ],
    );
  }
}

class _QuickActions extends StatelessWidget {
  const _QuickActions();

  @override
  Widget build(BuildContext context) {
    final actions = [
      (Icons.receipt_long_outlined, 'Fees', '/fees'),
      (Icons.calendar_month_outlined, 'Timetable', '/timetable'),
      (Icons.groups_outlined, 'My batch', '/my-batch'),
      (Icons.assignment_outlined, 'Admissions', '/admission-requests'),
      (Icons.campaign_outlined, 'Notices', '/announcements'),
      (Icons.support_agent_outlined, 'Help', '/support'),
    ];
    return GridView.count(
      padding: EdgeInsets.zero,
      crossAxisCount: 3,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 10,
      crossAxisSpacing: 10,
      childAspectRatio: 1.15,
      children: [
        for (final (icon, label, path) in actions)
          PaddedCard(
            padding: const EdgeInsets.all(8),
            onTap: () => context.push(path),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(icon, color: Theme.of(context).colorScheme.primary),
                const SizedBox(height: 6),
                Text(
                  label,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w500),
                ),
              ],
            ),
          ),
      ],
    );
  }
}
