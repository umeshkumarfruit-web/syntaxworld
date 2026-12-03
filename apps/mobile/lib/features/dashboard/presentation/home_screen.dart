import 'dart:math' as math;

import 'package:flutter_animate/flutter_animate.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/app_theme.dart';
import '../../../app/theme/brand.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../core/utils/money.dart';
import '../../../shared/widgets/glass.dart';
import '../../../shared/widgets/widgets.dart';
import '../../attendance/data/attendance_repository.dart';
import '../../batches/data/batches_repository.dart';
import '../../batches/domain/batch.dart';
import '../../notifications/data/notifications_repository.dart';
import '../../onboarding/presentation/splash_screen.dart';
import '../../profile/data/profile_repository.dart';
import '../../profile/domain/profile.dart';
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
      body: Stack(
        children: [
          const Positioned.fill(child: AmbientBackground()),
          RefreshIndicator(
            color: AppColors.primary,
            backgroundColor: AppColors.sheet,
            onRefresh: () => refreshDashboard(ref),
            child: profile.when(
              skipLoadingOnRefresh: true,
              loading: () => const PageLoader(),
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
        ],
      ),
    );
  }
}

/// Gradient Student ID card shell with shimmer sweep + decorative ring
class _IdCardShell extends StatelessWidget {
  const _IdCardShell({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(AppRadius.hero),
            boxShadow: const [BoxShadow(color: Color(0x73281E8C), blurRadius: 40, offset: Offset(0, 20))],
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(AppRadius.hero),
            child: Container(
              decoration: BoxDecoration(
                gradient: AppColors.idCardGradient,
                borderRadius: BorderRadius.circular(AppRadius.hero),
                border: Border.all(color: const Color(0x1FFFFFFF)),
              ),
              child: Stack(
                children: [
                  Positioned(
                    right: -60,
                    bottom: -80,
                    child: Container(
                      width: 180,
                      height: 180,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        border: Border.all(color: const Color(0x0FFFFFFF), width: 28),
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.all(20),
                    child: DefaultTextStyle.merge(
                      style: const TextStyle(color: AppColors.text),
                      child: child,
                    ),
                  ),
                ],
              ),
            ),
          ),
        )
        .animate(onPlay: loop(context))
        .shimmer(delay: 1800.ms, duration: 1600.ms, angle: 0.35, color: const Color(0x38FFFFFF));
  }
}

/// Account exists but the institute has not created the student profile yet
class _PendingProfile extends StatelessWidget {
  const _PendingProfile();

  @override
  Widget build(BuildContext context) {
    return const Padding(
      padding: EdgeInsets.all(20),
      child: _IdCardShell(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.hourglass_top, color: AppColors.goldSoft, size: 32),
            SizedBox(height: 12),
            Text('Admission pending', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
            SizedBox(height: 6),
            Text(
              'Your account is ready, but your student profile has not been created yet. '
              'Please visit your branch office to complete admission. Your Student ID will appear here.',
              style: TextStyle(color: AppColors.lavender, height: 1.4),
            ),
          ],
        ),
      ),
    ).fadeUp(0);
  }
}

class _Dashboard extends ConsumerWidget {
  const _Dashboard({required this.profile});

  final StudentProfile profile;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final sections = <Widget>[
      _Header(profile: profile),
      _StudentIdCard(profile: profile),
      if (!profile.isEnrolled)
        GlassCard(
          onTap: () => context.go('/courses'),
          child: const Row(
            children: [
              _IconBox(icon: Icons.school_outlined),
              SizedBox(width: 12),
              Expanded(
                child: Text(
                  'You are not enrolled in a course yet. Browse courses and request admission.',
                  style: TextStyle(fontSize: 13, height: 1.35),
                ),
              ),
              Icon(Icons.chevron_right, color: AppColors.muted),
            ],
          ),
        ),
      const _TodaySection(),
      const _Overview(),
      const _FeeSummary(),
      const _Announcements(),
      const _QuickActions(),
    ];
    // Column (lazy list nahi) taaki scroll karke wapas aane par entry animation dobara na chale
    return SingleChildScrollView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: EdgeInsets.fromLTRB(
        20,
        MediaQuery.paddingOf(context).top + 18,
        20,
        MediaQuery.paddingOf(context).bottom + 24,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final (i, s) in sections.indexed) ...[if (i > 0) const SizedBox(height: 20), s.fadeUp(i)],
        ],
      ),
    );
  }
}

