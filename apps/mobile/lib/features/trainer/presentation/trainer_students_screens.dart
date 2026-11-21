import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/api/api_x.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../l10n/strings.dart';
import '../../../shared/widgets/widgets.dart';
import '../../attendance/domain/attendance.dart';
import '../../attendance/presentation/attendance_screen.dart' show pctLabel;
import '../data/trainer_repository.dart';
import '../domain/trainer_models.dart';

/// My students: search + batch filter, paged ("Load more"). Backend returns only assigned students.
class TrainerStudentsScreen extends ConsumerStatefulWidget {
  const TrainerStudentsScreen({super.key, this.batchId});

  final String? batchId;

  @override
  ConsumerState<TrainerStudentsScreen> createState() => _TrainerStudentsScreenState();
}

class _TrainerStudentsScreenState extends ConsumerState<TrainerStudentsScreen> {
  final _items = <StudentBrief>[];
  Paged<StudentBrief>? _last;
  late String? _batchId = widget.batchId;
  String _search = '';
  bool _loading = true;
  String? _error;
  Timer? _debounce;
  int _gen = 0;

  @override
  void initState() {
    super.initState();
    _load(reset: true);
  }

  @override
  void dispose() {
    _debounce?.cancel();
    super.dispose();
  }

  Future<void> _load({bool reset = false}) async {
    final gen = ++_gen;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await ref
          .read(trainerRepositoryProvider)
          .students(page: reset ? 1 : (_last?.page ?? 0) + 1, search: _search, batchId: _batchId);
      if (gen != _gen || !mounted) return; // a newer search started
      setState(() {
        if (reset) _items.clear();
        _items.addAll(page.items);
        _last = page;
      });
    } catch (e) {
      if (gen == _gen && mounted) setState(() => _error = ApiError.from(e).friendly);
    } finally {
      if (gen == _gen && mounted) setState(() => _loading = false);
    }
  }

  void _onSearch(String v) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 400), () {
      _search = v;
      _load(reset: true);
    });
  }

  @override
  Widget build(BuildContext context) {
    final batches = ref.watch(trainerSummaryProvider).value?.batches ?? const [];
    return Scaffold(
      appBar: AppBar(title: const Text(S.myStudents)),
      body: RefreshIndicator(
        onRefresh: () => _load(reset: true),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextField(
              onChanged: _onSearch,
              textInputAction: TextInputAction.search,
              decoration: const InputDecoration(hintText: S.searchStudents, prefixIcon: Icon(Icons.search)),
            ),
            if (batches.length > 1) ...[
              const SizedBox(height: 10),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    ChoiceChip(
                      label: const Text(S.allBatches),
                      selected: _batchId == null,
                      onSelected: (_) {
                        _batchId = null;
                        _load(reset: true);
                      },
                    ),
                    for (final b in batches) ...[
                      const SizedBox(width: 8),
                      ChoiceChip(
                        label: Text(b.batch.name),
                        selected: _batchId == b.batch.id,
                        onSelected: (_) {
                          _batchId = b.batch.id;
                          _load(reset: true);
                        },
                      ),
                    ],
                  ],
                ),
              ),
            ],
            const SizedBox(height: 12),
            if (_error != null && _items.isEmpty)
              EmptyState(message: _error!, icon: Icons.wifi_off, onRetry: () => _load(reset: true))
            else if (!_loading && _items.isEmpty)
              const EmptyState(message: S.noStudentsFound, icon: Icons.person_search_outlined),
            for (final s in _items)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: PaddedCard(
                  padding: EdgeInsets.zero,
                  child: ListTile(
                    leading: CircleAvatar(
                      backgroundColor: SwColors.indigo.withValues(alpha: 0.12),
                      child: Text(
                        s.initials,
                        style: const TextStyle(color: SwColors.indigo, fontWeight: FontWeight.w700),
                      ),
                    ),
                    title: Text(s.fullName),
                    subtitle: Text('${s.studentCode} · ${s.batches.map((b) => b.name).join(', ')}'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/t/students/${s.id}'),
                  ),
                ),
              ),
            if (_loading)
              const Padding(
                padding: EdgeInsets.all(16),
                child: Center(child: CircularProgressIndicator()),
              ),
            if (!_loading && (_last?.hasMore ?? false))
              Center(
                child: TextButton(onPressed: _load, child: const Text(S.loadMore)),
              ),
          ],
        ),
      ),
    );
  }
}

