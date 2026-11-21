import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../shared/widgets/widgets.dart';
import '../../batches/data/batches_repository.dart';
import '../../courses/data/courses_repository.dart';

/// LMS foundation. Enrolled courses + syllabus come from the backend.
/// Lectures, notes, tests and assignments have no backend API yet (Phase 8), so they are
/// shown as clearly labelled "Coming soon" sections. No sample content is ever shown.
class LearningScreen extends ConsumerWidget {
  const LearningScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final batches = ref.watch(myBatchesProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Learning')),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(myBatchesProvider.future),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            const SectionHeader('My courses'),
            AsyncView(
              value: batches,
              onRetry: () => ref.invalidate(myBatchesProvider),
              data: (list) {
                final courses = {
                  for (final b in list)
                    for (final c in b.courses) c.id: c,
                };
                if (courses.isEmpty) {
                  return EmptyState(
                    message: 'You are not enrolled in a course yet',
                    hint: 'Learning materials appear here after admission.',
                    icon: Icons.menu_book_outlined,
                    onRetry: null,
                  );
                }
                return Column(
                  children: [
                    for (final c in courses.values) ...[_EnrolledCourse(courseId: c.id), const SizedBox(height: 10)],
                  ],
                );
              },
            ),
            const SectionHeader('Study materials'),
            const ComingSoon(
              icon: Icons.play_circle_outline,
              title: 'Video lectures',
              description: 'Recorded lectures for your batch, with progress tracking.',
            ),
            const SizedBox(height: 8),
            const ComingSoon(
              icon: Icons.picture_as_pdf_outlined,
              title: 'Notes and PDFs',
              description: 'Class notes and documents shared by your trainer.',
            ),
            const SizedBox(height: 8),
            const ComingSoon(
              icon: Icons.quiz_outlined,
              title: 'Tests and quizzes',
              description: 'Online tests with instructions and your previous results.',
            ),
            const SizedBox(height: 8),
            const ComingSoon(
              icon: Icons.assignment_turned_in_outlined,
              title: 'Assignments',
              description: 'Assignments with due dates, submissions and trainer feedback.',
            ),
            const SizedBox(height: 12),
            Text(
              'These sections will open when your institute starts publishing content.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
            ),
          ],
        ),
      ),
    );
  }
}

class _EnrolledCourse extends ConsumerWidget {
  const _EnrolledCourse({required this.courseId});

  final String courseId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final course = ref.watch(courseProvider(courseId));
    return AsyncView(
      value: course,
      onRetry: () => ref.invalidate(courseProvider(courseId)),
      loading: const LinearProgressIndicator(),
      data: (c) => PaddedCard(
        padding: EdgeInsets.zero,
        child: Theme(
          data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
          child: ExpansionTile(
            leading: const CircleAvatar(
              backgroundColor: SwColors.midnight2,
              child: Icon(Icons.code, color: SwColors.goldDark),
            ),
            title: Text(c.title, style: const TextStyle(fontWeight: FontWeight.w600)),
            subtitle: Text('${c.modules.length} modules · ${c.durationLabel}'),
            childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
            children: [
              if (c.modules.isEmpty)
                Text(
                  'Modules have not been published yet.',
                  style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant),
                )
              else
                for (final (i, m) in c.modules.indexed)
                  ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: Text('${i + 1}.', style: const TextStyle(fontWeight: FontWeight.w600)),
                    title: Text(m.title),
                  ),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(
                  onPressed: () => context.push('/courses/${c.id}'),
                  child: const Text('Course details'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
