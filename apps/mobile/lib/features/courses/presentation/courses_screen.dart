import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/courses_repository.dart';
import '../domain/course.dart';

class CoursesScreen extends ConsumerStatefulWidget {
  const CoursesScreen({super.key});

  @override
  ConsumerState<CoursesScreen> createState() => _CoursesScreenState();
}

class _CoursesScreenState extends ConsumerState<CoursesScreen> {
  late final _search = TextEditingController(text: ref.read(courseSearchProvider));

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final courses = ref.watch(coursesProvider);
    final requests = ref.watch(admissionRequestsProvider).value ?? const [];
    final pendingIds = {for (final r in requests.where((r) => r.pending)) r.courseId};
    return Scaffold(
      appBar: AppBar(
        title: const Text('Courses'),
        actions: [
          IconButton(
            tooltip: 'My admission requests',
            icon: const Icon(Icons.assignment_outlined),
            onPressed: () => context.push('/admission-requests'),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(admissionRequestsProvider);
          return ref.refresh(coursesProvider.future);
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextField(
              controller: _search,
              textInputAction: TextInputAction.search,
              decoration: InputDecoration(
                hintText: 'Search courses',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: _search.text.isEmpty
                    ? null
                    : IconButton(
                        tooltip: 'Clear search',
                        icon: const Icon(Icons.close),
                        onPressed: () {
                          _search.clear();
                          ref.read(courseSearchProvider.notifier).set('');
                          setState(() {});
                        },
                      ),
              ),
              onSubmitted: (v) => ref.read(courseSearchProvider.notifier).set(v),
              onChanged: (_) => setState(() {}),
            ),
            const SizedBox(height: 12),
            AsyncView(
              value: courses,
              onRetry: () => ref.invalidate(coursesProvider),
              data: (page) => page.items.isEmpty
                  ? const EmptyState(
                      message: 'No courses found',
                      hint: 'Published Syntax World courses will appear here.',
                      icon: Icons.school_outlined,
                    )
                  : Column(
                      children: [
                        for (final c in page.items) ...[
                          _CourseCard(course: c, pending: pendingIds.contains(c.id)),
                          const SizedBox(height: 12),
                        ],
                        if (page.hasMore)
                          Text(
                            'Showing ${page.items.length} of ${page.total}. Search to find more.',
                            style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant),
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

class _CourseCard extends StatelessWidget {
  const _CourseCard({required this.course, required this.pending});

  final Course course;
  final bool pending;

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return PaddedCard(
      padding: EdgeInsets.zero,
      onTap: () => context.push('/courses/${course.id}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            height: 84,
            decoration: const BoxDecoration(gradient: SwColors.heroGradient),
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                const Icon(Icons.code, color: SwColors.goldDark, size: 32),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    course.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700),
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (course.description != null && course.description!.trim().isNotEmpty) ...[
                  Text(course.description!, maxLines: 2, overflow: TextOverflow.ellipsis),
                  const SizedBox(height: 10),
                ],
                Row(
                  children: [
                    Icon(Icons.schedule, size: 16, color: muted),
                    const SizedBox(width: 4),
                    Text(course.durationLabel, style: TextStyle(color: muted, fontSize: 13)),
                    const SizedBox(width: 14),
                    Icon(Icons.view_module_outlined, size: 16, color: muted),
                    const SizedBox(width: 4),
                    Text('${course.modules.length} modules', style: TextStyle(color: muted, fontSize: 13)),
                    const Spacer(),
                    MoneyText(course.baseFee, size: 15),
                  ],
                ),
                if (pending) ...[const SizedBox(height: 10), const StatusChip('pending')],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
