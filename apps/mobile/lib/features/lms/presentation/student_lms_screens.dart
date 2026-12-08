import 'dart:async';
import 'package:flutter/services.dart';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:video_player/video_player.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/api/api_x.dart';
import '../../../core/errors/api_error.dart';
import '../../../l10n/lms_strings.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/lms_repository.dart';
import 'lms_widgets.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../../app/theme/brand.dart';

// =====================================================================
//  My Learning (student tab)
// =====================================================================
class MyLearningScreen extends ConsumerWidget {
  const MyLearningScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final dash = ref.watch(lmsDashboardProvider);
    return Scaffold(
      appBar: AppBar(title: const Text(L.myLearning)),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(lmsDashboardProvider),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(value: dash, onRetry: () => ref.invalidate(lmsDashboardProvider), data: (d) => _Dashboard(d)),
          ],
        ),
      ),
    );
  }
}

class _Dashboard extends StatelessWidget {
  const _Dashboard(this.d);
  final Json d;

  @override
  Widget build(BuildContext context) {
    final courses = (d['courses'] as List).cast<Json>();
    final tests = (d['upcomingTests'] as List).cast<Json>();
    final asg = (d['pendingAssignments'] as List).cast<Json>();
    final results = (d['recentResults'] as List).cast<Json>();
    final feedback = (d['recentFeedback'] as List).cast<Json>();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        HeroCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(L.overallProgress, style: TextStyle(color: Colors.white70)),
              const SizedBox(height: 6),
              Text(
                L.percent(d['overallPercent'] as int),
                style: const TextStyle(color: Colors.white, fontSize: 32, fontWeight: FontWeight.w700),
              ),
              Text(
                L.lessonsDone(d['completedLessons'] as int, d['totalLessons'] as int),
                style: const TextStyle(color: Colors.white70),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        const Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            _Quick(Icons.videocam_outlined, L.classes, '/learn/classes'),
            _Quick(Icons.quiz_outlined, L.tests, '/learn/tests?kind=test'),
            _Quick(Icons.psychology_outlined, L.quizzes, '/learn/tests?kind=quiz'),
            _Quick(Icons.assignment_outlined, L.assignments, '/learn/assignments'),
            _Quick(Icons.picture_as_pdf_outlined, L.studyMaterials, '/learn/materials'),
            _Quick(Icons.workspace_premium_outlined, L.certificates, '/learn/certificates'),
          ],
        ),
        const SizedBox(height: 16),
        const SectionHeader(L.myCourses),
        if (courses.isEmpty)
          const EmptyState(message: L.noCourses, hint: L.noCoursesHint, icon: Icons.school_outlined)
        else
          for (final c in courses)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: PaddedCard(
                onTap: () => context.push('/learn/course/${c['id']}'),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            c['title'] as String,
                            style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 16),
                          ),
                        ),
                        if (c['completedAt'] != null) const LmsChip('completed'),
                      ],
                    ),
                    const SizedBox(height: 8),
                    ProgressLine(
                      percent: c['progressPercent'] as int,
                      label: L.lessonsDone(c['completedLessons'] as int, c['totalLessons'] as int),
                    ),
                  ],
                ),
              ),
            ),
        const SizedBox(height: 8),
        const SectionHeader(L.upcomingTests),
        if (tests.isEmpty) const Text(L.nothingPending),
        for (final t in tests)
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.quiz_outlined),
            title: Text(t['title'] as String),
            subtitle: Text('${(t['course'] as Json)['title']} · ${L.opens}: ${fmtDate(t['opensAt'])}'),
            onTap: () => context.push('/learn/test/${t['id']}'),
          ),
        const SectionHeader(L.pendingAssignments),
        if (asg.isEmpty) const Text(L.nothingPending),
        for (final a in asg)
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.assignment_outlined),
            title: Text(a['title'] as String),
            subtitle: Text('${L.dueOn}: ${fmtDate(a['dueAt'])}'),
            onTap: () => context.push('/learn/assignment/${a['id']}'),
          ),
        if (results.isNotEmpty) const SectionHeader(L.recentResults),
        for (final r in results)
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(r['passed'] == false ? Icons.cancel_outlined : Icons.check_circle_outline),
            title: Text((r['assessment'] as Json)['title'] as String),
            trailing: Text(L.percent(asNum(r['percentage']))),
            onTap: () => context.push('/learn/result/${r['id']}'),
          ),
        if (feedback.isNotEmpty) const SectionHeader(L.trainerFeedback),
        for (final f in feedback)
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.rate_review_outlined),
            title: Text((f['assignment'] as Json)['title'] as String),
            subtitle: Text((f['feedback'] as String?) ?? statusLabel(f['status'] as String)),
            trailing: f['marks'] == null
                ? LmsChip(f['status'] as String)
                : Text('${f['marks']} / ${(f['assignment'] as Json)['maxMarks']}'),
            onTap: () => context.push('/learn/assignment/${(f['assignment'] as Json)['id']}'),
          ),
      ],
    );
  }
}

class _Quick extends StatelessWidget {
  const _Quick(this.icon, this.label, this.path);
  final IconData icon;
  final String label;
  final String path;

  @override
  Widget build(BuildContext context) =>
      ActionChip(avatar: Icon(icon, size: 18), label: Text(label), onPressed: () => context.push(path));
}

