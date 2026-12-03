import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/utils/dates.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/batches_repository.dart';
import '../domain/batch.dart';

/// Only the student's own batches (backend scoped)
class MyBatchScreen extends ConsumerWidget {
  const MyBatchScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final batches = ref.watch(myBatchesProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('My batch')),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(myBatchesProvider.future),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(
              value: batches,
              onRetry: () => ref.invalidate(myBatchesProvider),
              data: (list) => list.isEmpty
                  ? const EmptyState(
                      message: 'No active batch',
                      hint: 'Your batch appears here after your admission is confirmed.',
                      icon: Icons.groups_outlined,
                    )
                  : Column(
                      children: [
                        for (final b in list) ...[_BatchCard(b), const SizedBox(height: 12)],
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
  const _BatchCard(this.b);

  final Batch b;

  @override
  Widget build(BuildContext context) {
    final s = b.schedule;
    return PaddedCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(b.name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              ),
              StatusChip(b.status),
            ],
          ),
          Text(b.code, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
          const Divider(height: 24),
          InfoRow('Course', b.courses.map((c) => c.name).join(', '), icon: Icons.menu_book_outlined),
          InfoRow('Branch', b.branch.name, icon: Icons.apartment_outlined),
          InfoRow(
            'Trainer',
            b.trainers.isEmpty ? 'Not assigned yet' : b.trainers.join(', '),
            icon: Icons.person_outline,
          ),
          InfoRow('Start date', Dates.day(b.startDate), icon: Icons.event_outlined),
          InfoRow('End date', b.endDate == null ? 'Not fixed yet' : Dates.day(b.endDate)),
          InfoRow('Class days', s?.daysLabel ?? 'Not scheduled yet', icon: Icons.calendar_view_week_outlined),
          InfoRow('Class timing', s?.timeLabel ?? 'Not scheduled yet', icon: Icons.schedule),
          const InfoRow('Classroom', 'Not recorded', icon: Icons.meeting_room_outlined),
        ],
      ),
    );
  }
}

class TimetableScreen extends ConsumerWidget {
  const TimetableScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final slots = ref.watch(timetableProvider);
    final batches = ref.watch(myBatchesProvider).value ?? const [];
    return Scaffold(
      appBar: AppBar(title: const Text('Timetable')),
      body: RefreshIndicator(
        onRefresh: () async {
          ref
            ..invalidate(myBatchesProvider)
            ..invalidate(holidaysProvider);
          await ref.read(timetableProvider.future);
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (batches.isNotEmpty) ...[
              const SectionHeader('Weekly timetable'),
              PaddedCard(
                child: Column(
                  children: [
                    for (final d in weekdayNames.keys)
                      for (final b in batches.where((b) => b.schedule?.days.contains(d) ?? false))
                        InfoRow(weekdayNames[d]!, '${b.schedule!.timeLabel} · ${b.name}'),
                    if (!batches.any((b) => b.schedule != null)) const Text('Class timings have not been set yet.'),
                  ],
                ),
              ),
            ],
            const SectionHeader('Next 14 days'),
            AsyncView(
              value: slots,
              onRetry: () => ref.invalidate(timetableProvider),
              data: (list) {
                if (list.isEmpty) {
                  return const EmptyState(
                    message: 'No upcoming classes',
                    hint: 'Classes appear here when you are enrolled in a live batch.',
                    icon: Icons.event_busy_outlined,
                  );
                }
                String? lastDay;
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (final s in list) ...[
                      if (lastDay != (lastDay = Dates.ymd(s.day)))
                        Padding(
                          padding: const EdgeInsets.only(top: 10, bottom: 6),
                          child: Text(
                            Dates.ymd(s.day) == Dates.ymd(DateTime.now())
                                ? 'Today · ${Dates.weekday(s.day)}'
                                : Dates.weekday(s.day),
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                        ),
                      PaddedCard(
                        child: Row(
                          children: [
                            Icon(
                              s.cancelled ? Icons.event_busy : Icons.class_outlined,
                              color: s.cancelled ? SwColors.danger : SwColors.indigo,
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(s.batch.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                                  Text(
                                    s.cancelled
                                        ? 'No class: ${s.holiday!.title}'
                                        : '${Dates.hm(s.start)} – ${Dates.hm(s.end)}'
                                              '${s.batch.trainers.isEmpty ? '' : ' · ${s.batch.trainers.join(', ')}'}',
                                    style: TextStyle(
                                      fontSize: 13,
                                      color: Theme.of(context).colorScheme.onSurfaceVariant,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            if (s.cancelled) const StatusChip('cancelled'),
                          ],
                        ),
                      ),
                      const SizedBox(height: 8),
                    ],
                  ],
                );
              },
            ),
            const SizedBox(height: 8),
            Text(
              'Built from your batch schedule and the holiday list. Last-minute changes are announced under Notices.',
              style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
            ),
          ],
        ),
      ),
    );
  }
}
