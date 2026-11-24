import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/api/api_x.dart';
import '../../../core/errors/api_error.dart';
import '../../../l10n/lms_strings.dart';
import '../../../l10n/strings.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/lms_repository.dart';
import 'lecture_screens.dart';
import 'lms_widgets.dart';

Future<void> _run(BuildContext context, Future<void> Function() action, {String? ok}) async {
  try {
    await action();
    if (ok != null && context.mounted) showSnack(context, ok);
  } catch (e) {
    if (context.mounted) showSnack(context, ApiError.from(e).friendly, error: true);
  }
}

Future<DateTime?> pickDateTime(BuildContext context, DateTime? initial) async {
  final now = DateTime.now();
  final d = await showDatePicker(
    context: context,
    initialDate: initial ?? now,
    firstDate: now.subtract(const Duration(days: 1)),
    lastDate: now.add(const Duration(days: 730)),
  );
  if (d == null || !context.mounted) return null;
  final t = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(initial ?? now));
  if (t == null) return null;
  return DateTime(d.year, d.month, d.day, t.hour, t.minute);
}

// =====================================================================
//  Trainer "Learning" tab: my courses and batches
// =====================================================================
class TrainerLmsHomeScreen extends ConsumerWidget {
  const TrainerLmsHomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final courses = ref.watch(staffCoursesProvider);
    return Scaffold(
      appBar: AppBar(title: const Text(L.manageLearning)),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(staffCoursesProvider.future),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            const SectionHeader(L.myCourses),
            AsyncView(
              value: courses,
              onRetry: () => ref.invalidate(staffCoursesProvider),
              data: (list) => list.isEmpty
                  ? const EmptyState(message: S.notAssigned, hint: S.notAssignedHint, icon: Icons.menu_book_outlined)
                  : Column(
                      children: [
                        for (final c in list)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: PaddedCard(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    c['title'] as String,
                                    style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 16),
                                  ),
                                  Text(
                                    '${c['code']} · ${c['lessonCount']} ${L.lessons}',
                                    style: Theme.of(context).textTheme.bodySmall,
                                  ),
                                  const SizedBox(height: 8),
                                  Wrap(
                                    spacing: 8,
                                    children: [
                                      for (final b in (c['batches'] as List).cast<Json>())
                                        ActionChip(
                                          avatar: const Icon(Icons.groups_outlined, size: 18),
                                          label: Text(b['code'] as String),
                                          onPressed: () => context.push('/t/lms/course/${c['id']}?batchId=${b['id']}'),
                                        ),
                                      ActionChip(
                                        avatar: const Icon(Icons.quiz_outlined, size: 18),
                                        label: const Text(L.questionBank),
                                        onPressed: () => context.push('/t/lms/questions/${c['id']}'),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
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

// =====================================================================
//  Course workspace for one batch
// =====================================================================
class TrainerCourseScreen extends ConsumerWidget {
  const TrainerCourseScreen({super.key, required this.courseId, required this.batchId});
  final String courseId;
  final String batchId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final outline = ref.watch(staffOutlineProvider((courseId, batchId)));
    return DefaultTabController(
      length: 6,
      child: Scaffold(
        appBar: AppBar(
          title: Text((outline.value?['course'] as Json?)?['title'] as String? ?? L.lessons),
          bottom: const TabBar(
            isScrollable: true,
            tabs: [
              Tab(text: L.lectures),
              Tab(text: L.lessons),
              Tab(text: L.studyMaterials),
              Tab(text: L.testsAndQuizzes),
              Tab(text: L.assignments),
              Tab(text: L.studentProgress),
            ],
          ),
        ),
        body: TabBarView(
          children: [
            LecturesTab(courseId: courseId, batchId: batchId),
            _LessonsTab(courseId: courseId, batchId: batchId),
            _MaterialsTab(courseId: courseId, batchId: batchId),
            _AssessmentsTab(courseId: courseId, batchId: batchId),
            _AssignmentsTab(courseId: courseId, batchId: batchId),
            PagedList(
              load: (p) =>
                  ref.read(lmsRepositoryProvider).studentsProgress(courseId: courseId, batchId: batchId, page: p),
              empty: L.noStudents,
              itemBuilder: (context, s) => PaddedCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            (s['student'] as Json)['fullName'] as String,
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                        ),
                        if (s['completedAt'] != null) const LmsChip('completed'),
                      ],
                    ),
                    const SizedBox(height: 6),
                    ProgressLine(
                      percent: s['progressPercent'] as int,
                      label: L.lessonsDone(s['completedLessons'] as int, s['totalLessons'] as int),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${L.testsGraded}: ${s['testsGraded']} · ${L.averageScore}: ${s['averageTestPercent'] == null ? '-' : L.percent(asNum(s['averageTestPercent']))} · '
                      '${L.submissions}: ${s['submissions']}',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _LessonsTab extends ConsumerWidget {
  const _LessonsTab({required this.courseId, required this.batchId});
  final String courseId;
  final String batchId;

  Future<void> _addModule(BuildContext context, WidgetRef ref) async {
    final title = await _promptText(context, L.addModule, L.title);
    if (title == null || !context.mounted) return;
    await _run(context, () async {
      await ref.read(lmsRepositoryProvider).createModule(courseId, batchId: batchId, title: title);
      ref.invalidate(staffOutlineProvider((courseId, batchId)));
    });
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final key = (courseId, batchId);
    final outline = ref.watch(staffOutlineProvider(key));
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'module',
        icon: const Icon(Icons.add),
        label: const Text(L.addModule),
        onPressed: () => _addModule(context, ref),
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(staffOutlineProvider(key).future),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
          children: [
            AsyncView(
              value: outline,
              onRetry: () => ref.invalidate(staffOutlineProvider(key)),
              data: (d) {
                final modules = (d['modules'] as List).cast<Json>();
                if (modules.isEmpty) {
                  return const EmptyState(message: L.noModules, hint: L.noModulesHint, icon: Icons.view_list_outlined);
                }
                return Column(
                  children: [
                    for (final m in modules)
                      Card(
                        child: ExpansionTile(
                          initiallyExpanded: true,
                          title: Text(m['title'] as String, style: const TextStyle(fontWeight: FontWeight.w600)),
                          subtitle: Text(
                            m['batchId'] == null ? L.courseWide : '${(m['lessons'] as List).length} ${L.lessons}',
                          ),
                          children: [
                            for (final l in (m['lessons'] as List).cast<Json>())
                              ListTile(
                                title: Text(l['title'] as String),
                                subtitle: Text(_typeLabel(l['lessonType'] as String)),
                                leading: LmsChip(l['status'] as String),
                                trailing: l['batchId'] == null
                                    ? const Tooltip(message: L.readOnlyCourseWide, child: Icon(Icons.lock_outline))
                                    : PopupMenuButton<String>(
                                        onSelected: (v) => _run(context, () async {
                                          final repo = ref.read(lmsRepositoryProvider);
                                          if (v == 'edit') {
                                            await context.push(
                                              '/t/lms/lesson-editor?moduleId=${m['id']}&lessonId=${l['id']}',
                                              extra: l,
                                            );
                                          } else if (v == 'delete') {
                                            if (!await confirm(
                                              context,
                                              L.confirmDelete,
                                              l['title'] as String,
                                              ok: L.delete,
                                            )) {
                                              return;
                                            }
                                            await repo.deleteLesson(l['id'] as String);
                                          } else {
                                            await repo.setLessonPublished(l['id'] as String, v == 'publish');
                                          }
                                          ref.invalidate(staffOutlineProvider(key));
                                        }),
                                        itemBuilder: (_) => [
                                          const PopupMenuItem(value: 'edit', child: Text(L.editLesson)),
                                          PopupMenuItem(
                                            value: l['status'] == 'published' ? 'unpublish' : 'publish',
                                            child: Text(l['status'] == 'published' ? L.unpublish : L.publish),
                                          ),
                                          const PopupMenuItem(value: 'delete', child: Text(L.delete)),
                                        ],
                                      ),
                              ),
                            TextButton.icon(
                              icon: const Icon(Icons.add),
                              label: const Text(L.addLesson),
                              onPressed: () async {
                                await context.push('/t/lms/lesson-editor?moduleId=${m['id']}&batchId=$batchId');
                                ref.invalidate(staffOutlineProvider(key));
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

String _typeLabel(String t) => switch (t) {
  'video' => L.typeVideo,
  'pdf' => L.typePdf,
  'text' => L.typeText,
  'link' => L.typeLink,
  _ => L.typeNote,
};

Future<String?> _promptText(BuildContext context, String title, String label, {int lines = 1}) async {
  final c = TextEditingController();
  final key = GlobalKey<FormState>();
  final v = await showDialog<String>(
    context: context,
    builder: (d) => AlertDialog(
      title: Text(title),
      content: Form(
        key: key,
        child: TextFormField(
          controller: c,
          autofocus: true,
          minLines: lines,
          maxLines: lines + 3,
          decoration: InputDecoration(labelText: label),
          validator: (v) => englishField(v, requiredField: true),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(d), child: const Text(L.cancel)),
        FilledButton(
          onPressed: () => key.currentState!.validate() ? Navigator.pop(d, c.text.trim()) : null,
          child: const Text(L.save),
        ),
      ],
    ),
  );
  c.dispose();
  return v;
}

/// Create / edit a lesson (video upload with progress, PDF, text, link)
class LessonEditorScreen extends ConsumerStatefulWidget {
  const LessonEditorScreen({super.key, required this.moduleId, this.batchId, this.lesson});
  final String moduleId;
  final String? batchId;
  final Json? lesson;

  @override
  ConsumerState<LessonEditorScreen> createState() => _LessonEditorScreenState();
}

class _LessonEditorScreenState extends ConsumerState<LessonEditorScreen> {
  final _form = GlobalKey<FormState>();
  late final _title = TextEditingController(text: widget.lesson?['title'] as String?);
  late final _desc = TextEditingController(text: widget.lesson?['description'] as String?);
  late final _body = TextEditingController(text: widget.lesson?['body'] as String?);
  late final _url = TextEditingController(text: widget.lesson?['externalUrl'] as String?);
  late final _len = TextEditingController(
    text: widget.lesson?['durationSec'] == null ? '' : '${(widget.lesson!['durationSec'] as int) ~/ 60}',
  );
  late String _type = (widget.lesson?['lessonType'] as String?) ?? 'video';
  String? _fileId;
  String? _fileName;
  bool _busy = false;

  bool get _editing => widget.lesson != null;

  @override
  void dispose() {
    for (final c in [_title, _desc, _body, _url, _len]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final mins = int.tryParse(_len.text.trim());
    final body = <String, dynamic>{
      'title': _title.text.trim(),
      if (_desc.text.trim().isNotEmpty) 'description': _desc.text.trim(),
      if (_type == 'text') 'body': _body.text.trim(),
      if ((_type == 'link' || _type == 'video') && _url.text.trim().isNotEmpty) 'externalUrl': _url.text.trim(),
      'fileId': ?_fileId,
      if (_type == 'video' && mins != null && mins > 0) 'durationSec': mins * 60,
    };
    setState(() => _busy = true);
    try {
      final repo = ref.read(lmsRepositoryProvider);
      if (_editing) {
        await repo.updateLesson(widget.lesson!['id'] as String, body);
      } else {
        final l = await repo.createLesson(widget.moduleId, {...body, 'lessonType': _type, 'batchId': ?widget.batchId});
        // Live publish: students see it right away (and get notified)
        await repo.setLessonPublished(l['id'] as String, true);
      }
      if (mounted) {
        showSnack(context, _editing ? L.saved : L.liveForStudents);
        context.pop();
      }
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(_editing ? L.editLesson : L.addLesson)),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (!_editing)
              DropdownButtonFormField<String>(
                initialValue: _type,
                decoration: const InputDecoration(labelText: L.lessonType),
                items: [
                  for (final t in ['video', 'pdf', 'text', 'link'])
                    DropdownMenuItem(value: t, child: Text(_typeLabel(t))),
                ],
                onChanged: (v) => setState(() {
                  _type = v!;
                  _fileId = null;
                  _fileName = null;
                }),
              ),
            TextFormField(
              controller: _title,
              decoration: const InputDecoration(labelText: L.title),
              validator: (v) => englishField(v, requiredField: true),
            ),
            TextFormField(
              controller: _desc,
              decoration: const InputDecoration(labelText: '${L.description} (${L.optional})'),
              maxLines: 3,
              validator: englishField,
            ),
            const SizedBox(height: 12),
            if (_type == 'video' || _type == 'pdf') ...[
              OutlinedButton.icon(
                icon: const Icon(Icons.upload_file),
                label: Text(_fileName ?? (_type == 'video' ? L.videoFile : L.pdfFile)),
                onPressed: () async {
                  final f = await pickAndUpload(context, ref, extensions: _type == 'video' ? ['mp4'] : ['pdf']);
                  if (f != null) {
                    setState(() {
                      _fileId = f.$1;
                      _fileName = f.$2;
                    });
                  }
                },
              ),
            ],
            if (_type == 'video') ...[
              TextFormField(
                controller: _url,
                decoration: const InputDecoration(labelText: L.orVideoLink),
                keyboardType: TextInputType.url,
              ),
              TextFormField(
                controller: _len,
                decoration: const InputDecoration(labelText: L.videoLengthMin),
                keyboardType: TextInputType.number,
              ),
            ],
            if (_type == 'link')
              TextFormField(
                controller: _url,
                decoration: const InputDecoration(labelText: L.linkUrl),
                keyboardType: TextInputType.url,
                validator: (v) => (v == null || !v.trim().startsWith('https://')) ? L.linkUrl : null,
              ),
            if (_type == 'text')
              TextFormField(
                controller: _body,
                decoration: const InputDecoration(labelText: L.lessonContent, alignLabelWithHint: true),
                minLines: 8,
                maxLines: 20,
                validator: (v) => englishField(v, requiredField: true),
              ),
            const SizedBox(height: 16),
            AppButton(label: L.save, icon: Icons.save, busy: _busy, onPressed: _save),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------- materials
class _MaterialsTab extends ConsumerStatefulWidget {
  const _MaterialsTab({required this.courseId, required this.batchId});
  final String courseId;
  final String batchId;

  @override
  ConsumerState<_MaterialsTab> createState() => _MaterialsTabState();
}

class _MaterialsTabState extends ConsumerState<_MaterialsTab> {
  final _list = GlobalKey<PagedListState>();

  Future<void> _add() async {
    final f = await pickAndUpload(
      context,
      ref,
      extensions: ['pdf', 'jpg', 'jpeg', 'png', 'docx', 'pptx', 'xlsx', 'mp4'],
    );
    if (f == null || !mounted) return;
    final title = await _promptText(context, L.addMaterial, L.title);
    if (title == null || !mounted) return;
    final name = f.$2.toLowerCase();
    final kind = name.endsWith('.pdf') ? 'pdf' : (name.endsWith('.mp4') ? 'video' : 'note');
    await _run(context, () async {
      final repo = ref.read(lmsRepositoryProvider);
      final m = await repo.createMaterial({
        'courseId': widget.courseId,
        'batchId': widget.batchId,
        'kind': kind,
        'title': title,
        'fileId': f.$1,
        'downloadable': true,
      });
      await repo.setMaterialPublished(m['id'] as String, true);
      await _list.currentState?.refresh();
    }, ok: L.liveForStudents);
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.read(lmsRepositoryProvider);
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'material',
        icon: const Icon(Icons.upload_file),
        label: const Text(L.addMaterial),
        onPressed: _add,
      ),
      body: PagedList(
        key: _list,
        load: (p) => repo.staffMaterials(courseId: widget.courseId, batchId: widget.batchId, page: p),
        empty: L.noMaterials,
        itemBuilder: (context, m) => PaddedCard(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(m['title'] as String),
            subtitle: Text(_typeLabel(m['kind'] as String)),
            leading: LmsChip(m['status'] as String),
            onTap: () => _run(context, () async {
              final media = await repo.materialMedia(m['id'] as String);
              if (context.mounted) await openMediaLink(context, ref, media);
            }),
            trailing: m['batchId'] == null
                ? const Icon(Icons.lock_outline)
                : PopupMenuButton<String>(
                    onSelected: (v) => _run(context, () async {
                      if (v == 'delete') {
                        if (!await confirm(context, L.confirmDelete, m['title'] as String, ok: L.delete)) return;
                        await repo.deleteMaterial(m['id'] as String);
                      } else {
                        await repo.setMaterialPublished(m['id'] as String, v == 'publish');
                      }
                      await _list.currentState?.refresh();
                    }),
                    itemBuilder: (_) => [
                      PopupMenuItem(
                        value: m['status'] == 'published' ? 'unpublish' : 'publish',
                        child: Text(m['status'] == 'published' ? L.unpublish : L.publish),
                      ),
                      const PopupMenuItem(value: 'delete', child: Text(L.delete)),
                    ],
                  ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------- tests & quizzes
class _AssessmentsTab extends ConsumerWidget {
  const _AssessmentsTab({required this.courseId, required this.batchId});
  final String courseId;
  final String batchId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final listKey = GlobalKey<PagedListState>();
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'test',
        icon: const Icon(Icons.add),
        label: const Text(L.newTest),
        onPressed: () async {
          await context.push('/t/lms/assessment-new?courseId=$courseId&batchId=$batchId');
          await listKey.currentState?.refresh();
        },
      ),
      body: PagedList(
        key: listKey,
        load: (p) => ref.read(lmsRepositoryProvider).staffAssessments(courseId: courseId, page: p),
        empty: L.noTests,
        itemBuilder: (context, a) => PaddedCard(
          onTap: () async {
            await context.push('/t/lms/assessment/${a['id']}');
            await listKey.currentState?.refresh();
          },
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(a['title'] as String, style: const TextStyle(fontWeight: FontWeight.w600)),
                    Text(
                      '${a['kind'] == 'quiz' ? L.kindQuiz : L.kindTest} · ${L.questionsCount(a['questionCount'] as int)} · ${a['attemptCount']} ${L.attempts}',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              LmsChip(a['state'] as String),
            ],
          ),
        ),
      ),
    );
  }
}

class AssessmentFormScreen extends ConsumerStatefulWidget {
  const AssessmentFormScreen({super.key, required this.courseId, required this.batchId});
  final String courseId;
  final String batchId;

  @override
  ConsumerState<AssessmentFormScreen> createState() => _AssessmentFormScreenState();
}

class _AssessmentFormScreenState extends ConsumerState<AssessmentFormScreen> {
  final _form = GlobalKey<FormState>();
  final _title = TextEditingController();
  final _instr = TextEditingController();
  final _duration = TextEditingController(text: '30');
  final _pass = TextEditingController();
  final _attempts = TextEditingController(text: '1');
  String _kind = 'test';
  DateTime? _opens;
  DateTime? _closes;
  bool _shuffle = false;
  bool _showAnswers = false;
  bool _instant = false;
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [_title, _instr, _duration, _pass, _attempts]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      final a = await ref.read(lmsRepositoryProvider).createAssessment({
        'kind': _kind,
        'courseId': widget.courseId,
        'batchId': widget.batchId,
        'title': _title.text.trim(),
        if (_instr.text.trim().isNotEmpty) 'instructions': _instr.text.trim(),
        if (int.tryParse(_duration.text) != null) 'durationMin': int.parse(_duration.text),
        if (num.tryParse(_pass.text) != null) 'passMarks': num.parse(_pass.text),
        'maxAttempts': int.tryParse(_attempts.text) ?? 1,
        if (_opens != null) 'opensAt': _opens!.toUtc().toIso8601String(),
        if (_closes != null) 'closesAt': _closes!.toUtc().toIso8601String(),
        'shuffle': _shuffle,
        'showAnswers': _showAnswers,
        if (_kind == 'quiz') 'immediateFeedback': _instant,
      });
      if (mounted) context.pushReplacement('/t/lms/assessment/${a['id']}');
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(_kind == 'quiz' ? L.newQuiz : L.newTest)),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'test', label: Text(L.kindTest)),
                ButtonSegment(value: 'quiz', label: Text(L.kindQuiz)),
              ],
              selected: {_kind},
              onSelectionChanged: (s) => setState(() {
                _kind = s.first;
                _attempts.text = _kind == 'quiz' ? '5' : '1';
                _showAnswers = _kind == 'quiz';
              }),
            ),
            TextFormField(
              controller: _title,
              decoration: const InputDecoration(labelText: L.title),
              validator: (v) => englishField(v, requiredField: true),
            ),
            TextFormField(
              controller: _instr,
              decoration: const InputDecoration(labelText: L.instructions),
              maxLines: 4,
              validator: englishField,
            ),
            TextFormField(
              controller: _duration,
              decoration: const InputDecoration(labelText: L.durationMinutes),
              keyboardType: TextInputType.number,
            ),
            TextFormField(
              controller: _pass,
              decoration: const InputDecoration(labelText: '${L.passingMarks} (${L.optional})'),
              keyboardType: TextInputType.number,
            ),
            TextFormField(
              controller: _attempts,
              decoration: const InputDecoration(labelText: L.maxAttempts),
              keyboardType: TextInputType.number,
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text(L.startTime),
              subtitle: Text(_opens == null ? L.notSet : fmtDate(_opens!.toUtc().toIso8601String())),
              trailing: const Icon(Icons.edit_calendar),
              onTap: () async {
                final d = await pickDateTime(context, _opens);
                if (d != null) setState(() => _opens = d);
              },
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text(L.endTime),
              subtitle: Text(_closes == null ? L.notSet : fmtDate(_closes!.toUtc().toIso8601String())),
              trailing: const Icon(Icons.edit_calendar),
              onTap: () async {
                final d = await pickDateTime(context, _closes);
                if (d != null) setState(() => _closes = d);
              },
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text(L.shuffleQuestions),
              value: _shuffle,
              onChanged: (v) => setState(() => _shuffle = v),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text(L.showAnswersAfter),
              value: _showAnswers,
              onChanged: (v) => setState(() => _showAnswers = v),
            ),
            if (_kind == 'quiz')
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text(L.instantFeedback),
                value: _instant,
                onChanged: (v) => setState(() => _instant = v),
              ),
            const SizedBox(height: 16),
            AppButton(label: L.save, icon: Icons.save, busy: _busy, onPressed: _save),
          ],
        ),
      ),
    );
  }
}

class TrainerAssessmentScreen extends ConsumerWidget {
  const TrainerAssessmentScreen({super.key, required this.id});
  final String id;

  Future<void> _pickQuestions(BuildContext context, WidgetRef ref, Json a) async {
    final repo = ref.read(lmsRepositoryProvider);
    final bank = <Json>[];
    for (var p = 1; p <= 5; p++) {
      final page = await repo.questions(courseId: a['courseId'] as String, page: p);
      bank.addAll(page.items);
      if (!page.hasMore) break;
    }
    final chosen = {for (final q in (a['questions'] as List).cast<Json>()) (q['question'] as Json)['id'] as String};
    if (!context.mounted) return;
    final result = await showDialog<Set<String>>(
      context: context,
      builder: (d) => StatefulBuilder(
        builder: (d, set) => AlertDialog(
          title: Text('${L.selectQuestions} · ${L.selectedCount(chosen.length)}'),
          content: SizedBox(
            width: double.maxFinite,
            child: bank.isEmpty
                ? const Text(L.noQuestions)
                : ListView(
                    shrinkWrap: true,
                    children: [
                      for (final q in bank)
                        CheckboxListTile(
                          value: chosen.contains(q['id']),
                          title: Text(q['body'] as String, maxLines: 2, overflow: TextOverflow.ellipsis),
                          subtitle: Text('${q['marks']} ${L.marks}'),
                          onChanged: (v) =>
                              set(() => v == true ? chosen.add(q['id'] as String) : chosen.remove(q['id'])),
                        ),
                    ],
                  ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(d), child: const Text(L.cancel)),
            FilledButton(onPressed: () => Navigator.pop(d, chosen), child: const Text(L.saveAndPublish)),
          ],
        ),
      ),
    );
    if (result == null || result.isEmpty || !context.mounted) return;
    await _run(context, () async {
      await repo.setAssessmentQuestions(id, result.toList());
      // Live publish as soon as it has questions
      await repo.publishAssessment(id);
      ref.invalidate(staffAssessmentProvider(id));
    }, ok: L.liveForStudents);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final a = ref.watch(staffAssessmentProvider(id));
    final repo = ref.read(lmsRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: Text(a.value?['title'] as String? ?? L.tests)),
      body: AsyncView(
        value: a,
        onRetry: () => ref.invalidate(staffAssessmentProvider(id)),
        data: (d) {
          final qs = (d['questions'] as List).cast<Json>();
          final draft = d['status'] == 'draft';
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Row(
                children: [
                  Expanded(child: Text(d['kind'] == 'quiz' ? L.kindQuiz : L.kindTest)),
                  LmsChip(d['state'] as String),
                ],
              ),
              InfoRow(L.totalMarks, '${d['totalMarks']}'),
              InfoRow(L.durationMinutes, d['durationMin'] == null ? L.noTimeLimit : '${d['durationMin']}'),
              InfoRow(L.startTime, fmtDate(d['opensAt'])),
              InfoRow(L.endTime, fmtDate(d['closesAt'])),
              const SizedBox(height: 8),
              if (draft) ...[
                OutlinedButton.icon(
                  icon: const Icon(Icons.playlist_add),
                  label: const Text(L.selectQuestions),
                  onPressed: () => _pickQuestions(context, ref, d),
                ),
                const SizedBox(height: 8),
                AppButton(
                  label: L.publish,
                  icon: Icons.publish,
                  onPressed: () => _run(context, () async {
                    await repo.publishAssessment(id);
                    ref.invalidate(staffAssessmentProvider(id));
                  }, ok: L.published),
                ),
              ] else ...[
                if (d['status'] == 'published')
                  OutlinedButton(
                    onPressed: () => _run(context, () async {
                      await repo.closeAssessment(id);
                      ref.invalidate(staffAssessmentProvider(id));
                    }),
                    child: const Text(L.close),
                  ),
                FilledButton.icon(
                  icon: const Icon(Icons.fact_check_outlined),
                  label: const Text(L.studentAttempts),
                  onPressed: () => context.push('/t/lms/assessment/$id/attempts'),
                ),
              ],
              SectionHeader(L.questionsCount(qs.length)),
              for (final q in qs)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: CircleAvatar(child: Text('${q['position']}')),
                  title: Text((q['question'] as Json)['body'] as String),
                  subtitle: Text('${q['marks']} ${L.marks}'),
                ),
            ],
          );
        },
      ),
    );
  }
}

class AttemptsScreen extends ConsumerWidget {
  const AttemptsScreen({super.key, required this.assessmentId});
  final String assessmentId;

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: const Text(L.studentAttempts)),
    body: PagedList(
      load: (p) => ref.read(lmsRepositoryProvider).attempts(assessmentId, page: p),
      empty: L.noAttempts,
      itemBuilder: (context, t) => PaddedCard(
        onTap: () => context.push('/t/lms/attempt/${t['id']}'),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    (t['student'] as Json)['fullName'] as String,
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                  Text(
                    '${(t['student'] as Json)['studentCode']} · ${fmtDate(t['submittedAt'])}${t['autoSubmitted'] == true ? ' · ${L.autoSubmitted}' : ''}',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
            t['needsReview'] == true
                ? const LmsChip('under_review')
                : Text(t['percentage'] == null ? '-' : L.percent(asNum(t['percentage']))),
          ],
        ),
      ),
    ),
  );
}

/// Manual grading for short / long answers
class AttemptReviewScreen extends ConsumerStatefulWidget {
  const AttemptReviewScreen({super.key, required this.attemptId});
  final String attemptId;

  @override
  ConsumerState<AttemptReviewScreen> createState() => _AttemptReviewScreenState();
}

class _AttemptReviewScreenState extends ConsumerState<AttemptReviewScreen> {
  final _marks = <String, TextEditingController>{};
  final _fb = <String, TextEditingController>{};
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [..._marks.values, ..._fb.values]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final answers = <Json>[];
    for (final e in _marks.entries) {
      final m = num.tryParse(e.value.text.trim());
      if (m == null) continue;
      if (englishField(_fb[e.key]!.text) != null) return showSnack(context, L.englishOnly, error: true);
      answers.add({
        'questionId': e.key,
        'marksAwarded': m,
        if (_fb[e.key]!.text.trim().isNotEmpty) 'feedback': _fb[e.key]!.text.trim(),
      });
    }
    if (answers.isEmpty) return;
    setState(() => _busy = true);
    try {
      await ref.read(lmsRepositoryProvider).gradeAttempt(widget.attemptId, answers);
      ref.invalidate(attemptReviewProvider(widget.attemptId));
      if (mounted) showSnack(context, L.saved);
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = ref.watch(attemptReviewProvider(widget.attemptId));
    return Scaffold(
      appBar: AppBar(title: Text((a.value?['student'] as Json?)?['fullName'] as String? ?? L.grade)),
      body: AsyncView(
        value: a,
        onRetry: () => ref.invalidate(attemptReviewProvider(widget.attemptId)),
        data: (d) {
          final qs = (d['questions'] as List).cast<Json>();
          final subjective = qs.where((q) => q['qtype'] == 'short_answer' || q['qtype'] == 'long_answer');
          for (final q in subjective) {
            _marks.putIfAbsent(
              q['id'] as String,
              () => TextEditingController(text: q['marksAwarded'] as String? ?? ''),
            );
            _fb.putIfAbsent(q['id'] as String, () => TextEditingController(text: q['feedback'] as String? ?? ''));
          }
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              PaddedCard(
                child: Text(
                  d['pendingReview'] == true
                      ? L.pendingReview
                      : '${L.score}: ${d['score']} / ${(d['assessment'] as Json)['totalMarks']} (${L.percent(asNum(d['percentage']))})',
                ),
              ),
              for (final q in qs)
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('${q['number']}. ${q['body']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                        if (q['answerText'] != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 6),
                            child: Text('${L.yourAnswer}: ${q['answerText']}'),
                          ),
                        if (q['answerKey'] != null)
                          Text('${L.modelAnswer}: ${q['answerKey']}', style: const TextStyle(color: SwColors.muted)),
                        if (_marks.containsKey(q['id'])) ...[
                          TextField(
                            controller: _marks[q['id']],
                            keyboardType: TextInputType.number,
                            decoration: InputDecoration(labelText: '${L.marks} (max ${q['marks']})'),
                          ),
                          TextField(
                            controller: _fb[q['id']],
                            decoration: const InputDecoration(labelText: L.feedback),
                          ),
                        ] else
                          Text(
                            '${L.marks}: ${q['marksAwarded'] ?? '-'} / ${q['marks']} · ${q['isCorrect'] == true ? L.correct : L.incorrect}',
                          ),
                      ],
                    ),
                  ),
                ),
              if (_marks.isNotEmpty) AppButton(label: L.saveGrades, icon: Icons.save, busy: _busy, onPressed: _save),
            ],
          );
        },
      ),
    );
  }
}

// ---------------------------------------------------------------- question bank
class QuestionBankScreen extends ConsumerWidget {
  const QuestionBankScreen({super.key, required this.courseId});
  final String courseId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final listKey = GlobalKey<PagedListState>();
    final repo = ref.read(lmsRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: const Text(L.questionBank)),
      floatingActionButton: FloatingActionButton.extended(
        icon: const Icon(Icons.add),
        label: const Text(L.newQuestion),
        onPressed: () async {
          await context.push('/t/lms/question-new/$courseId');
          await listKey.currentState?.refresh();
        },
      ),
      body: PagedList(
        key: listKey,
        load: (p) => repo.questions(courseId: courseId, page: p),
        empty: L.noQuestions,
        itemBuilder: (context, q) => PaddedCard(
          child: ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(q['body'] as String, maxLines: 3, overflow: TextOverflow.ellipsis),
            subtitle: Text(
              '${_qTypeLabel(q['qtype'] as String)} · ${q['marks']} ${L.marks}${q['topic'] == null ? '' : ' · ${q['topic']}'}',
            ),
            trailing: IconButton(
              tooltip: L.archive,
              icon: const Icon(Icons.archive_outlined),
              onPressed: () => _run(context, () async {
                await repo.archiveQuestion(q['id'] as String);
                await listKey.currentState?.refresh();
              }),
            ),
          ),
        ),
      ),
    );
  }
}