// =====================================================================
//  Course: modules + lessons + completion
// =====================================================================
class StudentCourseScreen extends ConsumerWidget {
  const StudentCourseScreen({super.key, required this.courseId});
  final String courseId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = ref.watch(lmsCourseProvider(courseId));
    return Scaffold(
      appBar: AppBar(title: Text(c.value?['course']?['title'] as String? ?? L.lessons)),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(lmsCompletionProvider(courseId));
          ref.invalidate(lmsCourseProvider(courseId));
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(
              value: c,
              onRetry: () => ref.invalidate(lmsCourseProvider(courseId)),
              data: (d) {
                final modules = (d['modules'] as List).cast<Json>();
                final course = d['course'] as Json;
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (course['description'] != null) Text(course['description'] as String),
                    const SizedBox(height: 12),
                    ProgressLine(
                      percent: d['progressPercent'] as int,
                      label: L.lessonsDone(d['completedLessons'] as int, d['totalLessons'] as int),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        TextButton.icon(
                          icon: const Icon(Icons.picture_as_pdf_outlined),
                          label: Text('${L.studyMaterials} (${d['materialCount']})'),
                          onPressed: () => context.push('/learn/materials?courseId=$courseId'),
                        ),
                      ],
                    ),
                    _CompletionCard(courseId: courseId),
                    const SizedBox(height: 8),
                    if (modules.every((m) => (m['lessons'] as List).isEmpty))
                      const EmptyState(message: L.noLessons, hint: L.noLessonsHint, icon: Icons.menu_book_outlined),
                    for (final m in modules)
                      if ((m['lessons'] as List).isNotEmpty)
                        Card(
                          child: ExpansionTile(
                            initiallyExpanded: true,
                            title: Text(m['title'] as String, style: const TextStyle(fontWeight: FontWeight.w600)),
                            subtitle: m['description'] == null ? null : Text(m['description'] as String),
                            children: [
                              for (final l in (m['lessons'] as List).cast<Json>())
                                ListTile(
                                  leading: Icon(
                                    l['completed'] == true
                                        ? Icons.check_circle
                                        : _lessonIcon(l['lessonType'] as String),
                                    color: l['completed'] == true ? SwColors.success : null,
                                  ),
                                  title: Text(l['title'] as String),
                                  subtitle: Text(l['completed'] == true ? L.completed : L.pending),
                                  onTap: () async {
                                    await context.push('/learn/lesson/${l['id']}');
                                    ref.invalidate(lmsCourseProvider(courseId));
                                    ref.invalidate(lmsCompletionProvider(courseId));
                                  },
                                ),
                            ],
                          ),
                        ),
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}

IconData _lessonIcon(String t) => switch (t) {
  'video' => Icons.play_circle_outline,
  'pdf' => Icons.picture_as_pdf_outlined,
  'link' => Icons.link,
  _ => Icons.article_outlined,
};

class _CompletionCard extends ConsumerStatefulWidget {
  const _CompletionCard({required this.courseId});
  final String courseId;

  @override
  ConsumerState<_CompletionCard> createState() => _CompletionCardState();
}

class _CompletionCardState extends ConsumerState<_CompletionCard> {
  bool _busy = false;

  Future<void> _certificate(Json? existing) async {
    setState(() => _busy = true);
    try {
      final repo = ref.read(lmsRepositoryProvider);
      final cert = existing ?? await repo.requestCertificate(widget.courseId);
      final pdf = await repo.certificatePdf(cert['id'] as String);
      await sharePdf(
        pdf,
        '${cert['certificateNo']}.pdf',
        '${ref.read(brandProvider).name} certificate ${cert['certificateNo']}',
      );
      ref.invalidate(lmsCompletionProvider(widget.courseId));
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = ref.watch(lmsCompletionProvider(widget.courseId));
    return c.when(
      loading: () => const SizedBox.shrink(),
      error: (_, _) => const SizedBox.shrink(),
      data: (d) => PaddedCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              d['completed'] == true ? L.courseCompleted : L.courseCompletion,
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 6),
            for (final r in (d['requirements'] as List).cast<Json>())
              Row(
                children: [
                  Icon(
                    r['met'] == true ? Icons.check_circle : Icons.radio_button_unchecked,
                    size: 18,
                    color: r['met'] == true ? SwColors.success : SwColors.muted,
                  ),
                  const SizedBox(width: 8),
                  Expanded(child: Text(r['label'] as String)),
                  if (r['detail'] != null) Text(r['detail'] as String),
                ],
              ),
            if (d['completed'] == true) ...[
              const SizedBox(height: 10),
              AppButton(
                label: d['certificate'] == null ? L.getCertificate : L.viewCertificate,
                icon: Icons.workspace_premium_outlined,
                busy: _busy,
                onPressed: () => _certificate(d['certificate'] as Json?),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

// =====================================================================
//  Lesson (video / pdf / text / link)
// =====================================================================
class LessonScreen extends ConsumerWidget {
  const LessonScreen({super.key, required this.lessonId});
  final String lessonId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = ref.watch(lmsLessonProvider(lessonId));
    return Scaffold(
      appBar: AppBar(title: Text(l.value?['title'] as String? ?? L.lesson)),
      body: AsyncView(
        value: l,
        onRetry: () => ref.invalidate(lmsLessonProvider(lessonId)),
        data: (d) => _LessonBody(key: ValueKey(lessonId), lesson: d),
      ),
    );
  }
}

class _LessonBody extends ConsumerStatefulWidget {
  const _LessonBody({super.key, required this.lesson});
  final Json lesson;

  @override
  ConsumerState<_LessonBody> createState() => _LessonBodyState();
}

class _LessonBodyState extends ConsumerState<_LessonBody> {
  VideoPlayerController? _video;
  Object? _videoError;
  Timer? _tick;
  int _watched = 0;
  int _sinceSave = 0;
  bool _completed = false;
  bool _busy = false;

  Json get l => widget.lesson;
  String get id => l['id'] as String;

  @override
  void initState() {
    super.initState();
    final p = l['progress'] as Json;
    _completed = p['completed'] == true;
    _watched = p['watchedSec'] as int? ?? 0;
    if (l['lessonType'] == 'video' && l['fileId'] != null) _initVideo(p['positionSec'] as int? ?? 0);
  }

  Future<void> _initVideo(int resumeAt) async {
    try {
      final media = await ref.read(lmsRepositoryProvider).lessonMedia(id);
      final c = VideoPlayerController.networkUrl(ref.read(lmsRepositoryProvider).absolute(media['url'] as String));
      await c.initialize();
      if (resumeAt > 0) await c.seekTo(Duration(seconds: resumeAt));
      if (!mounted) {
        await c.dispose();
        return;
      }
      setState(() => _video = c);
      // count real playing time only (seeking to the end does not count as watching)
      _tick = Timer.periodic(const Duration(seconds: 1), (_) {
        if (_video?.value.isPlaying ?? false) {
          _watched++;
          if (++_sinceSave >= 15) _save();
        }
      });
    } catch (e) {
      if (mounted) setState(() => _videoError = e);
    }
  }

  Future<void> _save({bool complete = false}) async {
    _sinceSave = 0;
    try {
      final r = await ref
          .read(lmsRepositoryProvider)
          .saveProgress(
            id,
            positionSec: _video?.value.position.inSeconds,
            watchedSec: _video == null ? null : _watched,
            completed: complete ? true : null,
          );
      if (mounted && r['completed'] == true && !_completed) {
        setState(() => _completed = true);
        showSnack(context, L.lessonCompleted);
      }
    } catch (e) {
      if (complete && mounted) {
        final err = ApiError.from(e);
        showSnack(context, err.code == 'VIDEO_NOT_WATCHED' ? L.watchToComplete : err.friendly, error: true);
      }
    }
  }

  @override
  void dispose() {
    _tick?.cancel();
    if (_video != null) unawaited(_save());
    _video?.dispose();
    super.dispose();
  }

  Future<void> _open() async {
    setState(() => _busy = true);
    try {
      final media = await ref.read(lmsRepositoryProvider).lessonMedia(id);
      if (mounted) await openMediaLink(context, ref, media);
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final type = l['lessonType'] as String;
    final materials = (l['materials'] as List).cast<Json>();
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          '${(l['course'] as Json)['title']} · ${(l['module'] as Json)['title']}',
          style: Theme.of(context).textTheme.bodySmall,
        ),
        const SizedBox(height: 8),
        if (type == 'video' && l['fileId'] != null) ...[
          if (_videoError != null)
            EmptyState(
              message: L.videoLoadFailed,
              icon: Icons.wifi_off,
              onRetry: () {
                setState(() => _videoError = null);
                _initVideo(0);
              },
            )
          else if (_video == null)
            const AspectRatio(aspectRatio: 16 / 9, child: PageLoader())
          else ...[
            AspectRatio(
              aspectRatio: _video!.value.aspectRatio,
              // Watermark: screen recording share ho toh pata chale kis account se leak hua
              child: Stack(children: [VideoPlayer(_video!), const _ViewerWatermark()]),
            ),
            VideoProgressIndicator(_video!, allowScrubbing: true),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                IconButton(
                  icon: const Icon(Icons.replay_10),
                  onPressed: () => _video!.seekTo(_video!.value.position - const Duration(seconds: 10)),
                ),
                ValueListenableBuilder(
                  valueListenable: _video!,
                  builder: (_, v, _) => IconButton.filled(
                    iconSize: 32,
                    icon: Icon(v.isPlaying ? Icons.pause : Icons.play_arrow),
                    onPressed: () => v.isPlaying ? _video!.pause() : _video!.play(),
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.forward_10),
                  onPressed: () => _video!.seekTo(_video!.value.position + const Duration(seconds: 10)),
                ),
              ],
            ),
          ],
        ],
        if (type == 'video' && l['fileId'] == null)
          AppButton(label: L.openVideo, icon: Icons.open_in_new, busy: _busy, onPressed: _open),
        if (type == 'pdf')
          AppButton(label: L.openPdf, icon: Icons.picture_as_pdf_outlined, busy: _busy, onPressed: _open),
        if (type == 'link') AppButton(label: L.openLink, icon: Icons.open_in_new, busy: _busy, onPressed: _open),
        const SizedBox(height: 12),
        Text(l['title'] as String, style: Theme.of(context).textTheme.titleLarge),
        if (l['description'] != null)
          Padding(padding: const EdgeInsets.only(top: 6), child: Text(l['description'] as String)),
        if (type == 'text' && l['body'] != null)
          Padding(padding: const EdgeInsets.only(top: 12), child: SelectableText(l['body'] as String)),
        const SizedBox(height: 16),
        _completed
            ? const Row(
                children: [
                  Icon(Icons.check_circle, color: SwColors.success),
                  SizedBox(width: 8),
                  Text(L.lessonCompleted),
                ],
              )
            : AppButton(label: L.markComplete, icon: Icons.check, onPressed: () => _save(complete: true)),
        if (materials.isNotEmpty) ...[
          const SizedBox(height: 16),
          const SectionHeader(L.studyMaterials),
          for (final m in materials) _MaterialTile(m),
        ],
        const SizedBox(height: 16),
        Row(
          children: [
            if (l['previousLessonId'] != null)
              TextButton.icon(
                icon: const Icon(Icons.chevron_left),
                label: const Text(L.previous),
                onPressed: () => context.pushReplacement('/learn/lesson/${l['previousLessonId']}'),
              ),
            const Spacer(),
            if (l['nextLessonId'] != null)
              FilledButton.icon(
                icon: const Icon(Icons.chevron_right),
                label: const Text(L.next),
                onPressed: () => context.pushReplacement('/learn/lesson/${l['nextLessonId']}'),
              ),
          ],
        ),
      ],
    );
  }
}

class _MaterialTile extends ConsumerWidget {
  const _MaterialTile(this.m);
  final Json m;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: Icon(_lessonIcon(m['kind'] == 'note' ? 'text' : m['kind'] as String)),
      title: Text(m['title'] as String),
      subtitle: Text(m['downloadable'] == true ? L.download : L.viewOnly),
      trailing: m['viewed'] == true ? const Icon(Icons.check, color: SwColors.success) : null,
      onTap: () async {
        try {
          final repo = ref.read(lmsRepositoryProvider);
          final media = await repo.materialMedia(m['id'] as String);
          unawaited(repo.materialViewed(m['id'] as String));
          if (context.mounted) await openMediaLink(context, ref, media);
        } catch (e) {
          if (context.mounted) showSnack(context, ApiError.from(e).friendly, error: true);
        }
      },
    );
  }
}