String _greeting(DateTime now) => now.hour < 12
    ? 'Good morning'
    : now.hour < 17
    ? 'Good afternoon'
    : 'Good evening';

class _Header extends ConsumerWidget {
  const _Header({required this.profile});

  final StudentProfile profile;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final unread = ref.watch(unreadCountProvider).value ?? 0;
    return Row(
      children: [
        _HeaderAvatar(profile: profile),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                _greeting(DateTime.now()),
                style: const TextStyle(fontSize: 12, color: AppColors.muted, fontWeight: FontWeight.w500),
              ),
              Text(
                'Hello, ${profile.fullName.split(' ').first}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, letterSpacing: -0.3),
              ),
            ],
          ),
        ),
        PressScale(
          label: unread > 0 ? '$unread unread notifications' : 'Notifications',
          onTap: () => context.push('/notifications'),
          child: Container(
            width: 46,
            height: 46,
            decoration: glassDecoration(radius: AppRadius.tile),
            child: Stack(
              alignment: Alignment.center,
              children: [
                const Icon(Icons.notifications_none_rounded, size: 22),
                if (unread > 0) const Positioned(top: 11, right: 12, child: _PulseDot()),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// Gold dot with expanding ring (unread notifications)
class _PulseDot extends StatelessWidget {
  const _PulseDot();

  @override
  Widget build(BuildContext context) {
    return const SizedBox(width: 8, height: 8)
        .animate(onPlay: loop(context))
        .custom(
          duration: 1800.ms,
          builder: (_, v, child) => DecoratedBox(
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: AppColors.gold,
              boxShadow: [
                BoxShadow(
                  color: AppColors.gold.withValues(alpha: 0.55 * (1 - v)),
                  spreadRadius: 9 * v,
                ),
              ],
            ),
            child: child,
          ),
        );
  }
}

/// Rounded-square photo (authenticated download) or gradient initials
class _HeaderAvatar extends ConsumerWidget {
  const _HeaderAvatar({required this.profile});

  final StudentProfile profile;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final radius = BorderRadius.circular(AppRadius.tile);
    final fallback = Container(
      width: 46,
      height: 46,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        gradient: const LinearGradient(colors: [AppColors.primary, Color(0xFFA78BFA)]),
        borderRadius: radius,
        boxShadow: [
          BoxShadow(color: AppColors.primary.withValues(alpha: 0.45), blurRadius: 24, offset: const Offset(0, 8)),
        ],
      ),
      child: Text(profile.initials, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
    );
    final id = profile.photoFileId;
    return Semantics(
      label: 'Profile photo',
      child: id == null
          ? fallback
          : ref
                .watch(photoProvider(id))
                .maybeWhen(
                  data: (bytes) => ClipRRect(
                    borderRadius: radius,
                    child: Image.memory(bytes, width: 46, height: 46, fit: BoxFit.cover),
                  ),
                  orElse: () => fallback,
                ),
    );
  }
}

class _StudentIdCard extends StatelessWidget {
  const _StudentIdCard({required this.profile});

  final StudentProfile profile;

  @override
  Widget build(BuildContext context) {
    return _IdCardShell(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const BrandMark(size: 28),
              const SizedBox(width: 8),
              const Expanded(
                child: BrandName(style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
              ),
              if (profile.isEnrolled)
                const GlassPill('Enrolled', dot: true)
              else
                const GlassPill('Not enrolled', color: AppColors.lavender),
            ],
          ),
          const SizedBox(height: 18),
          const Text(
            'STUDENT ID',
            style: TextStyle(fontSize: 11, letterSpacing: 1.4, color: AppColors.lavender, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 4),
          SelectableText(profile.studentCode, style: AppText.mono()),
          const SizedBox(height: 14),
          _BatchSummary(profile: profile),
          const SizedBox(height: 2),
          Text(profile.homeBranch.name, style: const TextStyle(fontSize: 12, color: AppColors.lavender)),
        ],
      ),
    );
  }
}