String _qTypeLabel(String t) => switch (t) {
  'mcq_single' => L.mcqSingle,
  'mcq_multi' => L.mcqMulti,
  'true_false' => L.trueFalse,
  'short_answer' => L.shortAnswer,
  _ => L.longAnswer,
};

class QuestionFormScreen extends ConsumerStatefulWidget {
  const QuestionFormScreen({super.key, required this.courseId});
  final String courseId;

  @override
  ConsumerState<QuestionFormScreen> createState() => _QuestionFormScreenState();
}

class _QuestionFormScreenState extends ConsumerState<QuestionFormScreen> {
  final _form = GlobalKey<FormState>();
  final _body = TextEditingController();
  final _marks = TextEditingController(text: '1');
  final _neg = TextEditingController(text: '0');
  final _topic = TextEditingController();
  final _expl = TextEditingController();
  final _key = TextEditingController();
  final _opts = [TextEditingController(), TextEditingController()];
  final _correct = <int>{0};
  String _type = 'mcq_single';
  String _difficulty = 'medium';
  bool _busy = false;

  bool get _objective => _type == 'mcq_single' || _type == 'mcq_multi' || _type == 'true_false';

  @override
  void dispose() {
    for (final c in [_body, _marks, _neg, _topic, _expl, _key, ..._opts]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      final options = _type == 'true_false'
          ? [
              {'body': 'True', 'isCorrect': _correct.contains(0)},
              {'body': 'False', 'isCorrect': _correct.contains(1)},
            ]
          : [
              for (var i = 0; i < _opts.length; i++)
                if (_opts[i].text.trim().isNotEmpty) {'body': _opts[i].text.trim(), 'isCorrect': _correct.contains(i)},
            ];
      await ref.read(lmsRepositoryProvider).createQuestion({
        'courseId': widget.courseId,
        'qtype': _type,
        'body': _body.text.trim(),
        'marks': num.tryParse(_marks.text) ?? 1,
        'negativeMarks': num.tryParse(_neg.text) ?? 0,
        'difficulty': _difficulty,
        if (_topic.text.trim().isNotEmpty) 'topic': _topic.text.trim(),
        if (_expl.text.trim().isNotEmpty) 'explanation': _expl.text.trim(),
        if (!_objective && _key.text.trim().isNotEmpty) 'answerKey': _key.text.trim(),
        if (_objective) 'options': options,
      });
      if (mounted) {
        showSnack(context, L.saved);
        context.pop();
      }
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _toggle(int i) => setState(() {
    if (_type == 'mcq_multi') {
      _correct.contains(i) ? _correct.remove(i) : _correct.add(i);
    } else {
      _correct
        ..clear()
        ..add(i);
    }
  });

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text(L.newQuestion)),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            DropdownButtonFormField<String>(
              initialValue: _type,
              decoration: const InputDecoration(labelText: L.questionType),
              items: [
                for (final t in ['mcq_single', 'mcq_multi', 'true_false', 'short_answer', 'long_answer'])
                  DropdownMenuItem(value: t, child: Text(_qTypeLabel(t))),
              ],
              onChanged: (v) => setState(() {
                _type = v!;
                _correct
                  ..clear()
                  ..add(0);
              }),
            ),
            TextFormField(
              controller: _body,
              decoration: const InputDecoration(labelText: L.questionText),
              maxLines: 4,
              validator: (v) => englishField(v, requiredField: true),
            ),
            if (_type == 'true_false')
              for (final (i, label) in [(0, 'True'), (1, 'False')])
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text('$label · ${L.correctAnswer}'),
                  value: _correct.contains(i),
                  onChanged: (_) => _toggle(i),
                )
            else if (_objective) ...[
              const SectionHeader(L.options),
              for (var i = 0; i < _opts.length; i++)
                Row(
                  children: [
                    Checkbox(value: _correct.contains(i), onChanged: (_) => _toggle(i)),
                    Expanded(
                      child: TextFormField(
                        controller: _opts[i],
                        decoration: InputDecoration(labelText: L.optionN(i + 1)),
                        validator: (v) => englishField(v, requiredField: i < 2),
                      ),
                    ),
                  ],
                ),
              if (_opts.length < 6)
                TextButton.icon(
                  icon: const Icon(Icons.add),
                  label: const Text(L.addOption),
                  onPressed: () => setState(() => _opts.add(TextEditingController())),
                ),
            ] else
              TextFormField(
                controller: _key,
                decoration: const InputDecoration(labelText: L.modelAnswer),
                maxLines: 3,
                validator: englishField,
              ),
            TextFormField(
              controller: _marks,
              decoration: const InputDecoration(labelText: L.marks),
              keyboardType: TextInputType.number,
            ),
            if (_objective)
              TextFormField(
                controller: _neg,
                decoration: const InputDecoration(labelText: L.negativeMarks),
                keyboardType: TextInputType.number,
              ),
            DropdownButtonFormField<String>(
              initialValue: _difficulty,
              decoration: const InputDecoration(labelText: L.difficulty),
              items: const [
                DropdownMenuItem(value: 'easy', child: Text(L.easy)),
                DropdownMenuItem(value: 'medium', child: Text(L.medium)),
                DropdownMenuItem(value: 'hard', child: Text(L.hard)),
              ],
              onChanged: (v) => setState(() => _difficulty = v!),
            ),
            TextFormField(
              controller: _topic,
              decoration: const InputDecoration(labelText: '${L.topic} (${L.optional})'),
              validator: englishField,
            ),
            TextFormField(
              controller: _expl,
              decoration: const InputDecoration(labelText: '${L.explanation} (${L.optional})'),
              maxLines: 3,
              validator: englishField,
            ),
            const SizedBox(height: 16),
            AppButton(label: L.save, icon: Icons.save, busy: _busy, onPressed: _save),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------- assignments
class _AssignmentsTab extends ConsumerWidget {
  const _AssignmentsTab({required this.courseId, required this.batchId});
  final String courseId;
  final String batchId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final listKey = GlobalKey<PagedListState>();
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'assignment',
        icon: const Icon(Icons.add),
        label: const Text(L.newAssignment),
        onPressed: () async {
          await context.push('/t/lms/assignment-new?courseId=$courseId&batchId=$batchId');
          await listKey.currentState?.refresh();
        },
      ),
      body: PagedList(
        key: listKey,
        load: (p) => ref.read(lmsRepositoryProvider).staffAssignments(courseId: courseId, page: p),
        empty: L.noAssignments,
        itemBuilder: (context, a) => PaddedCard(
          onTap: () async {
            await context.push('/t/lms/assignment/${a['id']}');
            await listKey.currentState?.refresh();
          },
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(a['title'] as String, style: const TextStyle(fontWeight: FontWeight.w600)),
                    Text(
                      '${L.dueOn}: ${fmtDate(a['dueAt'])} · ${L.toReview}: ${a['toReviewCount']}',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              LmsChip(a['status'] as String),
            ],
          ),
        ),
      ),
    );
  }
}

