import 'package:flutter_animate/flutter_animate.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/app_theme.dart';
import '../../../shared/widgets/glass.dart';
import '../../../shared/widgets/widgets.dart';
import '../../batches/data/batches_repository.dart';
import '../data/courses_repository.dart';
import '../domain/course.dart';

/// Course card header colours (cycled, so every course looks different but on-palette)
const _cardGradients = [
  [Color(0xFF6C6CFF), Color(0xFF3B2FC9)],
  [Color(0xFFF472B6), Color(0xFF9D2F8C)],
  [Color(0xFF34D399), Color(0xFF0F7A5A)],
  [Color(0xFFFFB547), Color(0xFFC2641A)],
  [Color(0xFF60A5FA), Color(0xFF1D4ED8)],
  [Color(0xFFA78BFA), Color(0xFF6D28D9)],
];

class CoursesScreen extends ConsumerStatefulWidget {
  const CoursesScreen({super.key});

  @override
  ConsumerState<CoursesScreen> createState() => _CoursesScreenState();
}

class _CoursesScreenState extends ConsumerState<CoursesScreen> {
  late final _search = TextEditingController(text: ref.read(courseSearchProvider));
  late bool _searchOpen = _search.text.isNotEmpty;
  bool _mineOnly = false;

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
    final enrolledIds = <String>{
      for (final b in ref.watch(myBatchesProvider).value ?? const []) ...b.courses.map((c) => c.id),
    };
    return GlassPage(
      subtitle: 'Explore & learn',
      title: 'Courses',
      onRefresh: () async {
        ref
          ..invalidate(admissionRequestsProvider)
          ..invalidate(myBatchesProvider);
        final _ = await ref.refresh(coursesProvider.future);
      },
      actions: [
        GlassIconButton(
          icon: _searchOpen ? Icons.close_rounded : Icons.search_rounded,
          tooltip: _searchOpen ? 'Close search' : 'Search courses',
          onTap: () {
            setState(() => _searchOpen = !_searchOpen);
            if (!_searchOpen && _search.text.isNotEmpty) {
              _search.clear();
              ref.read(courseSearchProvider.notifier).set('');
            }
          },
        ),
        GlassIconButton(
          icon: Icons.assignment_outlined,
          tooltip: 'My admission requests',
          badge: pendingIds.isNotEmpty,
          onTap: () => context.push('/admission-requests'),
        ),
      ],
      children: [
        Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            AnimatedSize(
              duration: const Duration(milliseconds: 260),
              curve: Curves.easeOutCubic,
              child: !_searchOpen
                  ? const SizedBox(width: double.infinity)
                  : Padding(
                      padding: const EdgeInsets.only(bottom: 14),
                      child: TextField(
                        controller: _search,
                        autofocus: _search.text.isEmpty,
                        textInputAction: TextInputAction.search,
                        decoration: InputDecoration(
                          hintText: 'Search courses',
                          prefixIcon: Icon(Icons.search_rounded, color: AppColors.muted),
                        ),
                        onSubmitted: (v) => ref.read(courseSearchProvider.notifier).set(v),
                      ),
                    ).animate().fadeIn(duration: 250.ms).slideY(begin: -0.2, end: 0),
            ),
            _Tabs(mineOnly: _mineOnly, onChanged: (v) => setState(() => _mineOnly = v)),
          ],
        ),
        AsyncView(
          value: courses,
          onRetry: () => ref.invalidate(coursesProvider),
          loading: const SkeletonList(count: 3, height: 190),
          data: (page) {
            final shown = _mineOnly ? page.items.where((c) => enrolledIds.contains(c.id)).toList() : page.items;
            if (shown.isEmpty) {
              return _mineOnly
                  ? const EmptyState(
                      message: 'You are not enrolled in a course yet',
                      hint: 'Open a course and request admission. It appears here once you join a batch.',
                      icon: Icons.school_outlined,
                    )
                  : const EmptyState(
                      message: 'No courses found',
                      hint: 'Published courses will appear here.',
                      icon: Icons.school_outlined,
                    );
            }
            return Column(
              children: [
                for (final (i, c) in shown.indexed) ...[
                  if (i > 0) const SizedBox(height: 14),
                  _CourseCard(
                    course: c,
                    index: i,
                    enrolled: enrolledIds.contains(c.id),
                    pending: pendingIds.contains(c.id),
                  ).fadeUp(i),
                ],
                if (page.hasMore && !_mineOnly) ...[
                  const SizedBox(height: 14),
                  Text(
                    'Showing ${page.items.length} of ${page.total}. Search to find more.',
                    style: TextStyle(color: AppColors.muted, fontSize: 12),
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

/// All courses / My courses pills; the active one slides in the gradient
class _Tabs extends StatelessWidget {
  const _Tabs({required this.mineOnly, required this.onChanged});

  final bool mineOnly;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    Widget pill(String label, bool on, VoidCallback tap) => Semantics(
      selected: on,
      child: PressScale(
        onTap: tap,
        label: label,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOutCubic,
          height: 40,
          padding: const EdgeInsets.symmetric(horizontal: 18),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(20),
            gradient: on ? AppColors.primaryGradient : LinearGradient(colors: [AppColors.card, AppColors.card]),
            border: Border.all(color: on ? Colors.transparent : AppColors.cardBorder),
            boxShadow: [
              BoxShadow(
                color: AppColors.primary.withValues(alpha: on ? 0.4 : 0),
                blurRadius: 16,
                offset: const Offset(0, 6),
              ),
            ],
          ),
          child: ExcludeSemantics(
            child: Text(
              label,
              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: on ? Colors.white : AppColors.muted),
            ),
          ),
        ),
      ),
    );
    return Row(
      children: [
        pill('All courses', !mineOnly, () => onChanged(false)),
        const SizedBox(width: 8),
        pill('My courses', mineOnly, () => onChanged(true)),
      ],
    );
  }
}

class _CourseCard extends StatelessWidget {
  const _CourseCard({required this.course, required this.index, required this.enrolled, required this.pending});

  final Course course;
  final int index;
  final bool enrolled;
  final bool pending;

  String get _tag {
    final words = course.title.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
    if (words.isEmpty) return '?';
    return (words.length == 1
            ? words.first.substring(0, words.first.length.clamp(1, 2))
            : '${words[0][0]}${words[1][0]}')
        .toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final g = _cardGradients[index % _cardGradients.length];
    final desc = course.description?.trim() ?? '';
    final modules = course.modules.length;
    return PressScale(
      onTap: () => context.push('/courses/${course.id}'),
      scale: 0.97,
      label: course.title,
      child: Container(
        clipBehavior: Clip.antiAlias,
        decoration: glassDecoration(radius: 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
                  height: 92,
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    gradient: LinearGradient(colors: g, begin: Alignment.topLeft, end: Alignment.bottomRight),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        width: 44,
                        height: 44,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: const Color(0x2EFFFFFF),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Text(_tag, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                      ),
                      const Spacer(),
                      if (enrolled)
                        _HeaderPill('● Enrolled', AppColors.greenSoft)
                      else if (pending)
                        _HeaderPill('Request pending', AppColors.goldSoft),
                    ],
                  ),
                )
                .animate(onPlay: loop(context))
                .shimmer(delay: (2600 + index * 400).ms, duration: 1500.ms, color: const Color(0x40FFFFFF)),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(course.title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  if (desc.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      desc,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 12.5, height: 1.5, color: AppColors.muted),
                    ),
                  ],
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Icon(Icons.schedule_rounded, size: 14, color: AppColors.muted),
                      const SizedBox(width: 5),
                      Text(course.durationLabel, style: TextStyle(fontSize: 12, color: AppColors.muted)),
                      const SizedBox(width: 14),
                      Icon(Icons.grid_view_rounded, size: 14, color: AppColors.muted),
                      const SizedBox(width: 5),
                      Expanded(
                        child: Text(
                          '$modules module${modules == 1 ? '' : 's'}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 12, color: AppColors.muted),
                        ),
                      ),
                      const SizedBox(width: 8),
                      MoneyText(course.baseFee, size: 16, weight: FontWeight.w800),
                    ],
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

class _HeaderPill extends StatelessWidget {
  const _HeaderPill(this.label, this.color);

  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
    decoration: BoxDecoration(color: const Color(0x73090C1C), borderRadius: BorderRadius.circular(12)),
    child: Text(
      label,
      style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: color),
    ),
  );
}
