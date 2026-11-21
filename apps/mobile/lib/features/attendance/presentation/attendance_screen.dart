import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/attendance_repository.dart';
import '../domain/attendance.dart';

Color statusColor(String s) => switch (s) {
  'present' => SwColors.success,
  'late' => SwColors.warning,
  'absent' => SwColors.danger,
  'excused' => SwColors.indigo,
  _ => SwColors.muted,
};

String pctLabel(double? p) => p == null ? '—' : '${p.toStringAsFixed(p % 1 == 0 ? 0 : 1)}%';

class AttendanceScreen extends ConsumerWidget {
  const AttendanceScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final month = ref.watch(attendanceMonthProvider);
    final att = ref.watch(myAttendanceProvider);
    final now = DateTime.now();
    final isCurrent = month.year == now.year && month.month == now.month;
    void go(int delta) => ref.read(attendanceMonthProvider.notifier).set(DateTime(month.year, month.month + delta));
    return Scaffold(
      appBar: AppBar(
        title: const Text('Attendance'),
        actions: [
          IconButton(
            tooltip: 'My correction requests',
            icon: const Icon(Icons.history_edu_outlined),
            onPressed: () => _showCorrections(context),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(correctionsProvider);
          return ref.refresh(myAttendanceProvider.future);
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(
              value: att,
              onRetry: () => ref.invalidate(myAttendanceProvider),
              data: (a) => Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _Summary(a),
                  if (a.byBatch.length > 1) ...[
                    const SectionHeader('By batch'),
                    for (final b in a.byBatch)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: PaddedCard(
                          child: Row(
                            children: [
                              Expanded(
                                child: Text(b.batch.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                              ),
                              Text('${b.counts.present + b.counts.late}/${b.counts.total} · ${pctLabel(b.counts.pct)}'),
                            ],
                          ),
                        ),
                      ),
                  ],
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      IconButton(
                        tooltip: 'Previous month',
                        onPressed: () => go(-1),
                        icon: const Icon(Icons.chevron_left),
                      ),
                      Expanded(
                        child: Text(
                          DateFormat('MMMM yyyy').format(month),
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                        ),
                      ),
                      IconButton(
                        tooltip: 'Next month',
                        onPressed: isCurrent ? null : () => go(1),
                        icon: const Icon(Icons.chevron_right),
                      ),
                    ],
                  ),
                  _Calendar(month: month, data: a),
                  const SizedBox(height: 8),
                  const _Legend(),
                  SectionHeader('Class history · ${DateFormat('MMM').format(month)}'),
                  if (a.records.isEmpty)
                    const EmptyState(
                      message: 'No attendance recorded this month',
                      hint: 'Attendance appears here after your trainer marks a class.',
                      icon: Icons.event_busy_outlined,
                    )
                  else
                    for (final r in a.records) ...[
                      _RecordTile(r, windowDays: a.correctionWindowDays),
                      const SizedBox(height: 8),
                    ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _showCorrections(BuildContext context) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (_) => const _CorrectionsSheet(),
    );
  }
}

class _Summary extends StatelessWidget {
  const _Summary(this.a);

  final MyAttendance a;

  @override
  Widget build(BuildContext context) {
    final o = a.overall;
    if (!o.started) {
      return const HeroCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.event_note_outlined, color: SwColors.goldDark, size: 30),
            SizedBox(height: 10),
            Text('Attendance has not started yet', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            SizedBox(height: 4),
            Text(
              'Your percentage will appear after your first class is marked.',
              style: TextStyle(color: Colors.white70),
            ),
          ],
        ),
      );
    }
    Widget stat(String label, int v, Color c) => Expanded(
      child: Column(
        children: [
          Text(
            '$v',
            style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: c),
          ),
          Text(label, style: const TextStyle(color: Colors.white70, fontSize: 12)),
        ],
      ),
    );
    return HeroCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Overall attendance', style: TextStyle(color: Colors.white70)),
          const SizedBox(height: 4),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(pctLabel(o.pct), style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w800)),
              const SizedBox(width: 8),
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Text('of ${o.total} classes', style: const TextStyle(color: Colors.white70)),
              ),
            ],
          ),
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: BorderRadius.circular(99),
            child: LinearProgressIndicator(
              value: (o.pct ?? 0) / 100,
              minHeight: 8,
              color: SwColors.goldDark,
              backgroundColor: Colors.white12,
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              stat('Present', o.present, const Color(0xFF6EE7B7)),
              stat('Late', o.late, const Color(0xFFFCD34D)),
              stat('Absent', o.absent, const Color(0xFFFDA4AF)),
              stat('Excused', o.excused, const Color(0xFFC7D2FE)),
            ],
          ),
          const SizedBox(height: 6),
          const Text('Late counts as attended.', style: TextStyle(color: Colors.white54, fontSize: 11)),
        ],
      ),
    );
  }
}