class AssignmentFormScreen extends ConsumerStatefulWidget {
  const AssignmentFormScreen({super.key, required this.courseId, required this.batchId});
  final String courseId;
  final String batchId;

  @override
  ConsumerState<AssignmentFormScreen> createState() => _AssignmentFormScreenState();
}

class _AssignmentFormScreenState extends ConsumerState<AssignmentFormScreen> {
  final _form = GlobalKey<FormState>();
  final _title = TextEditingController();
  final _instr = TextEditingController();
  final _max = TextEditingController(text: '10');
  final _files = <(String, String)>[];
  DateTime? _due;
  bool _resubmit = false;
  bool _late = false;
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [_title, _instr, _max]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    if (_due == null) return showSnack(context, '${L.dueDate}: ${L.required}', error: true);
    setState(() => _busy = true);
    try {
      final repo = ref.read(lmsRepositoryProvider);
      final a = await repo.createAssignment({
        'courseId': widget.courseId,
        'batchId': widget.batchId,
        'title': _title.text.trim(),
        if (_instr.text.trim().isNotEmpty) 'instructions': _instr.text.trim(),
        'dueAt': _due!.toUtc().toIso8601String(),
        'maxMarks': num.tryParse(_max.text) ?? 10,
        'allowResubmit': _resubmit,
        'allowLate': _late,
        'attachmentFileIds': [for (final f in _files) f.$1],
      });
      await repo.publishAssignment(a['id'] as String);
      if (mounted) {
        showSnack(context, L.liveForStudents);
        context.pushReplacement('/t/lms/assignment/${a['id']}');
      }
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text(L.newAssignment)),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextFormField(
              controller: _title,
              decoration: const InputDecoration(labelText: L.title),
              validator: (v) => englishField(v, requiredField: true),
            ),
            TextFormField(
              controller: _instr,
              decoration: const InputDecoration(labelText: L.instructions),
              maxLines: 5,
              validator: englishField,
            ),
            TextFormField(
              controller: _max,
              decoration: const InputDecoration(labelText: L.maxMarks),
              keyboardType: TextInputType.number,
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text(L.dueDate),
              subtitle: Text(_due == null ? L.notSet : fmtDate(_due!.toUtc().toIso8601String())),
              trailing: const Icon(Icons.edit_calendar),
              onTap: () async {
                final d = await pickDateTime(context, _due);
                if (d != null) setState(() => _due = d);
              },
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text(L.allowResubmit),
              value: _resubmit,
              onChanged: (v) => setState(() => _resubmit = v),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text(L.allowLate),
              value: _late,
              onChanged: (v) => setState(() => _late = v),
            ),
            const SectionHeader(L.referenceFiles),
            for (final f in _files)
              ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(Icons.attach_file), title: Text(f.$2)),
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
            const SizedBox(height: 16),
            AppButton(label: L.save, icon: Icons.save, busy: _busy, onPressed: _save),
          ],
        ),
      ),
    );
  }
}

