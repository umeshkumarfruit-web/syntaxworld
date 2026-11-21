import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../shared/widgets/widgets.dart';
import '../../profile/data/profile_repository.dart';
import '../data/courses_repository.dart';
import '../domain/course.dart';

class AdmissionRequestsScreen extends ConsumerWidget {
  const AdmissionRequestsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final list = ref.watch(admissionRequestsProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('My admission requests')),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(admissionRequestsProvider.future),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(
              value: list,
              onRetry: () => ref.invalidate(admissionRequestsProvider),
              data: (items) => items.isEmpty
                  ? const EmptyState(
                      message: 'No admission requests yet',
                      hint: 'Open a course and tap "Request admission". Offline admissions done at the branch appear on your Home screen.',
                      icon: Icons.assignment_outlined,
                    )
                  : Column(
                      children: [
                        for (final r in items) ...[_RequestCard(r), const SizedBox(height: 10)],
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

class _RequestCard extends ConsumerWidget {
  const _RequestCard(this.r);

  final AdmissionRequest r;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return PaddedCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(r.courseTitle, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15)),
              ),
              StatusChip(r.status),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            'Requested ${Dates.dateTime(r.createdAt)} · ${r.branch.name}',
            style: TextStyle(color: muted, fontSize: 13),
          ),
          if (r.batch != null) Text('Batch: ${r.batch!.name}', style: TextStyle(color: muted, fontSize: 13)),
          if (r.note != null) Text('Your note: ${r.note}', style: TextStyle(color: muted, fontSize: 13)),
          if (r.status == 'approved') ...[
            const SizedBox(height: 8),
            const Text('Admission confirmed. Your batch and fees are now on the Home screen.'),
          ],
          if (r.status == 'rejected' && r.decisionNote != null) ...[
            const SizedBox(height: 8),
            Text('Reason: ${r.decisionNote}'),
          ],
          if (r.pending)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: () async {
                  final ok = await showDialog<bool>(
                    context: context,
                    builder: (d) => AlertDialog(
                      title: const Text('Cancel request?'),
                      content: Text('Your admission request for ${r.courseTitle} will be withdrawn.'),
                      actions: [
                        TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Keep')),
                        TextButton(onPressed: () => Navigator.pop(d, true), child: const Text('Cancel request')),
                      ],
                    ),
                  );
                  if (ok != true) return;
                  try {
                    await ref.read(coursesRepositoryProvider).cancelRequest(r.id);
                    ref.invalidate(admissionRequestsProvider);
                  } catch (e) {
                    if (context.mounted) showSnack(context, ApiError.from(e).friendly, error: true);
                  }
                },
                child: const Text('Cancel request'),
              ),
            ),
          if (r.status == 'approved')
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: () => ref.invalidate(myProfileProvider),
                child: const Text('Refresh my profile'),
              ),
            ),
        ],
      ),
    );
  }
}