class MaterialsScreen extends ConsumerWidget {
  const MaterialsScreen({super.key, this.courseId});
  final String? courseId;

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: const Text(L.studyMaterials)),
    body: PagedList(
      load: (p) => ref.read(lmsRepositoryProvider).materials(courseId: courseId, page: p),
      empty: L.noMaterials,
      itemBuilder: (_, m) => PaddedCard(padding: const EdgeInsets.symmetric(horizontal: 12), child: _MaterialTile(m)),
    ),
  );
}

// =====================================================================
//  Tests & quizzes
// =====================================================================
class StudentAssessmentsScreen extends ConsumerWidget {
  const StudentAssessmentsScreen({super.key, required this.kind});
  final String kind;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final repo = ref.read(lmsRepositoryProvider);
    Widget tab(String bucket) => PagedList(
      key: PageStorageKey('$kind-$bucket'),
      load: (p) => repo.assessments(kind: kind, bucket: bucket, page: p),
      empty: kind == 'quiz' ? L.noQuizzes : L.noTests,
      itemBuilder: (context, a) => PaddedCard(
        onTap: () => context.push('/learn/test/${a['id']}'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(a['title'] as String, style: const TextStyle(fontWeight: FontWeight.w600)),
                ),
                LmsChip(a['state'] as String),
              ],
            ),
            const SizedBox(height: 4),
            Text('${(a['course'] as Json)['title']} · ${L.questionsCount(a['questionCount'] as int)}'),
            Text(
              '${a['durationMin'] == null ? L.noTimeLimit : L.durationMin(a['durationMin'] as int)} · '
              '${L.attempts}: ${L.attemptsLeft(a['attemptsLeft'] as int)}',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
    return DefaultTabController(
      length: 3,
      child: Scaffold(
        appBar: AppBar(
          title: Text(kind == 'quiz' ? L.quizzes : L.tests),
          bottom: const TabBar(
            tabs: [
              Tab(text: L.active),
              Tab(text: L.upcoming),
              Tab(text: L.completed),
            ],
          ),
        ),
        body: TabBarView(children: [tab('active'), tab('upcoming'), tab('completed')]),
      ),
    );
  }
}