class TrainerAssignmentScreen extends ConsumerStatefulWidget {
  const TrainerAssignmentScreen({super.key, required this.id});
  final String id;

  @override
  ConsumerState<TrainerAssignmentScreen> createState() => _TrainerAssignmentScreenState();
}

class _TrainerAssignmentScreenState extends ConsumerState<TrainerAssignmentScreen> {
  final _list = GlobalKey<PagedListState>();
  Json? _a;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final a = await ref.read(lmsRepositoryProvider).staffAssignments(page: 1);
      final found = a.items.where((x) => x['id'] == widget.id);
      setState(() => _a = found.isEmpty ? null : found.first);
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.read(lmsRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: Text(_a?['title'] as String? ?? L.assignments)),
      body: PagedList(
        key: _list,
        header: _a == null || _a!['status'] != 'draft'
            ? null
            : Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: AppButton(
                  label: L.publish,
                  icon: Icons.publish,
                  onPressed: () => _run(context, () async {
                    await repo.publishAssignment(widget.id);
                    await _load();
                  }, ok: L.published),
                ),
              ),
        load: (p) => repo.submissions(widget.id, page: p),
        empty: L.noStudents,
        itemBuilder: (context, r) {
          final s = r['submission'] as Json?;
          return PaddedCard(
            onTap: s == null
                ? null
                : () async {
                    await context.push('/t/lms/submission/${s['id']}');
                    await _list.currentState?.refresh();
                  },
            child: Row(
              children: [
                Expanded(child: Text((r['student'] as Json)['fullName'] as String)),
                s?['marks'] != null ? Text('${s!['marks']}') : LmsChip(r['status'] as String),
              ],
            ),
          );
        },
      ),
    );
  }
}