class _Calendar extends StatelessWidget {
  const _Calendar({required this.month, required this.data});

  final DateTime month;
  final MyAttendance data;

  @override
  Widget build(BuildContext context) {
    final byDate = data.byDate;
    final first = DateTime(month.year, month.month, 1);
    final daysInMonth = DateTime(month.year, month.month + 1, 0).day;
    final lead = first.weekday - 1; // Monday first
    final today = Dates.ymd(DateTime.now());
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return PaddedCard(
      padding: const EdgeInsets.all(10),
      child: Column(
        children: [
          Row(
            children: [
              for (final d in const ['M', 'T', 'W', 'T', 'F', 'S', 'S'])
                Expanded(
                  child: Center(
                    child: Text(d, style: TextStyle(color: muted, fontSize: 12)),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 6),
          GridView.count(
            padding: EdgeInsets.zero,
            crossAxisCount: 7,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            children: [
              for (var i = 0; i < lead; i++) const SizedBox.shrink(),
              for (var d = 1; d <= daysInMonth; d++)
                Builder(
                  builder: (_) {
                    final key = Dates.ymd(DateTime(month.year, month.month, d));
                    final recs = byDate[key];
                    // worst status of the day decides the colour
                    final status = recs == null
                        ? null
                        : (recs.any((r) => r.status == 'absent')
                              ? 'absent'
                              : recs.any((r) => r.status == 'late')
                              ? 'late'
                              : recs.first.status);
                    final c = status == null ? null : statusColor(status);
                    return Semantics(
                      label: '$key ${status ?? 'no class recorded'}',
                      child: Container(
                        margin: const EdgeInsets.all(3),
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: c?.withValues(alpha: 0.16),
                          shape: BoxShape.circle,
                          border: key == today ? Border.all(color: SwColors.indigo, width: 1.5) : null,
                        ),
                        child: Text(
                          '$d',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: c == null ? FontWeight.normal : FontWeight.w700,
                            color: c ?? muted,
                          ),
                        ),
                      ),
                    );
                  },
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Legend extends StatelessWidget {
  const _Legend();

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 14,
      runSpacing: 6,
      alignment: WrapAlignment.center,
      children: [
        for (final s in const ['present', 'late', 'absent', 'excused'])
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 10,
                height: 10,
                decoration: BoxDecoration(color: statusColor(s), shape: BoxShape.circle),
              ),
              const SizedBox(width: 4),
              Text(s[0].toUpperCase() + s.substring(1), style: const TextStyle(fontSize: 12)),
            ],
          ),
      ],
    );
  }
}

class _RecordTile extends ConsumerWidget {
  const _RecordTile(this.r, {required this.windowDays});

  final AttendanceRecord r;
  final int windowDays;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final age = DateTime.now().difference(Dates.parseDay(r.date)).inDays;
    final canRequest = r.pendingCorrection == null && age <= windowDays;
    return PaddedCard(
      padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
      child: Row(
        children: [
          Container(
            width: 10,
            height: 10,
            decoration: BoxDecoration(color: statusColor(r.status), shape: BoxShape.circle),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${Dates.weekday(Dates.parseDay(r.date))} · ${Dates.hm(r.startsAt)}',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                Text(
                  r.batch.name,
                  style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant),
                ),
                if (r.pendingCorrection != null)
                  Text(
                    'Correction to "${r.pendingCorrection}" requested',
                    style: const TextStyle(fontSize: 12, color: SwColors.warning),
                  ),
              ],
            ),
          ),
          StatusChip(r.status),
          PopupMenuButton<String>(
            tooltip: 'More',
            enabled: canRequest,
            onSelected: (_) => showModalBottomSheet<void>(
              context: context,
              isScrollControlled: true,
              showDragHandle: true,
              builder: (_) => _CorrectionForm(record: r),
            ),
            itemBuilder: (_) => const [PopupMenuItem(value: 'fix', child: Text('Request correction'))],
          ),
        ],
      ),
    );
  }
}

