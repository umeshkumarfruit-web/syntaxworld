import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/api/api_x.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../l10n/strings.dart';
import '../../../shared/widgets/widgets.dart';
import '../../attendance/presentation/attendance_screen.dart' show statusColor;
import '../data/trainer_repository.dart';
import '../domain/trainer_models.dart';
import 'trainer_dashboard_screen.dart' show TodayClassTile;

String statusLabel(String s) => switch (s) {
  'present' => S.present,
  'late' => S.lateStatus,
  'absent' => S.absent,
  'excused' => S.excused,
  _ => s,
};

/// Attendance tab: today's classes (mark / view) + history of submitted sessions
class TrainerAttendanceScreen extends ConsumerWidget {
  const TrainerAttendanceScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final summary = ref.watch(trainerSummaryProvider);
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        appBar: AppBar(
          title: const Text(S.navAttendance),
          bottom: const TabBar(
            tabs: [
              Tab(text: S.today),
              Tab(text: S.history),
            ],
          ),
        ),
        body: TabBarView(
          children: [
            RefreshIndicator(
              onRefresh: () => ref.refresh(trainerSummaryProvider.future),
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  AsyncView(
                    value: summary,
                    onRetry: () => ref.invalidate(trainerSummaryProvider),
                    data: (s) {
                      final today = s.classesToday;
                      if (s.batches.isEmpty) {
                        return const EmptyState(
                          message: S.notAssigned,
                          hint: S.notAssignedHint,
                          icon: Icons.groups_outlined,
                        );
                      }
                      if (today.isEmpty) {
                        return const EmptyState(message: S.noClassesToday, icon: Icons.event_available_outlined);
                      }
                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text(
                            Dates.weekday(Dates.parseDay(s.date)),
                            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
                          ),
                          const SizedBox(height: 10),
                          for (final b in today) ...[TodayClassTile(b), const SizedBox(height: 8)],
                          const SizedBox(height: 8),
                          Text(
                            S.onlyToday,
                            textAlign: TextAlign.center,
                            style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
                          ),
                        ],
                      );
                    },
                  ),
                ],
              ),
            ),
            const SessionHistoryList(),
          ],
        ),
      ),
    );
  }
}

/// Paged list of submitted sessions (optionally one batch)
class SessionHistoryList extends ConsumerStatefulWidget {
  const SessionHistoryList({super.key, this.batchId});

  final String? batchId;

  @override
  ConsumerState<SessionHistoryList> createState() => _SessionHistoryListState();
}

class _SessionHistoryListState extends ConsumerState<SessionHistoryList> {
  final _items = <SessionItem>[];
  Paged<SessionItem>? _last;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load(reset: true);
  }

  Future<void> _load({bool reset = false}) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final p = await ref
          .read(trainerRepositoryProvider)
          .sessions(page: reset ? 1 : (_last?.page ?? 0) + 1, batchId: widget.batchId);
      if (!mounted) return;
      setState(() {
        if (reset) _items.clear();
        _items.addAll(p.items);
        _last = p;
      });
    } catch (e) {
      if (mounted) setState(() => _error = ApiError.from(e).friendly);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return RefreshIndicator(
      onRefresh: () => _load(reset: true),
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_error != null && _items.isEmpty)
            EmptyState(message: _error!, icon: Icons.wifi_off, onRetry: () => _load(reset: true))
          else if (!_loading && _items.isEmpty)
            const EmptyState(message: S.noHistory, icon: Icons.history),
          for (final s in _items)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: PaddedCard(
                onTap: () => context.push('/t/attendance/session/${s.id}'),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${Dates.weekday(Dates.parseDay(s.date))} · ${Dates.hm(s.startsAt)}',
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          Text(s.batch.name, style: TextStyle(fontSize: 13, color: muted)),
                        ],
                      ),
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(
                          '${s.counts.present + s.counts.late}/${s.counts.total}',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                        Text(
                          '${S.absent}: ${s.counts.absent}',
                          style: TextStyle(fontSize: 12, color: s.counts.absent > 0 ? SwColors.danger : muted),
                        ),
                      ],
                    ),
                    const Icon(Icons.chevron_right),
                  ],
                ),
              ),
            ),
          if (_loading) const Padding(padding: EdgeInsets.all(16), child: PageLoader()),
          if (!_loading && (_last?.hasMore ?? false))
            Center(
              child: TextButton(onPressed: _load, child: const Text(S.loadMore)),
            ),
        ],
      ),
    );
  }
}