class AssessmentDetailScreen extends ConsumerStatefulWidget {
  const AssessmentDetailScreen({super.key, required this.id});
  final String id;

  @override
  ConsumerState<AssessmentDetailScreen> createState() => _AssessmentDetailScreenState();
}

class _AssessmentDetailScreenState extends ConsumerState<AssessmentDetailScreen> {
  bool _busy = false;

  Future<void> _start(Json a) async {
    final resume = a['inProgressAttemptId'] != null;
    if (!resume && !await confirm(context, L.startConfirmTitle, L.startConfirmBody, ok: L.startTest)) return;
    setState(() => _busy = true);
    try {
      final at = await ref.read(lmsRepositoryProvider).startAttempt(widget.id);
      if (!mounted) return;
      await context.push('/learn/attempt/${at['attemptId']}');
      ref.invalidate(lmsAssessmentProvider(widget.id));
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = ref.watch(lmsAssessmentProvider(widget.id));
    return Scaffold(
      appBar: AppBar(title: Text(a.value?['title'] as String? ?? L.tests)),
      body: AsyncView(
        value: a,
        onRetry: () => ref.invalidate(lmsAssessmentProvider(widget.id)),
        data: (d) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Row(
              children: [
                Expanded(child: Text((d['course'] as Json)['title'] as String)),
                LmsChip(d['state'] as String),
              ],
            ),
            const SizedBox(height: 12),
            InfoRow(L.questionsCount(d['questionCount'] as int), ''),
            InfoRow(L.totalMarks, '${d['totalMarks']}'),
            if (d['passMarks'] != null) InfoRow(L.passingMarks, '${d['passMarks']}'),
            InfoRow(
              L.durationMinutes,
              d['durationMin'] == null ? L.noTimeLimit : L.durationMin(d['durationMin'] as int),
            ),
            InfoRow(L.opens, fmtDate(d['opensAt'])),
            InfoRow(L.closes, fmtDate(d['closesAt'])),
            InfoRow(L.attempts, '${d['attemptsUsed']} / ${d['maxAttempts']}'),
            if (d['instructions'] != null) ...[const SectionHeader(L.instructions), Text(d['instructions'] as String)],
            const SizedBox(height: 16),
            if (d['canStart'] == true)
              AppButton(
                label: d['inProgressAttemptId'] != null ? L.resumeTest : L.startTest,
                icon: Icons.play_arrow,
                busy: _busy,
                onPressed: () => _start(d),
              )
            else if (d['blockedReason'] != null)
              Text(d['blockedReason'] as String, textAlign: TextAlign.center),
            for (final t in (d['attempts'] as List).cast<Json>())
              if (t['status'] != 'in_progress')
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text('${L.attempts} ${t['attemptNo']}'),
                  subtitle: Text(fmtDate(t['submittedAt'])),
                  trailing: t['percentage'] != null
                      ? Text(L.percent(asNum(t['percentage'])))
                      : LmsChip(t['status'] as String),
                  onTap: () => context.push('/learn/result/${t['id']}'),
                ),
          ],
        ),
      ),
    );
  }
}