class _CorrectionForm extends ConsumerStatefulWidget {
  const _CorrectionForm({required this.record});

  final AttendanceRecord record;

  @override
  ConsumerState<_CorrectionForm> createState() => _CorrectionFormState();
}

class _CorrectionFormState extends ConsumerState<_CorrectionForm> {
  final _reason = TextEditingController();
  late String _status = widget.record.status == 'present' ? 'late' : 'present';
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (_reason.text.trim().length < 5) {
      setState(() => _error = 'Please explain the reason (at least 5 characters)');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(attendanceRepositoryProvider)
          .requestCorrection(sessionId: widget.record.sessionId, status: _status, reason: _reason.text);
      ref
        ..invalidate(myAttendanceProvider)
        ..invalidate(correctionsProvider);
      if (mounted) {
        Navigator.pop(context);
        showSnack(context, 'Correction request sent to your branch');
      }
    } catch (e) {
      if (mounted) setState(() => _error = ApiError.from(e).friendly);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = widget.record;
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, MediaQuery.viewInsetsOf(context).bottom + 24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Request correction', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 4),
          Text('${Dates.day(r.date)} · ${r.batch.name} · currently ${r.status}'),
          const SizedBox(height: 16),
          DropdownButtonFormField<String>(
            initialValue: _status,
            decoration: const InputDecoration(labelText: 'Correct status'),
            items: [
              for (final s in const ['present', 'late', 'absent', 'excused'])
                if (s != r.status) DropdownMenuItem(value: s, child: Text(s[0].toUpperCase() + s.substring(1))),
            ],
            onChanged: (v) => setState(() => _status = v ?? _status),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _reason,
            maxLength: 300,
            maxLines: 3,
            decoration: const InputDecoration(labelText: 'Reason'),
          ),
          Text(
            'Your attendance changes only if the branch approves. The original record is kept in history.',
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

class _CorrectionsSheet extends ConsumerWidget {
  const _CorrectionsSheet();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final list = ref.watch(correctionsProvider);
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.6,
      builder: (_, scroll) => ListView(
        controller: scroll,
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        children: [
          Text('My correction requests', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 12),
          AsyncView(
            value: list,
            onRetry: () => ref.invalidate(correctionsProvider),
            data: (items) => items.isEmpty
                ? const EmptyState(message: 'No correction requests', icon: Icons.history_edu_outlined)
                : Column(
                    children: [
                      for (final c in items)
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          title: Text('${Dates.day(c.date)} · ${c.batchName}'),
                          subtitle: Text(
                            '${c.currentStatus} → ${c.requestedStatus}\n${c.reason}'
                            '${c.decisionNote == null ? '' : '\nBranch: ${c.decisionNote}'}',
                          ),
                          isThreeLine: true,
                          trailing: StatusChip(c.status),
                        ),
                    ],
                  ),
          ),
        ],
      ),
    );
  }
}
