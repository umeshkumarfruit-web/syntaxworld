import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/api/api_x.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../l10n/lms_strings.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/lms_repository.dart';
import 'lms_widgets.dart';
import 'trainer_lms_screens.dart' show pickDateTime;

Future<void> _run(BuildContext context, Future<void> Function() action, {String? ok}) async {
  try {
    await action();
    if (ok != null && context.mounted) showSnack(context, ok);
  } catch (e) {
    if (context.mounted) showSnack(context, ApiError.from(e).friendly, error: true);
  }
}

Future<void> _play(BuildContext context, WidgetRef ref, String materialId, {bool markViewed = false}) =>
    _run(context, () async {
      final repo = ref.read(lmsRepositoryProvider);
      final media = await repo.materialMedia(materialId);
      if (markViewed) unawaited(repo.materialViewed(materialId));
      if (context.mounted) await openMediaLink(context, ref, media);
    });

String _when(Json l) {
  final at = DateTime.parse(l['scheduledAt'] as String);
  final d = l['durationMin'] as int?;
  return d == null ? Dates.dateTime(at) : '${Dates.dateTime(at)} · ${L.lectureMins(d)}';
}

bool _isUpcoming(Json l) => DateTime.parse(l['scheduledAt'] as String).isAfter(DateTime.now());

// =====================================================================
//  Trainer: "Lectures" tab of a batch's course
// =====================================================================
class LecturesTab extends ConsumerWidget {
  const LecturesTab({super.key, required this.courseId, required this.batchId});
  final String courseId;
  final String batchId;

  Future<void> _schedule(BuildContext context, WidgetRef ref) async {
    final form = await showDialog<(String, int?)>(context: context, builder: (_) => const _LectureDialog());
    if (form == null || !context.mounted) return;
    final at = await pickDateTime(context, DateTime.now().add(const Duration(hours: 1)));
    if (at == null || !context.mounted) return;
    await _run(context, () async {
      await ref
          .read(lmsRepositoryProvider)
          .createLecture(batchId: batchId, title: form.$1, scheduledAt: at, durationMin: form.$2);
      ref.invalidate(staffLecturesProvider(batchId));
    }, ok: L.lectureScheduled);
  }

  /// Ready recording: title -> pick MP4 (upload) -> lecture "now" + recording, live for the batch
  Future<void> _uploadVideo(BuildContext context, WidgetRef ref) async {
    final form = await showDialog<(String, int?)>(
      context: context,
      builder: (_) => const _LectureDialog(title: L.uploadVideoLecture),
    );
    if (form == null || !context.mounted) return;
    final f = await pickAndUpload(context, ref, extensions: ['mp4']);
    if (f == null || !context.mounted) return;
    await _run(context, () async {
      final repo = ref.read(lmsRepositoryProvider);
      final l = await repo.createLecture(
        batchId: batchId,
        title: form.$1,
        scheduledAt: DateTime.now(),
        durationMin: form.$2,
      );
      await repo.setLectureRecording(l['id'] as String, fileId: f.$1, courseId: courseId);
      ref.invalidate(staffLecturesProvider(batchId));
    }, ok: L.liveForStudents);
  }