/// Taking a test / quiz. Time comes from the server (remainingSec); the device clock is not trusted.
class AttemptScreen extends ConsumerStatefulWidget {
  const AttemptScreen({super.key, required this.attemptId});
  final String attemptId;

  @override
  ConsumerState<AttemptScreen> createState() => _AttemptScreenState();
}

class _AttemptScreenState extends ConsumerState<AttemptScreen> {
  Json? _data;
  Object? _error;
  int _index = 0;
  final _answers = <String, Json>{};
  final _feedback = <String, Json>{};
  final _text = TextEditingController();
  Timer? _timer;
  final _clock = Stopwatch();
  int? _remainingAtLoad;
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final d = await ref.read(lmsRepositoryProvider).attempt(widget.attemptId);
      if (d['finished'] == true) return _goResult();
      for (final q in (d['questions'] as List).cast<Json>()) {
        if (q['answer'] != null) _answers[q['id'] as String] = q['answer'] as Json;
      }
      _remainingAtLoad = d['remainingSec'] as int?;
      _clock
        ..reset()
        ..start();
      _timer?.cancel();
      if (_remainingAtLoad != null) _timer = Timer.periodic(const Duration(seconds: 1), (_) => _onTick());
      setState(() {
        _data = d;
        _error = null;
        _syncText();
      });
    } catch (e) {
      setState(() => _error = e);
    }
  }

  int? get _remaining =>
      _remainingAtLoad == null ? null : (_remainingAtLoad! - _clock.elapsed.inSeconds).clamp(0, 1 << 30);

  void _onTick() {
    if (!mounted) return;
    if (_remaining == 0) {
      _timer?.cancel();
      showSnack(context, L.timeUp);
      _submit(force: true);
    } else {
      setState(() {});
    }
  }

  List<Json> get _questions => (_data!['questions'] as List).cast<Json>();
  Json get _q => _questions[_index];

  void _syncText() => _text.text = (_answers[_q['id']]?['answerText'] as String?) ?? '';

  Future<void> _save(String qid, {List<String>? options, String? text}) async {
    final prev = _answers[qid];
    setState(() => _answers[qid] = {'selectedOptionIds': options ?? [], 'answerText': text});
    try {
      final r = await ref.read(lmsRepositoryProvider).saveAnswer(widget.attemptId, qid, optionIds: options, text: text);
      if (r['feedback'] != null) setState(() => _feedback[qid] = r['feedback'] as Json);
      if (text != null && mounted) showSnack(context, L.answerSaved);
    } catch (e) {
      final err = ApiError.from(e);
      if (err.code == 'ATTEMPT_EXPIRED' || err.code == 'ATTEMPT_SUBMITTED') return _goResult(message: L.timeUp);
      setState(() => prev == null ? _answers.remove(qid) : _answers[qid] = prev);
      if (mounted) showSnack(context, err.friendly, error: true);
    }
  }

  Future<void> _submit({bool force = false}) async {
    if (_submitting) return;
    final unanswered = _questions.where((q) => !_answers.containsKey(q['id'])).length;
    if (!force && !await confirm(context, L.submitConfirmTitle, L.submitConfirmBody(unanswered), ok: L.submit)) return;
    setState(() => _submitting = true);
    try {
      await ref.read(lmsRepositoryProvider).submitAttempt(widget.attemptId);
      _goResult();
    } catch (e) {
      if (mounted) {
        setState(() => _submitting = false);
        showSnack(context, ApiError.from(e).friendly, error: true);
      }
    }
  }

  void _goResult({String? message}) {
    _timer?.cancel();
    if (!mounted) return;
    if (message != null) showSnack(context, message);
    context.pushReplacement('/learn/result/${widget.attemptId}');
  }

  @override
  void dispose() {
    _timer?.cancel();
    _text.dispose();
    super.dispose();
  }

  String _fmt(int s) => '${(s ~/ 60).toString().padLeft(2, '0')}:${(s % 60).toString().padLeft(2, '0')}';

  @override
  Widget build(BuildContext context) {
    if (_error != null) {
      return Scaffold(
        appBar: AppBar(),
        body: EmptyState(message: ApiError.from(_error!).friendly, onRetry: _load),
      );
    }
    if (_data == null) return const Scaffold(body: PageLoader());
    final q = _q;
    final qid = q['id'] as String;
    final type = q['qtype'] as String;
    final selected = ((_answers[qid]?['selectedOptionIds'] as List?) ?? const []).cast<String>();
    final fb = _feedback[qid];
    final locked = q['locked'] == true || fb != null;
    return Scaffold(
      appBar: AppBar(
        title: Text(_data!['title'] as String),
        actions: [
          if (_remaining != null)
            Center(
              child: Padding(
                padding: const EdgeInsets.only(right: 16),
                child: Text(
                  L.timeLeft(_fmt(_remaining!)),
                  style: TextStyle(fontWeight: FontWeight.w700, color: _remaining! < 60 ? SwColors.danger : null),
                ),
              ),
            ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          SizedBox(
            height: 40,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                for (var i = 0; i < _questions.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(
                      label: Text('${i + 1}'),
                      selected: i == _index,
                      avatar: _answers.containsKey(_questions[i]['id']) ? const Icon(Icons.check, size: 14) : null,
                      onSelected: (_) => setState(() {
                        _index = i;
                        _syncText();
                      }),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Text(L.questionOf(_index + 1, _questions.length), style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 4),
          Text(q['body'] as String, style: Theme.of(context).textTheme.titleMedium),
          Text('${L.marks}: ${q['marks']}', style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 12),
          if (type == 'mcq_multi')
            for (final o in (q['options'] as List).cast<Json>())
              CheckboxListTile(
                value: selected.contains(o['id']),
                title: Text(o['body'] as String),
                onChanged: locked
                    ? null
                    : (v) => _save(
                        qid,
                        options: v == true
                            ? [...selected, o['id'] as String]
                            : selected.where((s) => s != o['id']).toList(),
                      ),
              )
          else if (type == 'mcq_single' || type == 'true_false')
            RadioGroup<String>(
              groupValue: selected.isEmpty ? null : selected.first,
              onChanged: (v) {
                if (!locked && v != null) _save(qid, options: [v]);
              },
              child: Column(
                children: [
                  for (final o in (q['options'] as List).cast<Json>())
                    RadioListTile<String>(value: o['id'] as String, title: Text(o['body'] as String), enabled: !locked),
                ],
              ),
            )
          else ...[
            TextField(
              controller: _text,
              minLines: type == 'long_answer' ? 6 : 2,
              maxLines: type == 'long_answer' ? 12 : 4,
              decoration: const InputDecoration(labelText: L.typeAnswer, border: OutlineInputBorder()),
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: () => _save(qid, text: _text.text),
              child: const Text(L.saveAnswer),
            ),
          ],
          if (fb != null)
            PaddedCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    fb['isCorrect'] == true ? L.correct : L.incorrect,
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      color: fb['isCorrect'] == true ? SwColors.success : SwColors.danger,
                    ),
                  ),
                  if (fb['explanation'] != null) Text('${L.explanation}: ${fb['explanation']}'),
                ],
              ),
            ),
          const SizedBox(height: 16),
          Row(
            children: [
              if (_index > 0)
                TextButton(
                  onPressed: () => setState(() {
                    _index--;
                    _syncText();
                  }),
                  child: const Text(L.previous),
                ),
              const Spacer(),
              if (_index < _questions.length - 1)
                FilledButton(
                  onPressed: () => setState(() {
                    _index++;
                    _syncText();
                  }),
                  child: const Text(L.next),
                ),
            ],
          ),
          const SizedBox(height: 16),
          AppButton(label: L.submit, icon: Icons.send, busy: _submitting, onPressed: () => _submit()),
        ],
      ),
    );
  }
}