class _BatchSummary extends ConsumerWidget {
  const _BatchSummary({required this.profile});

  final StudentProfile profile;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!profile.isEnrolled) {
      return const Text('No active batch', style: TextStyle(color: AppColors.lavender));
    }
    final batches = ref.watch(myBatchesProvider);
    return batches.when(
      loading: () => const GradientProgressBar(gradient: AppColors.goldGradient),
      error: (e, _) => Text(ApiError.from(e).friendly, style: const TextStyle(color: AppColors.lavender)),
      data: (list) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final b in list) ...[
            Text(
              b.courses.map((c) => c.name).join(', '),
              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
            ),
            const SizedBox(height: 2),
            Text(
              '${b.name} · ${b.trainers.isEmpty ? 'Trainer not assigned yet' : b.trainers.join(', ')}',
              style: const TextStyle(color: AppColors.lavender, fontSize: 12),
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
        GlassSectionHeader('Today’s classes', action: 'Timetable', onAction: () => context.push('/timetable')),
        AsyncView(
          value: slots,
          onRetry: () => ref.invalidate(timetableProvider),
          loading: const GradientProgressBar(),
          data: (all) {
            final now = DateTime.now();
            final today = all.where((s) => Dates.ymd(s.day) == Dates.ymd(now)).toList();
            final next = nextClass(all, now);
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (today.isEmpty)
                  GlassCard(
                    child: Text(
                      all.isEmpty ? 'No classes scheduled.' : 'No class today.',
                      style: const TextStyle(color: AppColors.muted, fontSize: 13),
                    ),
                  )
                else
                  for (final (i, s) in today.indexed) ...[if (i > 0) const SizedBox(height: 10), _SlotTile(slot: s)],
                if (next != null && Dates.ymd(next.day) != Dates.ymd(now)) ...[
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(18),
                      gradient: const LinearGradient(colors: [Color(0x24FFB547), Color(0x08FFB547)]),
                      border: Border.all(color: const Color(0x38FFB547)),
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.schedule_rounded, color: AppColors.gold, size: 20),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text.rich(
                            TextSpan(
                              children: [
                                const TextSpan(
                                  text: 'Next class',
                                  style: TextStyle(color: AppColors.gold, fontWeight: FontWeight.w700),
                                ),
                                TextSpan(
                                  text: ' · ${Dates.weekday(next.day)} · ${Dates.hm(next.start)} · ${next.batch.name}',
                                ),
                              ],
                            ),
                            style: const TextStyle(fontSize: 13, color: Color(0xFFFBE3B8)),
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
    final startParts = Dates.hm(slot.start).split(' ');
    final accent = slot.cancelled ? AppColors.danger : AppColors.primarySoft;
    final courses = slot.batch.courses.map((c) => c.name).join(', ');
    return GlassCard(
      child: Row(
        children: [
          Container(
            width: 52,
            height: 52,
            decoration: BoxDecoration(
              color: accent.withValues(alpha: 0.16),
              borderRadius: BorderRadius.circular(AppRadius.tile),
            ),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(
                  startParts.first,
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, height: 1, color: accent),
                ),
                if (startParts.length > 1)
                  Text(
                    startParts[1],
                    style: TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: accent),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  courses.isEmpty ? slot.batch.name : courses,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 2),
                Text(
                  slot.cancelled
                      ? 'Holiday: ${slot.holiday!.title}'
                      : '${Dates.hm(slot.start)} – ${Dates.hm(slot.end)} · ${slot.batch.name}',
                  style: const TextStyle(fontSize: 12, color: AppColors.muted),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          if (slot.cancelled)
            const GlassPill('Cancelled', color: AppColors.danger)
          else if (live)
            const GlassPill('Live', color: AppColors.gold, dot: true)
          else if (done)
            const GlassPill('Completed'),
        ],
      ),
    );
  }
}

class _Overview extends ConsumerWidget {
  const _Overview();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final att = ref.watch(myAttendanceProvider);
    final fees = ref.watch(myFeesProvider);
    final batches = ref.watch(myBatchesProvider);
    final unread = ref.watch(unreadCountProvider);
    String pending(AsyncValue v) => v.isLoading ? '…' : '—';
    final pct = att.value?.overall.pct;
    final courseCount = batches.hasValue
        ? {for (final b in batches.value!) ...b.courses.map((c) => c.id)}.length
        : null;

    final attendance = _OverviewTile(
      onTap: () => context.go('/attendance'),
      leading: _Ring(value: pct == null ? 0 : pct / 100),
      label: 'Attendance',
      value: att.hasValue
          ? (pct == null ? 'Not started' : '${pct.toStringAsFixed(pct % 1 == 0 ? 0 : 1)}%')
          : pending(att),
    );
    final feeTile = GlassCard(
      tint: AppColors.gold,
      onTap: () => context.go('/fees'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const Text('Fees pending', style: TextStyle(fontSize: 12, color: AppColors.goldMuted)),
          const SizedBox(height: 4),
          Text(
            fees.hasValue ? (fees.value!.accounts.isEmpty ? 'No fees' : inr(fees.value!.totalBalance)) : pending(fees),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: AppColors.gold),
          ),
          if (fees.value?.nextDue != null) ...[
            const SizedBox(height: 2),
            Text(
              'Due ${Dates.day(Dates.ymd(fees.value!.nextDue!.inst.dueDate))}',
              style: const TextStyle(fontSize: 11, color: AppColors.goldMuted),
            ),
          ],
        ],
      ),
    );
    final courses = _OverviewTile(
      onTap: () => context.push('/learning'),
      leading: const _IconBox(icon: Icons.menu_book_outlined),
      label: 'My courses',
      value: courseCount == null ? pending(batches) : '$courseCount active',
    );
    final notices = _OverviewTile(
      onTap: () => context.push('/notifications'),
      leading: const _IconBox(icon: Icons.campaign_outlined, color: AppColors.pinkSoft),
      label: 'Notifications',
      value: unread.hasValue ? '${unread.value} new' : pending(unread),
    );

    Widget row(Widget a, Widget b) => IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(child: a),
          const SizedBox(width: 12),
          Expanded(child: b),
        ],
      ),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const GlassSectionHeader('Overview'),
        row(attendance, feeTile),
        const SizedBox(height: 12),
        row(courses, notices),
      ],
    );
  }
}