  Future<void> _add(BuildContext context, WidgetRef ref) async {
    final v = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (d) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.video_call_outlined),
              title: const Text(L.uploadVideoLecture),
              subtitle: const Text(L.uploadVideoLectureHint),
              onTap: () => Navigator.pop(d, 'video'),
            ),
            ListTile(
              leading: const Icon(Icons.event_available_outlined),
              title: const Text(L.scheduleLecture),
              subtitle: const Text(L.scheduleLectureHint),
              onTap: () => Navigator.pop(d, 'schedule'),
            ),
          ],
        ),
      ),
    );
    if (!context.mounted) return;
    if (v == 'video') {
      await _uploadVideo(context, ref);
    } else if (v == 'schedule') {
      await _schedule(context, ref);
    }
  }

  Future<void> _action(BuildContext context, WidgetRef ref, Json l, String v) async {
    final repo = ref.read(lmsRepositoryProvider);
    final id = l['id'] as String;
    final rec = l['recording'] as Json?;
    switch (v) {
      case 'upload':
        final f = await pickAndUpload(context, ref, extensions: ['mp4']);
        if (f == null || !context.mounted) return;
        await _run(
          context,
          () => repo.setLectureRecording(id, fileId: f.$1, courseId: courseId),
          ok: L.recordingAdded,
        );
      case 'link':
        final url = await showDialog<String>(context: context, builder: (_) => const _LinkDialog());
        if (url == null || !context.mounted) return;
        await _run(
          context,
          () => repo.setLectureRecording(id, externalUrl: url, courseId: courseId),
          ok: L.recordingAdded,
        );
      case 'watch':
        if (rec != null) await _play(context, ref, rec['materialId'] as String);
        return;
      case 'remove':
        if (!await confirm(context, L.removeRecording, l['title'] as String, ok: L.delete)) return;
        if (!context.mounted) return;
        await _run(context, () => repo.removeLectureRecording(id), ok: L.saved);
      case 'time':
        final at = await pickDateTime(context, DateTime.parse(l['scheduledAt'] as String).toLocal());
        if (at == null || !context.mounted) return;
        await _run(context, () => repo.updateLecture(id, {'scheduledAt': at.toUtc().toIso8601String()}), ok: L.saved);
      case 'delete':
        if (!await confirm(context, L.confirmDelete, l['title'] as String, ok: L.delete)) return;
        if (!context.mounted) return;
        await _run(context, () => repo.deleteLecture(id), ok: L.saved);
    }
    ref.invalidate(staffLecturesProvider(batchId));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final lectures = ref.watch(staffLecturesProvider(batchId));
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'lecture',
        icon: const Icon(Icons.add),
        label: const Text(L.lectures),
        onPressed: () => _add(context, ref),
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(staffLecturesProvider(batchId).future),
        child: AsyncView<List<Json>>(
          value: lectures,
          onRetry: () => ref.invalidate(staffLecturesProvider(batchId)),
          data: (rows) => rows.isEmpty
              ? ListView(
                  children: const [
                    EmptyState(message: L.noLectures, hint: L.noLecturesHint, icon: Icons.videocam_outlined),
                  ],
                )
              : ListView.builder(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
                  itemCount: rows.length,
                  itemBuilder: (context, i) {
                    final l = rows[i];
                    final rec = l['recording'] as Json?;
                    return PaddedCard(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                      child: ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: Icon(
                          rec != null ? Icons.play_circle_outline : Icons.videocam_outlined,
                          color: rec != null ? SwColors.success : null,
                        ),
                        title: Text(l['title'] as String),
                        subtitle: Text('${_when(l)}\n${rec != null ? L.recording : L.noRecording}'),
                        isThreeLine: true,
                        onTap: rec != null ? () => _play(context, ref, rec['materialId'] as String) : null,
                        trailing: PopupMenuButton<String>(
                          onSelected: (v) => _action(context, ref, l, v),
                          itemBuilder: (_) => [
                            const PopupMenuItem(value: 'upload', child: Text(L.uploadRecording)),
                            const PopupMenuItem(value: 'link', child: Text(L.addRecordingLink)),
                            if (rec != null) ...const [
                              PopupMenuItem(value: 'watch', child: Text(L.watchRecording)),
                              PopupMenuItem(value: 'remove', child: Text(L.removeRecording)),
                            ],
                            const PopupMenuItem(value: 'time', child: Text(L.changeTime)),
                            const PopupMenuItem(value: 'delete', child: Text(L.delete)),
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
      ),
    );
  }
}

class _LectureDialog extends StatefulWidget {
  const _LectureDialog({this.title = L.scheduleLecture});
  final String title;

  @override
  State<_LectureDialog> createState() => _LectureDialogState();
}

class _LectureDialogState extends State<_LectureDialog> {
  final _key = GlobalKey<FormState>();
  final _title = TextEditingController();
  final _mins = TextEditingController(text: '60');

  @override
  void dispose() {
    _title.dispose();
    _mins.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: Form(
      key: _key,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextFormField(
            controller: _title,
            autofocus: true,
            decoration: const InputDecoration(labelText: L.lectureTitle),
            validator: (v) => (v ?? '').trim().length < 2 ? L.required : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _mins,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: L.durationMinutes),
            validator: (v) {
              final n = int.tryParse((v ?? '').trim());
              return n == null || n < 5 || n > 600 ? L.required : null;
            },
          ),
        ],
      ),
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text(L.cancel)),
      FilledButton(
        onPressed: () {
          if (!_key.currentState!.validate()) return;
          Navigator.pop(context, (_title.text.trim(), int.parse(_mins.text.trim())));
        },
        child: const Text(L.next),
      ),
    ],
  );
}