class ResultScreen extends ConsumerWidget {
  const ResultScreen({super.key, required this.attemptId});
  final String attemptId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(lmsResultProvider(attemptId));
    return Scaffold(
      appBar: AppBar(title: const Text(L.result)),
      body: AsyncView(
        value: r,
        onRetry: () => ref.invalidate(lmsResultProvider(attemptId)),
        data: (d) {
          if (d['released'] != true) {
            return EmptyState(message: L.submitted, hint: L.resultsOn(fmtDate(d['releaseAt'])), icon: Icons.schedule);
          }
          final qs = (d['questions'] as List).cast<Json>();
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Text((d['assessment'] as Json)['title'] as String, style: Theme.of(context).textTheme.titleLarge),
              const SizedBox(height: 8),
              if (d['pendingReview'] == true)
                const PaddedCard(child: Text(L.pendingReview))
              else
                PaddedCard(
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('${L.score}: ${d['score']} / ${(d['assessment'] as Json)['totalMarks']}'),
                            Text(
                              L.percent(asNum(d['percentage'])),
                              style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w700),
                            ),
                          ],
                        ),
                      ),
                      if (d['passed'] != null)
                        Text(
                          d['passed'] == true ? L.passed : L.failed,
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            color: d['passed'] == true ? SwColors.success : SwColors.danger,
                          ),
                        ),
                    ],
                  ),
                ),
              const SizedBox(height: 8),
              for (final q in qs)
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('${q['number']}. ${q['body']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                        const SizedBox(height: 6),
                        for (final o in (q['options'] as List).cast<Json>())
                          Row(
                            children: [
                              Icon(
                                (q['selectedOptionIds'] as List).contains(o['id'])
                                    ? Icons.radio_button_checked
                                    : Icons.radio_button_unchecked,
                                size: 18,
                                color: o['isCorrect'] == true ? SwColors.success : null,
                              ),
                              const SizedBox(width: 6),
                              Expanded(child: Text(o['body'] as String)),
                              if (o['isCorrect'] == true)
                                const Text(L.correct, style: TextStyle(color: SwColors.success)),
                            ],
                          ),
                        if (q['answerText'] != null) Text('${L.yourAnswer}: ${q['answerText']}'),
                        Text('${L.marksAwarded}: ${q['marksAwarded'] ?? L.pending} / ${q['marks']}'),
                        if (q['feedback'] != null) Text('${L.feedback}: ${q['feedback']}'),
                        if (q['explanation'] != null) Text('${L.explanation}: ${q['explanation']}'),
                      ],
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}

