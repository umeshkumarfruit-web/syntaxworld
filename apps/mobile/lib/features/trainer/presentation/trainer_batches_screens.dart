import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/utils/dates.dart';
import '../../../l10n/strings.dart';
import '../../../shared/widgets/widgets.dart';
import '../../batches/domain/batch.dart';
import '../data/trainer_repository.dart';
import '../domain/trainer_models.dart';

/// My Batches tab: only batches assigned to this trainer (backend scoped)
class TrainerBatchesScreen extends ConsumerWidget {
  const TrainerBatchesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final summary = ref.watch(trainerSummaryProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text(S.navBatches),
        actions: [
          IconButton(
            tooltip: S.myStudents,
            onPressed: () => context.push('/t/students'),
            icon: const Icon(Icons.school_outlined),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(trainerSummaryProvider.future),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(
              value: summary,
              onRetry: () => ref.invalidate(trainerSummaryProvider),
              data: (s) => s.batches.isEmpty
                  ? const EmptyState(message: S.noBatches, hint: S.notAssignedHint, icon: Icons.groups_outlined)
                  : Column(
                      children: [
                        for (final b in s.batches) ...[_BatchCard(b), const SizedBox(height: 12)],
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

class _BatchCard extends StatelessWidget {
  const _BatchCard(this.tb);

  final TrainerBatch tb;

  @override
  Widget build(BuildContext context) {
    final b = tb.batch;
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return PaddedCard(
      onTap: () => context.push('/t/batches/${b.id}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(b.name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
              ),
              StatusChip(b.status),
            ],
          ),
          Text('${b.code} · ${b.courses.map((c) => c.name).join(', ')}', style: TextStyle(color: muted)),
          const SizedBox(height: 10),
          Wrap(
            spacing: 16,
            runSpacing: 6,
            children: [
              _Meta(Icons.groups_outlined, S.studentsCount(tb.studentCount)),
              _Meta(Icons.calendar_view_week_outlined, b.schedule?.daysLabel ?? S.notScheduled),
              if (b.schedule != null) _Meta(Icons.schedule, b.schedule!.timeLabel),
              _Meta(Icons.apartment_outlined, b.branch.name),
            ],
          ),
        ],
      ),
    );
  }
}

class _Meta extends StatelessWidget {
  const _Meta(this.icon, this.text);

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Icon(icon, size: 16, color: SwColors.indigo),
      const SizedBox(width: 4),
      Text(text, style: const TextStyle(fontSize: 13)),
    ],
  );
}

/// Batch detail: info + student roster (names and Student IDs only)
class TrainerBatchDetailScreen extends ConsumerWidget {
  const TrainerBatchDetailScreen({super.key, required this.batchId});

  final String batchId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final summary = ref.watch(trainerSummaryProvider);
    final tb = summary.value?.batches.where((x) => x.batch.id == batchId).firstOrNull;
    final roster = ref.watch(rosterProvider(batchId));
    return Scaffold(
      appBar: AppBar(title: Text(tb?.batch.name ?? S.batchDetails)),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(trainerSummaryProvider);
          ref.invalidate(rosterProvider(batchId));
          await ref.read(rosterProvider(batchId).future);
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (summary.isLoading && tb == null) const LinearProgressIndicator(),
            if (!summary.isLoading && tb == null)
              const EmptyState(message: S.noBatches, hint: S.notAssignedHint, icon: Icons.lock_outline),
            if (tb != null) ...[
              _BatchInfo(tb.batch),
              const SizedBox(height: 12),
              if (tb.today.isClassDay)
                tb.today.marked
                    ? OutlinedButton.icon(
                        onPressed: () => context.push('/t/attendance/session/${tb.today.sessionId}'),
                        icon: const Icon(Icons.fact_check_outlined),
                        label: const Text(S.attendanceMarked),
                      )
                    : AppButton(
                        label: S.markAttendance,
                        icon: Icons.how_to_reg_outlined,
                        onPressed: () => context.push('/t/attendance/mark/$batchId'),
                      ),
              SectionHeader(
                '${S.students} (${tb.studentCount})',
                action: S.history,
                onAction: () => context.push('/t/attendance/history?batchId=$batchId'),
              ),
            ],
            AsyncView(
              value: roster,
              onRetry: () => ref.invalidate(rosterProvider(batchId)),
              data: (list) => list.isEmpty
                  ? const EmptyState(message: S.noStudentsInBatch, icon: Icons.person_off_outlined)
                  : PaddedCard(
                      padding: EdgeInsets.zero,
                      child: Column(
                        children: [
                          for (final s in list)
                            ListTile(
                              leading: CircleAvatar(
                                backgroundColor: SwColors.indigo.withValues(alpha: 0.12),
                                child: Text(
                                  s.fullName.isEmpty ? '?' : s.fullName[0].toUpperCase(),
                                  style: const TextStyle(color: SwColors.indigo, fontWeight: FontWeight.w700),
                                ),
                              ),
                              title: Text(s.fullName),
                              subtitle: Text(s.studentCode),
                              trailing: const Icon(Icons.chevron_right),
                              onTap: () => context.push('/t/students/${s.id}'),
                            ),
                        ],
                      ),
                    ),
            ),
            const SizedBox(height: 8),
            Text(
              S.privacyNote,
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
            ),
          ],
        ),
      ),
    );
  }
}

class _BatchInfo extends StatelessWidget {
  const _BatchInfo(this.b);

  final Batch b;

  @override
  Widget build(BuildContext context) {
    final s = b.schedule;
    return PaddedCard(
      child: Column(
        children: [
          Row(
            children: [
              Expanded(
                child: Text(b.code, style: const TextStyle(fontWeight: FontWeight.w600)),
              ),
              StatusChip(b.status),
            ],
          ),
          const Divider(height: 20),
          InfoRow(S.course, b.courses.map((c) => c.name).join(', '), icon: Icons.menu_book_outlined),
          InfoRow(S.branch, b.branch.name, icon: Icons.apartment_outlined),
          InfoRow(S.startDate, Dates.day(b.startDate), icon: Icons.event_outlined),
          InfoRow(S.endDate, b.endDate == null ? S.notFixed : Dates.day(b.endDate)),
          InfoRow(S.classDays, s?.daysLabel ?? S.notScheduled, icon: Icons.calendar_view_week_outlined),
          InfoRow(S.classTiming, s?.timeLabel ?? S.notScheduled, icon: Icons.schedule),
          const InfoRow(S.classroom, S.notRecorded, icon: Icons.meeting_room_outlined),
        ],
      ),
    );
  }
}