/// Student profile for a trainer: identity, enrollment and attendance only.
class TrainerStudentDetailScreen extends ConsumerWidget {
  const TrainerStudentDetailScreen({super.key, required this.studentId});

  final String studentId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final student = ref.watch(studentProvider(studentId));
    final att = ref.watch(studentAttendanceProvider(studentId));
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return Scaffold(
      appBar: AppBar(title: const Text(S.studentProfile)),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(studentAttendanceProvider(studentId));
          ref.invalidate(studentProvider(studentId));
          await ref.read(studentProvider(studentId).future);
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(
              value: student,
              onRetry: () => ref.invalidate(studentProvider(studentId)),
              data: (s) => Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  HeroCard(
                    child: Row(
                      children: [
                        CircleAvatar(
                          radius: 30,
                          backgroundColor: SwColors.indigo,
                          child: Text(
                            s.initials,
                            style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w700),
                          ),
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(s.fullName, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700)),
                              const SizedBox(height: 2),
                              SelectableText(
                                s.studentCode,
                                style: const TextStyle(color: SwColors.goldDark, fontWeight: FontWeight.w600),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SectionHeader(S.enrollment),
                  PaddedCard(
                    child: Column(
                      children: [
                        InfoRow(S.branch, s.homeBranch?.name, icon: Icons.apartment_outlined),
                        InfoRow(S.batches, s.batches.map((b) => b.name).join(', '), icon: Icons.groups_outlined),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SectionHeader(S.attendanceSummary),
            AsyncView(
              value: att,
              onRetry: () => ref.invalidate(studentAttendanceProvider(studentId)),
              data: (a) => Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  PaddedCard(
                    child: a.summary.started
                        ? _Counts(a.summary)
                        : Text(S.noAttendanceYet, style: TextStyle(color: muted)),
                  ),
                  if (a.recent.isNotEmpty) ...[
                    const SectionHeader(S.recentClasses),
                    PaddedCard(
                      padding: EdgeInsets.zero,
                      child: Column(
                        children: [
                          for (final r in a.recent.take(15))
                            ListTile(
                              dense: true,
                              title: Text('${Dates.weekday(Dates.parseDay(r.date))} · ${Dates.hm(r.startsAt)}'),
                              subtitle: Text(r.batch.name),
                              trailing: StatusChip(r.status),
                            ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 12),
            PaddedCard(
              child: Row(
                children: [
                  const Icon(Icons.auto_stories_outlined, color: SwColors.indigo),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(S.learningProgressSoon, style: TextStyle(fontSize: 13, color: muted)),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 8),
            Text(
              S.privacyNote,
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12, color: muted),
            ),
          ],
        ),
      ),
    );
  }
}

class _Counts extends StatelessWidget {
  const _Counts(this.c);

  final AttendanceCounts c;

  @override
  Widget build(BuildContext context) {
    Widget cell(String label, int v, Color color) => Expanded(
      child: Column(
        children: [
          Text(
            '$v',
            style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: color),
          ),
          Text(label, style: const TextStyle(fontSize: 12)),
        ],
      ),
    );
    return Column(
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text(pctLabel(c.pct), style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800)),
            const SizedBox(width: 8),
            Padding(padding: const EdgeInsets.only(bottom: 5), child: Text(S.ofClasses(c.total))),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            cell(S.present, c.present, SwColors.success),
            cell(S.lateStatus, c.late, SwColors.warning),
            cell(S.absent, c.absent, SwColors.danger),
            cell(S.excused, c.excused, SwColors.indigo),
          ],
        ),
      ],
    );
  }
}