// =====================================================================
//  Assignments
// =====================================================================
class StudentAssignmentsScreen extends ConsumerWidget {
  const StudentAssignmentsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final repo = ref.read(lmsRepositoryProvider);
    Widget tab(String filter) => PagedList(
      key: PageStorageKey('asg-$filter'),
      load: (p) => repo.myAssignments(filter: filter, page: p),
      empty: L.noAssignments,
      itemBuilder: (context, a) => PaddedCard(
        onTap: () => context.push('/learn/assignment/${a['id']}'),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(a['title'] as String, style: const TextStyle(fontWeight: FontWeight.w600)),
                  Text('${L.dueOn}: ${fmtDate(a['dueAt'])}', style: Theme.of(context).textTheme.bodySmall),
                ],
              ),
            ),
            a['myMarks'] != null ? Text('${a['myMarks']} / ${a['maxMarks']}') : LmsChip(a['myStatus'] as String),
          ],
        ),
      ),
    );
    return DefaultTabController(
      length: 3,
      child: Scaffold(
        appBar: AppBar(
          title: const Text(L.assignments),
          bottom: const TabBar(
            tabs: [
              Tab(text: L.pendingTab),
              Tab(text: L.submittedTab),
              Tab(text: L.reviewedTab),
            ],
          ),
        ),
        body: TabBarView(children: [tab('pending'), tab('submitted'), tab('reviewed')]),
      ),
    );
  }
}

class StudentAssignmentScreen extends ConsumerStatefulWidget {
  const StudentAssignmentScreen({super.key, required this.id});
  final String id;

  @override
  ConsumerState<StudentAssignmentScreen> createState() => _StudentAssignmentScreenState();
}

class _StudentAssignmentScreenState extends ConsumerState<StudentAssignmentScreen> {
  final _files = <(String, String)>[];
  final _text = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _openFile(Future<Json> Function() link) async {
    try {
      final m = await link();
      if (mounted) await openMediaLink(context, ref, m);
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    }
  }