class _LinkDialog extends StatefulWidget {
  const _LinkDialog();

  @override
  State<_LinkDialog> createState() => _LinkDialogState();
}

class _LinkDialogState extends State<_LinkDialog> {
  final _key = GlobalKey<FormState>();
  final _url = TextEditingController();

  @override
  void dispose() {
    _url.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text(L.addRecordingLink),
    content: Form(
      key: _key,
      child: TextFormField(
        controller: _url,
        autofocus: true,
        keyboardType: TextInputType.url,
        decoration: const InputDecoration(labelText: L.recordingLink),
        validator: (v) => (v ?? '').trim().startsWith('https://') ? null : L.recordingLink,
      ),
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text(L.cancel)),
      FilledButton(
        onPressed: () {
          if (_key.currentState!.validate()) Navigator.pop(context, _url.text.trim());
        },
        child: const Text(L.save),
      ),
    ],
  );
}

// =====================================================================
//  Student: classes of my batches and their recordings
// =====================================================================
class StudentLecturesScreen extends ConsumerWidget {
  const StudentLecturesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final lectures = ref.watch(lmsStudentLecturesProvider);
    return Scaffold(
      appBar: AppBar(title: const Text(L.classes)),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(lmsStudentLecturesProvider.future),
        child: AsyncView<List<Json>>(
          value: lectures,
          onRetry: () => ref.invalidate(lmsStudentLecturesProvider),
          data: (rows) {
            if (rows.isEmpty) {
              return ListView(
                children: const [
                  EmptyState(message: L.noLectures, hint: L.noLecturesHint, icon: Icons.videocam_outlined),
                ],
              );
            }
            final upcoming = rows.where(_isUpcoming).toList().reversed.toList();
            final past = rows.where((l) => !_isUpcoming(l)).toList();
            Widget tile(Json l) {
              final rec = l['recording'] as Json?;
              final batch = l['batch'] as Json;
              final trainer = l['trainer'] as Json;
              return PaddedCard(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                child: ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(
                    rec != null ? Icons.play_circle_fill : Icons.event_outlined,
                    color: rec != null ? SwColors.success : null,
                  ),
                  title: Text(l['title'] as String),
                  subtitle: Text('${_when(l)}\n${batch['name']} · ${trainer['fullName']}'),
                  isThreeLine: true,
                  trailing: rec != null ? const Text(L.watchRecording) : null,
                  onTap: rec != null ? () => _play(context, ref, rec['materialId'] as String, markViewed: true) : null,
                ),
              );
            }

            return ListView(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
              children: [
                if (upcoming.isNotEmpty) ...[const SectionHeader(L.upcoming), for (final l in upcoming) tile(l)],
                if (past.isNotEmpty) ...[const SectionHeader(L.past), for (final l in past) tile(l)],
              ],
            );
          },
        ),
      ),
    );
  }
}