class _OverviewTile extends StatelessWidget {
  const _OverviewTile({required this.leading, required this.label, required this.value, this.onTap});

  final Widget leading;
  final String label;
  final String value;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return GlassCard(
      onTap: onTap,
      child: Row(
        children: [
          leading,
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(label, style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                const SizedBox(height: 2),
                Text(
                  value,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _IconBox extends StatelessWidget {
  const _IconBox({required this.icon, this.color = AppColors.primarySoft});

  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 42,
      height: 42,
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.16),
        borderRadius: BorderRadius.circular(AppRadius.control),
      ),
      child: Icon(icon, size: 20, color: color),
    );
  }
}

/// Green attendance ring, animates from 0 to [value]
class _Ring extends StatelessWidget {
  const _Ring({required this.value});

  final double value;

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: value.clamp(0, 1)),
      duration: const Duration(milliseconds: 1400),
      curve: Curves.easeOutCubic,
      builder: (_, v, _) => CustomPaint(size: const Size.square(46), painter: _RingPainter(v)),
    );
  }
}

class _RingPainter extends CustomPainter {
  _RingPainter(this.value);

  final double value;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Rect.fromCircle(center: size.center(Offset.zero), radius: size.width / 2 - 2.5);
    final track = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 5
      ..color = const Color(0x1AFFFFFF);
    canvas.drawArc(rect, 0, math.pi * 2, false, track);
    if (value <= 0) return;
    final arc = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 5
      ..strokeCap = StrokeCap.round
      ..color = AppColors.green;
    canvas.drawArc(rect, -math.pi / 2, math.pi * 2 * value, false, arc);
  }

  @override
  bool shouldRepaint(_RingPainter old) => old.value != value;
}