  Future<void> _submit() async {
    if (_files.isEmpty && _text.text.trim().isEmpty) return showSnack(context, L.emptySubmission, error: true);
    setState(() => _busy = true);
    try {
      await ref
          .read(lmsRepositoryProvider)
          .submitAssignment(widget.id, fileIds: [for (final f in _files) f.$1], text: _text.text);
      if (!mounted) return;
      showSnack(context, L.submissionSent);
      _files.clear();
      _text.clear();
      ref.invalidate(lmsAssignmentProvider(widget.id));
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = ref.watch(lmsAssignmentProvider(widget.id));
    final repo = ref.read(lmsRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: Text(a.value?['title'] as String? ?? L.assignments)),
      body: AsyncView(
        value: a,
        onRetry: () => ref.invalidate(lmsAssignmentProvider(widget.id)),
        data: (d) {
          final sub = d['submission'] as Json?;
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Row(
                children: [
                  Expanded(child: Text('${L.dueOn}: ${fmtDate(d['dueAt'])}')),
                  LmsChip(d['myStatus'] as String),
                ],
              ),
              InfoRow(L.maxMarks, '${d['maxMarks']}'),
              if (d['instructions'] != null) ...[
                const SectionHeader(L.instructions),
                Text(d['instructions'] as String),
              ],
              if ((d['attachments'] as List).isNotEmpty) const SectionHeader(L.referenceFiles),
              for (final f in (d['attachments'] as List).cast<Json>())
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.attach_file),
                  title: Text(f['originalName'] as String),
                  onTap: () => _openFile(() => repo.attachmentUrl(widget.id, f['id'] as String)),
                ),
              if (sub != null) ...[
                const SectionHeader(L.yourSubmission),
                Text(
                  '${L.version(sub['version'] as int)} · ${fmtDate(sub['submittedAt'])}${sub['isLate'] == true ? ' · ${L.lateSubmission}' : ''}',
                ),
                if (sub['answerText'] != null)
                  Padding(padding: const EdgeInsets.only(top: 6), child: Text(sub['answerText'] as String)),
                for (final f in (sub['files'] as List).cast<Json>())
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.insert_drive_file_outlined),
                    title: Text(f['originalName'] as String),
                    onTap: () => _openFile(() => repo.submissionFileUrl(sub['id'] as String, f['id'] as String)),
                  ),
                if (sub['marks'] != null) InfoRow(L.marks, '${sub['marks']} / ${d['maxMarks']}'),
                if (sub['feedback'] != null) InfoRow(L.feedback, sub['feedback'] as String),
              ],
              if (d['canSubmit'] == true) ...[
                const SizedBox(height: 16),
                for (final f in _files)
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.insert_drive_file_outlined),
                    title: Text(f.$2),
                    trailing: IconButton(
                      icon: const Icon(Icons.close),
                      onPressed: () => setState(() => _files.remove(f)),
                    ),
                  ),
                OutlinedButton.icon(
                  icon: const Icon(Icons.attach_file),
                  label: const Text(L.addFile),
                  onPressed: () async {
                    final f = await pickAndUpload(
                      context,
                      ref,
                      extensions: ['pdf', 'jpg', 'jpeg', 'png', 'docx', 'pptx', 'xlsx'],
                    );
                    if (f != null) setState(() => _files.add(f));
                  },
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _text,
                  minLines: 3,
                  maxLines: 8,
                  decoration: const InputDecoration(labelText: L.writeAnswer, border: OutlineInputBorder()),
                ),
                const SizedBox(height: 12),
                AppButton(
                  label: sub == null ? L.submitAssignment : L.resubmit,
                  icon: Icons.send,
                  busy: _busy,
                  onPressed: _submit,
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}

// =====================================================================
//  Certificates
// =====================================================================
class CertificatesScreen extends ConsumerWidget {
  const CertificatesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = ref.watch(lmsCertificatesProvider);
    return Scaffold(
      appBar: AppBar(title: const Text(L.certificates)),
      body: AsyncView(
        value: c,
        onRetry: () => ref.invalidate(lmsCertificatesProvider),
        data: (list) => list.isEmpty
            ? const EmptyState(
                message: L.noCertificates,
                hint: L.noCertificatesHint,
                icon: Icons.workspace_premium_outlined,
              )
            : ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  for (final x in list)
                    PaddedCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            (x['course'] as Json)['title'] as String,
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          InfoRow(L.certificateNo, x['certificateNo'] as String),
                          InfoRow(L.verificationCode, x['verifyCode'] as String),
                          InfoRow(L.completedOn, fmtDay((x['completion'] as Json)['completedAt'])),
                          TextButton.icon(
                            icon: const Icon(Icons.share),
                            label: const Text(L.sharePdf),
                            onPressed: () async {
                              try {
                                final pdf = await ref.read(lmsRepositoryProvider).certificatePdf(x['id'] as String);
                                await sharePdf(
                                  pdf,
                                  '${x['certificateNo']}.pdf',
                                  '${ref.read(brandProvider).name} certificate ${x['certificateNo']}',
                                );
                              } catch (e) {
                                if (context.mounted) showSnack(context, ApiError.from(e).friendly, error: true);
                              }
                            },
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

/// Video par halka, har 15 second jagah badalne wala watermark (login email / phone).
/// Kati hui recording mein bhi dikhta hai, isliye leak karne wala pehchana ja sakta hai.
class _ViewerWatermark extends ConsumerStatefulWidget {
  const _ViewerWatermark();

  @override
  ConsumerState<_ViewerWatermark> createState() => _ViewerWatermarkState();
}

class _ViewerWatermarkState extends ConsumerState<_ViewerWatermark> {
  static const _spots = [
    Alignment(-0.8, -0.8),
    Alignment(0.7, -0.6),
    Alignment(0, 0.1),
    Alignment(-0.6, 0.7),
    Alignment(0.75, 0.75),
  ];
  Timer? _timer;
  int _i = 0;

  static const _secure = MethodChannel('syntaxworld/secure_screen');

  /// Android: video dikhte waqt screenshot / screen recording band. Doosre platform par chup.
  static void _setSecure(bool on) {
    _secure.invokeMethod<void>(on ? 'on' : 'off').catchError((_) {});
  }

  @override
  void initState() {
    super.initState();
    _setSecure(true);
    _timer = Timer.periodic(const Duration(seconds: 15), (_) {
      if (mounted) setState(() => _i = (_i + 1) % _spots.length);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _setSecure(false);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final a = ref.watch(authControllerProvider);
    if (a is! SignedIn) return const SizedBox.shrink();
    final s = a.session;
    final label = s.email ?? s.phone ?? s.userId.substring(0, 8);
    return IgnorePointer(
      child: AnimatedAlign(
        duration: const Duration(milliseconds: 800),
        alignment: _spots[_i],
        child: Padding(
          padding: const EdgeInsets.all(8),
          child: Text(
            label,
            style: const TextStyle(
              color: Color(0x59FFFFFF),
              fontSize: 12,
              fontWeight: FontWeight.w600,
              shadows: [Shadow(color: Color(0x59000000), blurRadius: 2)],
            ),
          ),
        ),
      ),
    );
  }
}
