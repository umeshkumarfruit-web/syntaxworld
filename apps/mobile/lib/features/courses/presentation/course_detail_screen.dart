import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../shared/widgets/widgets.dart';
import '../../batches/data/batches_repository.dart';
import '../../profile/data/profile_repository.dart';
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
                          child: Text('${i + 1}', style: const TextStyle(fontSize: 12, color: SwColors.indigo)),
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
                for (final b in a.batches) ...[_BatchTile(b), const SizedBox(height: 8)],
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
              else if (pending != null)
                PaddedCard(
                  onTap: () => context.push('/admission-requests'),
                  child: Row(
                    children: [
                      const Icon(Icons.hourglass_top, color: SwColors.warning),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          'Admission request sent on ${Dates.day(pending.createdAt.toIso8601String())}. '
                          'Your branch will confirm it.',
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

class _BatchTile extends StatelessWidget {
  const _BatchTile(this.b);

  final OpenBatch b;

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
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