class SubmissionReviewScreen extends ConsumerStatefulWidget {
  const SubmissionReviewScreen({super.key, required this.id});
  final String id;

  @override
  ConsumerState<SubmissionReviewScreen> createState() => _SubmissionReviewScreenState();
}

class _SubmissionReviewScreenState extends ConsumerState<SubmissionReviewScreen> {
  final _marks = TextEditingController();
  final _fb = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _marks.dispose();
    _fb.dispose();
    super.dispose();
  }

  Future<void> _act(Future<void> Function() f) async {
    if (englishField(_fb.text) != null) return showSnack(context, L.englishOnly, error: true);
    setState(() => _busy = true);
    await _run(context, () async {
      await f();
      ref.invalidate(submissionProvider(widget.id));
    }, ok: L.saved);
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(submissionProvider(widget.id));
    final repo = ref.read(lmsRepositoryProvider);
    return Scaffold(
      appBar: AppBar(title: Text((s.value?['student'] as Json?)?['fullName'] as String? ?? L.submissions)),
      body: AsyncView(
        value: s,
        onRetry: () => ref.invalidate(submissionProvider(widget.id)),
        data: (d) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Row(
              children: [
                Expanded(child: Text((d['assignment'] as Json)['title'] as String)),
                LmsChip(d['status'] as String),
              ],
            ),
            Text(
              '${L.version(d['version'] as int)} · ${fmtDate(d['submittedAt'])}${d['isLate'] == true ? ' · ${L.lateSubmission}' : ''}',
            ),
            if (d['answerText'] != null)
              Padding(padding: const EdgeInsets.only(top: 8), child: SelectableText(d['answerText'] as String)),
            for (final f in (d['files'] as List).cast<Json>())
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.insert_drive_file_outlined),
                title: Text(f['originalName'] as String),
                onTap: () => _run(context, () async {
                  final media = await repo.submissionFileUrl(widget.id, f['id'] as String);
                  if (context.mounted) await openMediaLink(context, ref, media);
                }),
              ),
            if (d['marks'] != null) InfoRow(L.marks, '${d['marks']} / ${(d['assignment'] as Json)['maxMarks']}'),
            if (d['feedback'] != null) InfoRow(L.feedback, d['feedback'] as String),
            const SizedBox(height: 12),
            if (d['status'] == 'submitted')
              OutlinedButton(
                onPressed: _busy ? null : () => _act(() => repo.startReview(widget.id)),
                child: const Text(L.startReview),
              ),
            if (d['status'] != 'returned') ...[
              TextField(
                controller: _marks,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(labelText: '${L.marks} (max ${(d['assignment'] as Json)['maxMarks']})'),
              ),
              TextField(
                controller: _fb,
                maxLines: 3,
                decoration: const InputDecoration(labelText: L.feedback),
              ),
              const SizedBox(height: 12),
              AppButton(
                label: L.gradeSubmission,
                icon: Icons.grading,
                busy: _busy,
                onPressed: () {
                  final m = num.tryParse(_marks.text.trim());
                  if (m == null) return showSnack(context, '${L.marks}: ${L.required}', error: true);
                  _act(() => repo.gradeSubmission(widget.id, m, _fb.text.trim()));
                },
              ),
              TextButton(
                onPressed: _busy
                    ? null
                    : () {
                        if (_fb.text.trim().length < 2) {
                          return showSnack(context, '${L.feedback}: ${L.required}', error: true);
                        }
                        _act(() => repo.returnSubmission(widget.id, _fb.text.trim()));
                      },
                child: const Text(L.returnForCorrection),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
