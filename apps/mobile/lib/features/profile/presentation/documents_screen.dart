import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../../shared/gallery_permission.dart';

import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../../../app/theme/app_theme.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../shared/widgets/glass.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/profile_repository.dart';
import '../domain/profile.dart';

/// Student uploads admission documents (Aadhaar, marksheet, TC ...). The branch office verifies them.
class MyDocumentsScreen extends ConsumerWidget {
  const MyDocumentsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final docs = ref.watch(myDocumentsProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('My documents')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _upload(context, ref),
        icon: const Icon(Icons.upload_file_rounded),
        label: const Text('Upload'),
      ),
      body: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () async {
          final _ = await ref.refresh(myDocumentsProvider.future);
        },
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
              child: Text(
                'Upload a clear photo or PDF of each document. Your branch office checks it against the original '
                'and marks it verified.',
                style: TextStyle(fontSize: 12.5, height: 1.45, color: AppColors.muted),
              ),
            ),
            const SizedBox(height: 10),
            AsyncView(
              value: docs,
              onRetry: () => ref.invalidate(myDocumentsProvider),
              loading: const SkeletonList(count: 3, height: 76),
              data: (list) => list.isEmpty
                  ? const EmptyState(
                      message: 'No documents yet',
                      hint: 'Tap Upload to add your Aadhaar, marksheet or other documents.',
                      icon: Icons.folder_open_rounded,
                    )
                  : Column(
                      children: [
                        for (final d in list) Padding(padding: const EdgeInsets.only(bottom: 10), child: _DocTile(d)),
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _upload(BuildContext context, WidgetRef ref) async {
    final pick = await showModalBottomSheet<_Pick>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.sheet,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (_) => const _UploadSheet(),
    );
    if (pick == null || !context.mounted) return;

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
              Text('Uploading... $p%'),
              const SizedBox(height: 12),
              LinearProgressIndicator(value: p / 100),
            ],
          ),
        ),
      ),
    );
    try {
      await ref
          .read(profileRepositoryProvider)
          .addDocument(
            docType: pick.docType,
            fileName: pick.name,
            path: pick.path,
            onProgress: (p) => progress.value = p,
          );
      if (context.mounted) Navigator.of(context, rootNavigator: true).pop();
      ref.invalidate(myDocumentsProvider);
      if (context.mounted) showSnack(context, 'Document uploaded. Your branch office will verify it.');
    } catch (e) {
      if (context.mounted) {
        Navigator.of(context, rootNavigator: true).pop();
        final err = ApiError.from(e);
        showSnack(
          context,
          err.code == 'FILE_TOO_LARGE' ? 'File is too large. Try a smaller photo or PDF.' : err.friendly,
          error: true,
        );
      }
    } finally {
      progress.dispose();
    }
  }
}

class _Pick {
  const _Pick(this.docType, this.path, this.name);

  final String docType;
  final String path;
  final String name;
}

/// Choose document type, then camera / gallery / PDF
class _UploadSheet extends StatefulWidget {
  const _UploadSheet();

  @override
  State<_UploadSheet> createState() => _UploadSheetState();
}

class _UploadSheetState extends State<_UploadSheet> {
  String _type = StudentDocument.uploadTypes.first;

  Future<void> _image(ImageSource source) async {
    if (source == ImageSource.gallery && !await ensureGalleryPermission(context)) return;
    if (!mounted) return;
    final x = await ImagePicker().pickImage(source: source, maxWidth: 2000, maxHeight: 2000, imageQuality: 85);
    if (x == null || !mounted) return;
    Navigator.pop(context, _Pick(_type, x.path, x.name));
  }

  Future<void> _pdf() async {
    final picked = await FilePicker.pickFiles(type: FileType.custom, allowedExtensions: const ['pdf']);
    final f = picked.isEmpty ? null : picked.first;
    if (f == null || f.path == null || !mounted) return;
    Navigator.pop(context, _Pick(_type, f.path!, f.name));
  }

