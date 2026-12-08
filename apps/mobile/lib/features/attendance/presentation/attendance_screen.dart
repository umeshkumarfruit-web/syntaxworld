import 'package:flutter_animate/flutter_animate.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/app_theme.dart';
import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../shared/widgets/glass.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/attendance_repository.dart';
import '../domain/attendance.dart';
import 'check_in_card.dart';

Color statusColor(String s) => switch (s) {
  'present' => AppColors.greenSoft,
  'late' => AppColors.goldSoft,
  'absent' => AppColors.dangerSoft,
  'excused' => AppColors.blueSoft,
  _ => SwColors.muted,
};

String pctLabel(double? p) => p == null ? '—' : '${p.toStringAsFixed(p % 1 == 0 ? 0 : 1)}%';

/// 'excused' ko app mein Leave kehte hain
String attendanceLabel(String s) => s == 'excused' ? 'Leave' : s[0].toUpperCase() + s.substring(1);

class AttendanceScreen extends ConsumerWidget {
  const AttendanceScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final month = ref.watch(attendanceMonthProvider);
    final att = ref.watch(myAttendanceProvider);
    final now = DateTime.now();
    final isCurrent = month.year == now.year && month.month == now.month;
    void go(int delta) => ref.read(attendanceMonthProvider.notifier).set(DateTime(month.year, month.month + delta));
    return GlassPage(
      subtitle: 'Track your presence',
      title: 'Attendance',
      glow: const Color(0xFF5B4CFF),
      glow2: AppColors.green,
      glow2Opacity: 0.14,
      onRefresh: () async {
        ref.invalidate(correctionsProvider);
        ref.invalidate(todayCheckInProvider);
        final _ = await ref.refresh(myAttendanceProvider.future);
      },
      actions: [
        GlassIconButton(
          icon: Icons.history_edu_outlined,
          tooltip: 'My correction requests',
          onTap: () => _showCorrections(context),
        ),
      ],
      children: [
        const TodayCheckInSection(),
        AsyncView(
          value: att,
          onRetry: () => ref.invalidate(myAttendanceProvider),
          loading: const SkeletonList(count: 3, height: 120),
          data: (a) {
            final sections = <Widget>[
              _Stats(a),
              _Summary(a),
              if (a.byBatch.length > 1)
                Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const GlassSectionHeader('By batch'),
                    for (final (i, b) in a.byBatch.indexed) ...[
                      if (i > 0) const SizedBox(height: 10),
                      PaddedCard(
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(b.batch.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                            ),
                            Text(
                              '${b.counts.present + b.counts.late}/${b.counts.total}',
                              style: TextStyle(color: AppColors.muted, fontSize: 12.5),
                            ),
                            const SizedBox(width: 10),
                            GlassPill(pctLabel(b.counts.pct)),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              Container(
                padding: const EdgeInsets.all(16),
                decoration: glassDecoration(radius: AppRadius.hero),
                child: Column(
                  children: [
                    Row(
                      children: [
                        _MonthButton(icon: Icons.chevron_left_rounded, tooltip: 'Previous month', onTap: () => go(-1)),
                        Expanded(
                          child: AnimatedSwitcher(
                            duration: const Duration(milliseconds: 250),
                            transitionBuilder: (c, an) => FadeTransition(
                              opacity: an,
                              child: SlideTransition(
                                position: Tween(begin: const Offset(0, 0.3), end: Offset.zero).animate(an),
                                child: c,
                              ),
                            ),
                            child: Text(
                              DateFormat('MMMM yyyy').format(month),
                              key: ValueKey(month),
                              textAlign: TextAlign.center,
                              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                            ),
                          ),
                        ),
                        _MonthButton(
                          icon: Icons.chevron_right_rounded,
                          tooltip: 'Next month',
                          onTap: isCurrent ? null : () => go(1),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    _Calendar(key: ValueKey(month), month: month, data: a),
                    const SizedBox(height: 14),
                    const _Legend(),
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  GlassSectionHeader('Class history · ${DateFormat('MMM').format(month)}'),
                  if (a.records.isEmpty)
                    const EmptyState(
                      message: 'No attendance recorded this month',
                      hint: 'Attendance appears here after your trainer marks a class.',
                      icon: Icons.event_busy_outlined,
                    )
                  else
                    for (final (i, r) in a.records.indexed) ...[
                      if (i > 0) const SizedBox(height: 10),
                      _RecordTile(r, windowDays: a.correctionWindowDays),
                    ],
                ],
              ),
            ];
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final (i, w) in sections.indexed) ...[if (i > 0) const SizedBox(height: 18), w.fadeUp(i)],
              ],
            );
          },
        ),
      ],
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

class _MonthButton extends StatelessWidget {
  const _MonthButton({required this.icon, required this.tooltip, required this.onTap});

  final IconData icon;
  final String tooltip;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Tooltip(
    message: tooltip,
    child: PressScale(
      onTap: onTap,
      label: tooltip,
      scale: 0.9,
      child: Container(
        width: 44,
        height: 44,
        decoration: BoxDecoration(color: AppColors.faint, borderRadius: BorderRadius.circular(14)),
        child: Icon(icon, color: onTap == null ? AppColors.navInactive.withValues(alpha: 0.4) : AppColors.text),
      ),
    ),
  );
}

/// Four count tiles: Present / Late / Absent / Leave (numbers count up)
class _Stats extends StatelessWidget {
  const _Stats(this.a);

  final MyAttendance a;

  @override
  Widget build(BuildContext context) {
    final o = a.overall;
    final items = [
      ('Present', o.present, 'present'),
      ('Late', o.late, 'late'),
      ('Absent', o.absent, 'absent'),
      ('Leave', o.excused, 'excused'),
    ];
    return Row(
      children: [
        for (final (i, (label, n, key)) in items.indexed) ...[
          if (i > 0) const SizedBox(width: 8),
          Expanded(
            child: Container(
              padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 4),
              decoration: glassDecoration(radius: 18),
              child: Column(
                children: [
                  TweenAnimationBuilder<double>(
                    tween: Tween(begin: 0, end: n.toDouble()),
                    duration: const Duration(milliseconds: 900),
                    curve: Curves.easeOutCubic,
                    builder: (_, v, _) => Text(
                      '${v.round()}',
                      style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: statusColor(key)),
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(label, style: TextStyle(fontSize: 11, color: AppColors.muted)),
                ],
              ),
            ),
          ),
        ],
      ],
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
      return HeroCard(
        child: Row(
          children: [
            Icon(Icons.event_note_outlined, color: AppColors.idGold, size: 32),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Attendance has not started yet',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Your percentage will appear after your first class is marked.',
                    style: TextStyle(color: AppColors.idLavender, fontSize: 12.5, height: 1.4),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    }
    final pct = (o.pct ?? 0) / 100;
    return HeroCard(
      child: Row(
        children: [
          TweenAnimationBuilder<double>(
            tween: Tween(begin: 0, end: pct.clamp(0, 1)),
            duration: const Duration(milliseconds: 1400),
            curve: Curves.easeOutCubic,
            builder: (_, v, _) => SizedBox(
              width: 86,
              height: 86,
              child: Stack(
                alignment: Alignment.center,
                children: [
                  SizedBox.expand(
                    child: CircularProgressIndicator(
                      value: v,
                      strokeWidth: 8,
                      strokeCap: StrokeCap.round,
                      color: AppColors.idGold,
                      backgroundColor: const Color(0x29FFFFFF),
                    ),
                  ),
                  Text('${(v * 100).round()}%', style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
                ],
              ),
            ),
          ),
          const SizedBox(width: 18),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'OVERALL ATTENDANCE',
                  style: TextStyle(
                    fontSize: 11,
                    letterSpacing: 1.2,
                    color: AppColors.idLavender,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  '${o.present + o.late} of ${o.total} classes attended',
                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 4),
                Text('Late counts as attended.', style: TextStyle(color: AppColors.idLavender, fontSize: 11.5)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Calendar extends StatelessWidget {
  const _Calendar({super.key, required this.month, required this.data});

  final DateTime month;
  final MyAttendance data;

  @override
  Widget build(BuildContext context) {
    final byDate = data.byDate;
    final classDays = data.calendar;
    final first = DateTime(month.year, month.month, 1);
    final daysInMonth = DateTime(month.year, month.month + 1, 0).day;
    final lead = first.weekday - 1; // Monday first
    final today = Dates.ymd(DateTime.now());
    return Column(
      children: [
        Row(
          children: [
            for (final d in const ['M', 'T', 'W', 'T', 'F', 'S', 'S'])
              Expanded(
                child: Center(
                  child: Text(
                    d,
                    style: TextStyle(color: AppColors.navInactive, fontSize: 11, fontWeight: FontWeight.w700),
                  ),
                ),
              ),
          ],
        ),
        const SizedBox(height: 6),
        GridView.count(
          padding: EdgeInsets.zero,
          crossAxisCount: 7,
          shrinkWrap: true,
          mainAxisSpacing: 4,
          crossAxisSpacing: 4,
          physics: const NeverScrollableScrollPhysics(),
          children: [
            for (var i = 0; i < lead; i++) const SizedBox.shrink(),
            for (var d = 1; d <= daysInMonth; d++)
              Builder(
                builder: (_) {
                  final day = DateTime(month.year, month.month, d);
                  final key = Dates.ymd(day);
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
                  final isToday = key == today;
                  final future = day.isAfter(DateTime.now());
                  final cls = classDays[key];
                  // Timetable: class wala din, par attendance abhi tak nahi lagi
                  final holiday = status == null && cls?.holiday != null;
                  final pending = status == null && cls != null && !holiday;
                  final noClass = status == null && cls == null;
                  final ring = holiday
                      ? AppColors.gold.withValues(alpha: 0.55)
                      : pending
                      ? AppColors.navInactive.withValues(alpha: 0.6)
                      : null;
                  return Semantics(
                    label:
                        '$key ${status != null
                            ? attendanceLabel(status)
                            : holiday
                            ? 'holiday: ${cls!.holiday}'
                            : pending
                            ? 'class day, not marked'
                            : 'no class'}',
                    child:
                        Container(
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: c?.withValues(alpha: 0.2),
                                borderRadius: BorderRadius.circular(13),
                                border: isToday
                                    ? Border.all(color: AppColors.gold, width: 1.5)
                                    : c != null
                                    ? Border.all(color: c.withValues(alpha: 0.35))
                                    : ring != null
                                    ? Border.all(color: ring)
                                    : null,
                              ),
                              child: Text(
                                '$d',
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: c != null || isToday ? FontWeight.w800 : FontWeight.w500,
                                  color:
                                      c ??
                                      (noClass
                                          ? AppColors.navInactive.withValues(alpha: AppColors.isDark ? 0.45 : 0.4)
                                          : holiday
                                          ? AppColors.goldSoft
                                          : future
                                          ? AppColors.muted
                                          : AppColors.text),
                                ),
                              ),
                            )
                            .animate(delay: staggerDelay(d * 15))
                            .fadeIn(duration: 300.ms)
                            .scaleXY(begin: 0.6, end: 1, duration: 400.ms, curve: Curves.easeOutBack),
                  );
                },
              ),
          ],
        ),
      ],
    );
  }
}

class _Legend extends StatelessWidget {
  const _Legend();

  @override
  Widget build(BuildContext context) {
    Widget item(Widget dot, String label) => Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        dot,
        const SizedBox(width: 5),
        Text(label, style: TextStyle(fontSize: 11, color: AppColors.muted)),
      ],
    );
    Widget ring(Color c) => Container(
      width: 9,
      height: 9,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        border: Border.all(color: c, width: 1.4),
      ),
    );
    return Column(
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            for (final s in const ['present', 'late', 'absent', 'excused'])
              item(
                Container(
                  width: 8,
                  height: 8,
                  decoration: BoxDecoration(color: statusColor(s), shape: BoxShape.circle),
                ),
                attendanceLabel(s),
              ),
          ],
        ),
        const SizedBox(height: 8),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            item(ring(AppColors.navInactive), 'Class day, not marked'),
            item(ring(AppColors.goldSoft), 'Holiday'),
            item(
              Text('7', style: TextStyle(fontSize: 10, color: AppColors.navInactive.withValues(alpha: 0.45))),
              'No class',
            ),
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
            width: 40,
            height: 40,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: statusColor(r.status).withValues(alpha: 0.16),
              borderRadius: BorderRadius.circular(13),
            ),
            child: Text(
              Dates.parseDay(r.date).day.toString(),
              style: TextStyle(fontWeight: FontWeight.w800, color: statusColor(r.status)),
            ),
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
                Text(r.batch.name, style: TextStyle(fontSize: 12.5, color: AppColors.muted)),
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
