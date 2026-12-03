import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/utils/dates.dart';
import '../../../l10n/strings.dart';
import '../../../shared/widgets/widgets.dart';
import '../../notifications/data/notifications_repository.dart';
import '../data/trainer_repository.dart';
import '../domain/trainer_models.dart';
import 'my_day_card.dart';
import 'staff_avatar.dart';
import '../../../app/theme/brand.dart';
import '../../onboarding/presentation/splash_screen.dart';

Future<void> refreshTrainerDashboard(WidgetRef ref) async {
  ref
    ..invalidate(staffProfileProvider)
    ..invalidate(myDayProvider)
    ..invalidate(unreadCountProvider)
    ..invalidate(recentAnnouncementsProvider);
  ref.invalidate(trainerSummaryProvider);
  await ref.read(trainerSummaryProvider.future);
}

class TrainerDashboardScreen extends ConsumerWidget {
  const TrainerDashboardScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final profile = ref.watch(staffProfileProvider);
    final summary = ref.watch(trainerSummaryProvider);
    final unread = ref.watch(unreadCountProvider).value ?? 0;
    final p = profile.value;
    return Scaffold(
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () => refreshTrainerDashboard(ref),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              const Row(
                children: [
                  BrandMark(size: 34),
                  SizedBox(width: 10),
                  Expanded(
                    child: BrandName(style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  if (p != null) StaffAvatar(profile: p, radius: 24) else const CircleAvatar(radius: 24),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          S.hello(p?.fullName.split(' ').first ?? ''),
                          style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
                        ),
                        if (p != null && p.branches.isNotEmpty)
                          Text(
                            p.branches.map((b) => b.name).join(', '),
                            style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant),
                          ),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: S.notifications,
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
              if (profile.hasError)
                EmptyState(message: S.profileLoadFailed, onRetry: () => ref.invalidate(staffProfileProvider)),
              if (p != null)
                HeroCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(S.employeeId, style: TextStyle(color: Colors.white70, fontSize: 12)),
                      const SizedBox(height: 2),
                      SelectableText(
                        p.employeeCode,
                        style: const TextStyle(
                          color: SwColors.goldDark,
                          fontSize: 22,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 0.5,
                        ),
                      ),
                      const SizedBox(height: 10),
                      Text(
                        p.courses.isEmpty ? S.notAssigned : p.courses.map((c) => c.name).join(', '),
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      if (p.batches.isNotEmpty)
                        Text(
                          p.batches.map((b) => b.name).join(' · '),
                          style: const TextStyle(color: Colors.white70, fontSize: 13),
                        ),
                    ],
                  ),
                ),
              const SizedBox(height: 12),
              const MyDayCard(),
              AsyncView(
                value: summary,
                onRetry: () => ref.invalidate(trainerSummaryProvider),
                data: (s) => _SummaryBody(s),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SummaryBody extends ConsumerWidget {
  const _SummaryBody(this.s);

  final TrainerSummary s;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final notices = ref.watch(recentAnnouncementsProvider).value ?? const [];
    final today = s.classesToday;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionHeader(S.todaysClasses, action: S.timetable, onAction: () => context.push('/t/timetable')),
        if (s.batches.isEmpty)
          const EmptyState(message: S.notAssigned, hint: S.notAssignedHint, icon: Icons.groups_outlined)
        else if (today.isEmpty)
          PaddedCard(
            child: Text(S.noClassesToday, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
          )
        else
          for (final b in today) ...[TodayClassTile(b), const SizedBox(height: 8)],
        const SectionHeader(S.overview),
        GridView.count(
          padding: EdgeInsets.zero,
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 1.2,
          children: [
            StatTile(
              icon: Icons.groups_outlined,
              label: S.assignedBatches,
              value: Text('${s.totalBatches}'),
              color: SwColors.indigo,
              onTap: () => context.go('/t/batches'),
            ),
            StatTile(
              icon: Icons.school_outlined,
              label: S.assignedStudents,
              value: Text('${s.totalStudents}'),
              color: SwColors.success,
              onTap: () => context.push('/t/students'),
            ),
            StatTile(
              icon: Icons.pending_actions_outlined,
              label: S.pendingAttendance,
              value: Text('${s.pendingAttendance}'),
              color: s.pendingAttendance > 0 ? SwColors.warning : SwColors.success,
              onTap: () => context.go('/t/attendance'),
            ),
            StatTile(
              icon: Icons.fact_check_outlined,
              label: S.sessionsThisMonth,
              value: Text('${s.sessionsThisMonth}'),
              color: SwColors.goldDark,
              onTap: () => context.go('/t/attendance'),
            ),
          ],
        ),
        if (notices.isNotEmpty) ...[
          SectionHeader(S.notices, action: S.viewAll, onAction: () => context.push('/announcements')),
          for (final a in notices.take(2))
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: PaddedCard(
                child: Row(
                  children: [
                    Icon(Icons.campaign_outlined, color: SwColors.indigo),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(a.title, style: const TextStyle(fontWeight: FontWeight.w600)),
                          Text(
                            '${a.audienceLabel} · ${Dates.relative(a.publishAt)}',
                            style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
        const SectionHeader(S.quickActions),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final (icon, label, path) in const [
              (Icons.school_outlined, S.myStudents, '/t/students'),
              (Icons.calendar_month_outlined, S.timetable, '/t/timetable'),
              (Icons.campaign_outlined, S.notices, '/announcements'),
              (Icons.support_agent_outlined, S.help, '/t/help'),
            ])
              ActionChip(avatar: Icon(icon, size: 18), label: Text(label), onPressed: () => context.push(path)),
          ],
        ),
      ],
    );
  }
}

/// One of today's classes with its attendance state
class TodayClassTile extends StatelessWidget {
  const TodayClassTile(this.b, {super.key});

  final TrainerBatch b;

  @override
  Widget build(BuildContext context) {
    final t = b.today;
    final s = b.batch.schedule;
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return PaddedCard(
      child: Row(
        children: [
          Container(width: 4, height: 44, color: t.holiday != null ? SwColors.danger : SwColors.indigo),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(b.batch.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                Text(
                  t.holiday != null
                      ? '${S.holidayToday}: ${t.holiday}'
                      : [
                          if (s != null) s.timeLabel,
                          S.studentsCount(b.studentCount),
                          if (t.counts != null)
                            '${t.counts!.present + t.counts!.late}/${t.counts!.total} ${S.present.toLowerCase()}',
                        ].join(' · '),
                  style: TextStyle(fontSize: 13, color: muted),
                ),
              ],
            ),
          ),
          if (t.holiday != null)
            const StatusChip('cancelled')
          else if (t.marked)
            TextButton(
              onPressed: () => context.push('/t/attendance/session/${t.sessionId}'),
              child: const Text(S.viewAttendance),
            )
          else
            FilledButton(
              onPressed: () => context.push('/t/attendance/mark/${b.batch.id}'),
              child: const Text(S.markAttendance),
            ),
        ],
      ),
    );
  }
}
