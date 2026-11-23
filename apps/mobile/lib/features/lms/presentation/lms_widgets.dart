import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/api/api_x.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../l10n/lms_strings.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/lms_repository.dart';

/// Same rule as the backend (Indic scripts are rejected; content must be English)
final nonEnglish = RegExp('[\u0900-\u0DFF]');
String? englishField(String? v, {bool requiredField = false}) {
  if (requiredField && (v == null || v.trim().isEmpty)) return L.required;
  if (v != null && nonEnglish.hasMatch(v)) return L.englishOnly;
  return null;
}

String fmtDate(Object? iso) => iso == null ? L.notSet : Dates.dateTime(DateTime.parse(iso as String));
String fmtDay(Object? iso) => iso == null ? L.notSet : Dates.day(iso as String);
num asNum(Object? v) => v == null ? 0 : (v is num ? v : num.tryParse(v.toString()) ?? 0);

/// Labels for backend status codes (always text + colour)
String statusLabel(String s) => switch (s) {
  'not_started' => L.notStarted,
  'submitted' => L.submitted,
  'under_review' => L.underReview,
  'reviewed' => L.reviewed,
  'returned' => L.returned,
  'overdue' => L.overdue,
  'draft' => L.stateDraft,
  'scheduled' => L.stateScheduled,
  'active' => L.stateActive,
  'completed' => L.stateCompleted,
  'archived' => L.stateArchived,
  'published' => L.published,
  'graded' => L.graded,
  'in_progress' => L.active,
  _ => s,
};

Color statusColor(String s) => switch (s) {
  'reviewed' || 'graded' || 'active' || 'published' || 'completed' => SwColors.success,
  'submitted' || 'under_review' || 'scheduled' || 'in_progress' => SwColors.indigo,
  'returned' || 'not_started' || 'draft' => SwColors.warning,
  'overdue' => SwColors.danger,
  _ => SwColors.muted,
};

class LmsChip extends StatelessWidget {
  const LmsChip(this.status, {super.key});
  final String status;

  @override
  Widget build(BuildContext context) {
    final c = statusColor(status);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(color: c.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(99)),
      child: Text(
        statusLabel(status),
        style: TextStyle(color: c, fontSize: 12, fontWeight: FontWeight.w600),
      ),
    );
  }
}

class ProgressLine extends StatelessWidget {
  const ProgressLine({super.key, required this.percent, this.label});
  final num percent;
  final String? label;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            if (label != null) Expanded(child: Text(label!, style: Theme.of(context).textTheme.bodySmall)),
            Text(L.percent(percent), style: const TextStyle(fontWeight: FontWeight.w600)),
          ],
        ),
        const SizedBox(height: 6),
        ClipRRect(
          borderRadius: BorderRadius.circular(99),
          child: LinearProgressIndicator(value: (percent / 100).clamp(0, 1).toDouble(), minHeight: 8),
        ),
      ],
    );
  }
}

/// Opens a signed media link (PDF / document / external link) outside the app
Future<void> openMediaLink(BuildContext context, WidgetRef ref, Json media) async {
  final repo = ref.read(lmsRepositoryProvider);
  final url = media['url'] as String?;
  final ext = media['externalUrl'] as String?;
  final uri = url != null ? repo.absolute(url) : (ext != null ? Uri.parse(ext) : null);
  if (uri == null || !await launchUrl(uri, mode: LaunchMode.externalApplication)) {
    if (context.mounted) showSnack(context, L.linkOpenFailed, error: true);
  }
}

/// Saves bytes to a temp file and opens the share sheet (certificates)
Future<void> sharePdf(List<int> bytes, String fileName, String subject) async {
  final dir = await getTemporaryDirectory();
  final f = File('${dir.path}/$fileName');
  await f.writeAsBytes(bytes, flush: true);
  await SharePlus.instance.share(
    ShareParams(
      files: [XFile(f.path, mimeType: 'application/pdf')],
      subject: subject,
    ),
  );
}

/// Pick a file and upload it with a progress dialog. Returns (fileId, fileName) or null.
Future<(String, String)?> pickAndUpload(BuildContext context, WidgetRef ref, {List<String>? extensions}) async {
  final picked = await FilePicker.pickFiles(
    type: extensions == null ? FileType.any : FileType.custom,
    allowedExtensions: extensions,
  );
  final f = picked.isEmpty ? null : picked.first;
  if (f == null || f.path == null || !context.mounted) return null;
  final progress = ValueNotifier<int>(0);
  showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (_) => AlertDialog(
      content: ValueListenableBuilder<int>(
        valueListenable: progress,
        builder: (_, p, _) => Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(L.uploadProgress(p)),
            const SizedBox(height: 12),
            LinearProgressIndicator(value: p / 100),
          ],
        ),
      ),
    ),
  );
  try {
    final id = await ref
        .read(lmsRepositoryProvider)
        .upload(path: f.path, name: f.name, onProgress: (p) => progress.value = p);
    if (context.mounted) Navigator.of(context, rootNavigator: true).pop();
    return (id, f.name);
  } catch (e) {
    if (context.mounted) {
      Navigator.of(context, rootNavigator: true).pop();
      final err = ApiError.from(e);
      showSnack(context, err.code == 'FILE_TOO_LARGE' ? L.fileTooLarge : err.friendly, error: true);
    }
    return null;
  }
}

Future<bool> confirm(BuildContext context, String title, String body, {String ok = 'OK'}) async =>
    await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text(L.cancel)),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(ok)),
        ],
      ),
    ) ??
    false;

/// Paginated list (20 per page) with "Load more" - avoids loading big lists at once
class PagedList extends StatefulWidget {
  const PagedList({super.key, required this.load, required this.itemBuilder, required this.empty, this.header});

  final Future<Paged<Json>> Function(int page) load;
  final Widget Function(BuildContext, Json) itemBuilder;
  final String empty;
  final Widget? header;

  @override
  State<PagedList> createState() => PagedListState();
}

class PagedListState extends State<PagedList> {
  final _items = <Json>[];
  int _page = 0;
  bool _more = true;
  bool _busy = false;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _next();
  }

  Future<void> refresh() async {
    setState(() {
      _items.clear();
      _page = 0;
      _more = true;
      _error = null;
    });
    await _next();
  }

  Future<void> _next() async {
    if (_busy || !_more) return;
    setState(() => _busy = true);
    try {
      final p = await widget.load(_page + 1);
      setState(() {
        _items.addAll(p.items);
        _page = p.page;
        _more = p.hasMore;
        _error = null;
      });
    } catch (e) {
      setState(() => _error = e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: refresh,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          ?widget.header,
          if (_error != null && _items.isEmpty)
            EmptyState(message: ApiError.from(_error!).friendly, icon: Icons.wifi_off, onRetry: refresh)
          else if (!_busy && _items.isEmpty)
            EmptyState(message: widget.empty)
          else
            for (final j in _items)
              Padding(padding: const EdgeInsets.only(bottom: 8), child: widget.itemBuilder(context, j)),
          if (_busy)
            const Padding(
              padding: EdgeInsets.all(16),
              child: Center(child: CircularProgressIndicator()),
            ),
          if (!_busy && _more && _items.isNotEmpty) TextButton(onPressed: _next, child: const Text(L.loadMore)),
        ],
      ),
    );
  }
}