class SessionHistoryScreen extends StatelessWidget {
  const SessionHistoryScreen({super.key, this.batchId});

  final String? batchId;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text(S.history)),
    body: SessionHistoryList(batchId: batchId),
  );
}

/// Mark today's attendance for one assigned batch. Nothing is sent until "Submit".
class MarkAttendanceScreen extends ConsumerStatefulWidget {
  const MarkAttendanceScreen({super.key, required this.batchId});

  final String batchId;

  @override
  ConsumerState<MarkAttendanceScreen> createState() => _MarkAttendanceScreenState();
}

class _MarkAttendanceScreenState extends ConsumerState<MarkAttendanceScreen> {
  final Map<String, String> _status = {};
  bool _busy = false;
  bool _done = false;
  String? _error;

  /// Students who already checked in at the branch from the app: locked, the backend keeps them
  Map<String, String> _self = const {};

  void _initFrom(List<RosterStudent> roster) {
    for (final s in roster) {
      final own = _self[s.id];
      if (own != null) {
        _status[s.id] = own;
      } else {
        _status.putIfAbsent(s.id, () => 'present');
      }
    }
  }

  int _count(String s) => _status.values.where((v) => v == s).length;

  Future<void> _submit(List<RosterStudent> roster) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text(S.reviewTitle),
        content: Text(S.reviewBody(_count('present'), _count('late'), _count('absent'), _count('excused'))),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d, false), child: const Text(S.keepEditing)),
          FilledButton(onPressed: () => Navigator.pop(d, true), child: const Text(S.submit)),
        ],
      ),
    );
    if (ok != true) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final records = {for (final s in roster) s.id: _status[s.id] ?? 'present'};
      final id = await ref.read(trainerRepositoryProvider).submitAttendance(widget.batchId, records);
      _done = true;
      ref.invalidate(trainerSummaryProvider);
      if (!mounted) return;
      showSnack(context, S.submitted);
      if (id.isNotEmpty) {
        context.pushReplacement('/t/attendance/session/$id');
      } else {
        context.pop();
      }
    } catch (e) {
      final err = ApiError.from(e);
      if (mounted) {
        setState(
          () => _error = switch (err.code) {
            'SESSION_EXISTS' || 'DUPLICATE_SESSION' || 'ALREADY_MARKED' => S.alreadySubmitted,
            _ when err.status == 409 => S.alreadySubmitted,
            'ONLY_TODAY' => S.onlyToday,
            _ => err.friendly,
          },
        );
      }
      if (err.status == 409) ref.invalidate(trainerSummaryProvider);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final roster = ref.watch(rosterProvider(widget.batchId));
    final tb = ref.watch(trainerSummaryProvider).value?.batches.where((b) => b.batch.id == widget.batchId).firstOrNull;
    _self = tb?.today.selfCheckIns ?? const {};
    return PopScope(
      canPop: _done || _status.isEmpty || _busy,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final leave = await showDialog<bool>(
          context: context,
          builder: (d) => AlertDialog(
            title: const Text(S.discardTitle),
            content: const Text(S.discardBody),
            actions: [
              TextButton(onPressed: () => Navigator.pop(d, false), child: const Text(S.keepEditing)),
              TextButton(onPressed: () => Navigator.pop(d, true), child: const Text(S.discard)),
            ],
          ),
        );
        if (leave == true && context.mounted) {
          _done = true;
          context.pop();
        }
      },
      child: Scaffold(
        appBar: AppBar(title: Text(tb?.batch.name ?? S.markAttendance)),
        body: AsyncView(
          value: roster,
          onRetry: () => ref.invalidate(rosterProvider(widget.batchId)),
          data: (list) {
            if (list.isEmpty) return const EmptyState(message: S.noStudentsInBatch, icon: Icons.person_off_outlined);
            _initFrom(list);
            return Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          '${S.today} · ${S.studentsCount(list.length)}\n'
                          '${S.present}: ${_count('present')} · ${S.lateStatus}: ${_count('late')} · '
                          '${S.absent}: ${_count('absent')} · ${S.excused}: ${_count('excused')}',
                          style: const TextStyle(fontSize: 13),
                        ),
                      ),
                      TextButton(
                        onPressed: () => setState(() {
                          for (final s in list) {
                            if (!_self.containsKey(s.id)) _status[s.id] = 'present';
                          }
                        }),
                        child: const Text(S.markAllPresent),
                      ),
                    ],
                  ),
                ),
                if (_self.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
                    child: Text(
                      S.selfCheckInsNote,
                      style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
                    ),
                  ),
                Expanded(
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
                    itemCount: list.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 8),
                    itemBuilder: (_, i) {
                      final s = list[i];
                      return PaddedCard(
                        padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(s.fullName, style: const TextStyle(fontWeight: FontWeight.w600)),
                            Text(
                              s.studentCode,
                              style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
                            ),
                            const SizedBox(height: 8),
                            if (_self.containsKey(s.id))
                              Row(
                                children: [
                                  const Icon(Icons.where_to_vote_outlined, size: 18, color: SwColors.success),
                                  const SizedBox(width: 6),
                                  const Expanded(child: Text(S.checkedInAtBranch, style: TextStyle(fontSize: 13))),
                                  StatusChip(_self[s.id]!),
                                ],
                              )
                            else
                              SizedBox(
                                width: double.infinity,
                                child: SegmentedButton<String>(
                                  key: Key('att-${s.id}'),
                                  showSelectedIcon: false,
                                  style: const ButtonStyle(visualDensity: VisualDensity.compact),
                                  segments: [
                                    for (final st in attendanceStatuses)
                                      ButtonSegment(
                                        value: st,
                                        label: Text(statusLabel(st), style: const TextStyle(fontSize: 12)),
                                      ),
                                  ],
                                  selected: {_status[s.id] ?? 'present'},
                                  onSelectionChanged: (v) => setState(() => _status[s.id] = v.first),
                                ),
                              ),
                          ],
                        ),
                      );
                    },
                  ),
                ),
                SafeArea(
                  top: false,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (_error != null) ...[
                          Text(
                            _error!,
                            key: const Key('att-error'),
                            style: const TextStyle(color: SwColors.danger),
                          ),
                          const SizedBox(height: 8),
                        ],
                        AppButton(
                          label: S.reviewAndSubmit,
                          icon: Icons.fact_check_outlined,
                          busy: _busy,
                          onPressed: () => _submit(list),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

/// A submitted session (read-only for trainers)
class SessionDetailScreen extends ConsumerWidget {
  const SessionDetailScreen({super.key, required this.sessionId});

  final String sessionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(sessionProvider(sessionId));
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return Scaffold(
      appBar: AppBar(title: const Text(S.sessionDetails)),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(sessionProvider(sessionId).future),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(
              value: s,
              onRetry: () => ref.invalidate(sessionProvider(sessionId)),
              data: (d) => Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  PaddedCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(d.batch.name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                        Text('${Dates.day(d.date)} · ${Dates.hm(d.startsAt)}', style: TextStyle(color: muted)),
                        if (d.takenBy != null)
                          Text(S.markedBy(d.takenBy!), style: TextStyle(fontSize: 12, color: muted)),
                        const Divider(height: 20),
                        Wrap(
                          spacing: 14,
                          runSpacing: 6,
                          children: [
                            for (final (label, n, st) in [
                              (S.present, d.counts.present, 'present'),
                              (S.lateStatus, d.counts.late, 'late'),
                              (S.absent, d.counts.absent, 'absent'),
                              (S.excused, d.counts.excused, 'excused'),
                            ])
                              Text(
                                '$label: $n',
                                style: TextStyle(color: statusColor(st), fontWeight: FontWeight.w600),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  PaddedCard(
                    padding: EdgeInsets.zero,
                    child: Column(
                      children: [
                        for (final r in d.records)
                          ListTile(
                            dense: true,
                            title: Text(r.fullName),
                            subtitle: Text(r.selfCheckIn ? '${r.studentCode} · ${S.checkedInAtBranch}' : r.studentCode),
                            trailing: StatusChip(r.status),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    S.finalizedNote,
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 12, color: muted),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