  @override
  Widget build(BuildContext context) {
    Widget source(IconData icon, String label, VoidCallback onTap) => Expanded(
      child: PressScale(
        label: label,
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 16),
          decoration: glassDecoration(radius: 16),
          child: Column(
            children: [
              Icon(icon, color: AppColors.primarySoft),
              const SizedBox(height: 6),
              Text(label, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
            ],
          ),
        ),
      ),
    );
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Upload document', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            const SizedBox(height: 14),
            DropdownButtonFormField<String>(
              initialValue: _type,
              decoration: const InputDecoration(labelText: 'Document type'),
              items: [
                for (final t in StudentDocument.uploadTypes)
                  DropdownMenuItem(value: t, child: Text(StudentDocument.labels[t]!)),
              ],
              onChanged: (v) => setState(() => _type = v ?? _type),
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                source(Icons.photo_camera_outlined, 'Camera', () => _image(ImageSource.camera)),
                const SizedBox(width: 10),
                source(Icons.photo_library_outlined, 'Gallery', () => _image(ImageSource.gallery)),
                const SizedBox(width: 10),
                source(Icons.picture_as_pdf_outlined, 'PDF', _pdf),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _DocTile extends ConsumerWidget {
  const _DocTile(this.d);

  final StudentDocument d;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final (color, text, icon) = switch (d.status) {
      'verified' => (AppColors.greenSoft, 'Verified', Icons.verified_rounded),
      'rejected' => (AppColors.dangerSoft, 'Rejected', Icons.error_outline_rounded),
      _ => (AppColors.goldSoft, 'Waiting for verification', Icons.schedule_rounded),
    };
    return PaddedCard(
      onTap: d.canView ? () => _open(context, ref) : null,
      padding: const EdgeInsets.fromLTRB(14, 12, 6, 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: AppColors.primarySoft.withValues(alpha: 0.14),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Icon(
              d.isImage ? Icons.image_outlined : Icons.picture_as_pdf_outlined,
              size: 20,
              color: AppColors.primarySoft,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(d.label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                const SizedBox(height: 2),
                Text(
                  '${Dates.day(d.createdAt)}${d.fileName == null ? '' : ' · ${d.fileName}'}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 11.5, color: AppColors.muted),
                ),
                const SizedBox(height: 6),
                Row(
                  children: [
                    Icon(icon, size: 14, color: color),
                    const SizedBox(width: 4),
                    Text(
                      text,
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: color),
                    ),
                  ],
                ),
                if (d.status == 'rejected' && (d.note ?? '').isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    '“${d.note}” Please upload it again.',
                    style: TextStyle(fontSize: 12, height: 1.4, color: AppColors.muted),
                  ),
                ],
              ],
            ),
          ),
          if (d.canRemove)
            IconButton(
              tooltip: 'Remove',
              icon: Icon(Icons.delete_outline_rounded, size: 20, color: AppColors.navInactive),
              onPressed: () => _remove(context, ref),
            ),
        ],
      ),
    );
  }

  Future<void> _open(BuildContext context, WidgetRef ref) async {
    try {
      final bytes = await ref.read(profileRepositoryProvider).photo(d.fileId);
      if (!context.mounted) return;
      if (d.isImage) {
        await showDialog<void>(
          context: context,
          builder: (c) => Dialog(
            clipBehavior: Clip.antiAlias,
            child: InteractiveViewer(child: Image.memory(bytes, fit: BoxFit.contain)),
          ),
        );
      } else {
        final dir = await getTemporaryDirectory();
        final f = File('${dir.path}/${d.fileName ?? 'document.pdf'}');
        await f.writeAsBytes(bytes, flush: true);
        await SharePlus.instance.share(
          ShareParams(
            files: [XFile(f.path, mimeType: d.mimeType)],
            subject: d.label,
          ),
        );
      }
    } catch (e) {
      if (context.mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    }
  }

  Future<void> _remove(BuildContext context, WidgetRef ref) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Remove document?'),
        content: Text('${d.label} will be removed. You can upload it again.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          TextButton(
            onPressed: () => Navigator.pop(c, true),
            child: Text('Remove', style: TextStyle(color: AppColors.dangerSoft)),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await ref.read(profileRepositoryProvider).removeDocument(d.id);
      ref.invalidate(myDocumentsProvider);
      if (context.mounted) showSnack(context, 'Document removed');
    } catch (e) {
      if (context.mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    }
  }
}