class _FeeSummary extends ConsumerWidget {
  const _FeeSummary();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final fees = ref.watch(myFeesProvider).value;
    if (fees == null || fees.accounts.isEmpty) return const SizedBox.shrink();
    final next = fees.nextDue;

    Widget line(String label, String amount, {bool strong = false}) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        children: [
          Expanded(
            child: Text(label, style: const TextStyle(fontSize: 13, color: AppColors.muted)),
          ),
          Text(
            inr(amount),
            style: TextStyle(
              fontSize: strong ? 15 : 14,
              fontWeight: strong ? FontWeight.w800 : FontWeight.w600,
              color: AppColors.gold,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
        ],
      ),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        GlassSectionHeader('Fee status', action: 'View all', onAction: () => context.go('/fees')),
        GlassCard(
          onTap: () => context.go('/fees'),
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
          child: Column(
            children: [
              line('Total payable', paiseToAmount(fees.totalPayablePaise)),
              line('Paid', paiseToAmount(fees.totalPaidPaise)),
              line('Pending', fees.totalBalance, strong: true),
              if (next != null) ...[
                const Divider(height: 20),
                Row(
                  children: [
                    const Expanded(
                      child: Text('Next installment', style: TextStyle(fontSize: 13, color: AppColors.muted)),
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(
                          inr(next.inst.remaining),
                          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: AppColors.gold),
                        ),
                        Text(
                          'Due ${Dates.day(Dates.ymd(next.inst.dueDate))}',
                          style: TextStyle(
                            fontSize: 12,
                            color: next.inst.status == 'overdue' ? AppColors.danger : AppColors.muted,
                          ),
                        ),
                      ],
                    ),
                  ],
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
        GlassSectionHeader('Announcements', action: 'View all', onAction: () => context.push('/announcements')),
        AsyncView(
          value: list,
          onRetry: () => ref.invalidate(recentAnnouncementsProvider),
          loading: const GradientProgressBar(),
          data: (items) => items.isEmpty
              ? const GlassCard(
                  child: Text('No announcements right now.', style: TextStyle(color: AppColors.muted, fontSize: 13)),
                )
              : Column(
                  children: [
                    for (final (i, a) in items.indexed) ...[
                      if (i > 0) const SizedBox(height: 10),
                      GlassCard(
                        onTap: () => context.push('/announcements'),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Container(
                              width: 8,
                              height: 8,
                              margin: const EdgeInsets.only(top: 6),
                              decoration: const BoxDecoration(color: AppColors.pink, shape: BoxShape.circle),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    a.title,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    '${a.audienceLabel} · ${Dates.relative(a.publishAt)}',
                                    style: const TextStyle(fontSize: 12, color: AppColors.muted),
                                  ),
                                ],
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

class _QuickActions extends StatelessWidget {
  const _QuickActions();

  @override
  Widget build(BuildContext context) {
    final actions = [
      (Icons.receipt_long_outlined, 'Fees', '/fees', AppColors.gold),
      (Icons.calendar_month_outlined, 'Timetable', '/timetable', AppColors.primarySoft),
      (Icons.groups_outlined, 'My batch', '/my-batch', AppColors.greenSoft),
      (Icons.assignment_outlined, 'Admissions', '/admission-requests', AppColors.primarySoft),
      (Icons.campaign_outlined, 'Notices', '/announcements', AppColors.pinkSoft),
      (Icons.support_agent_outlined, 'Help', '/support', AppColors.greenSoft),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const GlassSectionHeader('Quick actions'),
        GridView.count(
          padding: EdgeInsets.zero,
          crossAxisCount: 3,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 12,
          crossAxisSpacing: 12,
          childAspectRatio: 1.05,
          children: [
            for (final (icon, label, path, color) in actions)
              GlassCard(
                padding: const EdgeInsets.all(8),
                // Fees ab tab hai: go; baaki pages push
                onTap: () => path == '/fees' ? context.go(path) : context.push(path),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    _IconBox(icon: icon, color: color),
                    const SizedBox(height: 8),
                    Text(
                      label,
                      textAlign: TextAlign.center,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ],
    );
  }
}
