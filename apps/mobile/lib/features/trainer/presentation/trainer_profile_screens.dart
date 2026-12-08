import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';

import '../../../shared/gallery_permission.dart';

import 'package:material_ui/material_ui.dart';

import '../../../app/theme/theme_mode.dart';
import '../../../app/config.dart';
import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../l10n/strings.dart';
import '../../../shared/widgets/widgets.dart';
import '../../auth/presentation/auth_controller.dart';
import '../data/trainer_repository.dart';
import '../domain/trainer_models.dart';
import 'staff_avatar.dart';
import '../../../app/theme/brand.dart';

/// Learning tab. LMS APIs (materials, tests, assignments) are Phase 8: shown as "Coming soon",
/// never with sample content. The trainer's assigned courses are real data.
class TrainerLearningScreen extends ConsumerWidget {
  const TrainerLearningScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final profile = ref.watch(staffProfileProvider);
    return Scaffold(
      appBar: AppBar(title: const Text(S.learningTitle)),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(staffProfileProvider.future),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            const SectionHeader(S.myCourses),
            AsyncView(
              value: profile,
              onRetry: () => ref.invalidate(staffProfileProvider),
              data: (p) => p.courses.isEmpty
                  ? const EmptyState(message: S.notAssigned, hint: S.notAssignedHint, icon: Icons.menu_book_outlined)
                  : Column(
                      children: [
                        for (final c in p.courses)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: PaddedCard(
                              child: Row(
                                children: [
                                  const CircleAvatar(
                                    backgroundColor: SwColors.midnight2,
                                    child: Icon(Icons.code, color: SwColors.goldDark),
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Text(c.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                                  ),
                                  Text(c.code, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
                                ],
                              ),
                            ),
                          ),
                      ],
                    ),
            ),
            const SectionHeader(S.navLearning),
            const ComingSoon(icon: Icons.upload_file_outlined, title: S.materials, description: S.materialsDesc),
            const SizedBox(height: 8),
            const ComingSoon(icon: Icons.quiz_outlined, title: S.tests, description: S.testsDesc),
            const SizedBox(height: 8),
            const ComingSoon(
              icon: Icons.assignment_turned_in_outlined,
              title: S.assignments,
              description: S.assignmentsDesc,
            ),
            const SizedBox(height: 12),
            Text(
              S.learningSoonNote,
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
            ),
          ],
        ),
      ),
    );
  }
}

class TrainerProfileScreen extends ConsumerWidget {
  const TrainerProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final profile = ref.watch(staffProfileProvider);
    return Scaffold(
      appBar: AppBar(title: const Text(S.profileTitle)),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(staffProfileProvider.future),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(
              value: profile,
              onRetry: () => ref.invalidate(staffProfileProvider),
              data: (p) => _ProfileBody(p),
            ),
            const SizedBox(height: 16),
            PaddedCard(
              padding: EdgeInsets.zero,
              child: Column(
                children: [
                  ListTile(
                    leading: const Icon(Icons.calendar_month_outlined),
                    title: const Text(S.timetable),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/t/timetable'),
                  ),
                  const AppearanceTile(),
                  ListTile(
                    leading: const Icon(Icons.lock_reset),
                    title: const Text(S.changePassword),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/change-password'),
                  ),
                  ListTile(
                    leading: const Icon(Icons.support_agent_outlined),
                    title: const Text(S.helpAndSupport),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/t/help'),
                  ),
                  ListTile(
                    leading: const Icon(Icons.logout, color: SwColors.danger),
                    title: const Text(S.logOut, style: TextStyle(color: SwColors.danger)),
                    onTap: () => _logout(context, ref),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            Center(
              child: Text(
                S.version(appVersion),
                style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _logout(BuildContext context, WidgetRef ref) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text(S.logOutTitle),
        content: const Text(S.logOutBody),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d, false), child: const Text(S.cancel)),
          TextButton(onPressed: () => Navigator.pop(d, true), child: const Text(S.logOut)),
        ],
      ),
    );
    if (ok == true) await ref.read(authControllerProvider.notifier).logout();
  }
}

class _ProfileBody extends ConsumerWidget {
  const _ProfileBody(this.p);

  final StaffProfile p;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        HeroCard(
          child: Row(
            children: [
              Stack(
                clipBehavior: Clip.none,
                children: [
                  StaffAvatar(profile: p, radius: 36),
                  Positioned(
                    right: -14,
                    bottom: -14,
                    child: IconButton.filled(
                      tooltip: S.changePhoto,
                      iconSize: 16,
                      style: IconButton.styleFrom(backgroundColor: SwColors.gold, foregroundColor: SwColors.midnight),
                      onPressed: () => _changePhoto(context, ref),
                      icon: const Icon(Icons.camera_alt_outlined),
                    ),
                  ),
                ],
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(p.fullName, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 4),
                    SelectableText(
                      p.employeeCode,
                      style: const TextStyle(color: SwColors.goldDark, fontWeight: FontWeight.w600, letterSpacing: 0.4),
                    ),
                    const SizedBox(height: 4),
                    Text(p.roles.join(', '), style: const TextStyle(color: Colors.white70)),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SectionHeader(S.contact),
        PaddedCard(
          child: Column(
            children: [
              InfoRow(S.email, p.email ?? S.notProvided, icon: Icons.mail_outline),
              InfoRow(S.phone, p.phone ?? S.notProvided, icon: Icons.phone_outlined),
            ],
          ),
        ),
        const SectionHeader(S.work),
        PaddedCard(
          child: Column(
            children: [
              InfoRow(S.employeeId, p.employeeCode, icon: Icons.badge_outlined),
              InfoRow(
                S.branch,
                p.branches.map((b) => '${b.name} (${b.code})').join(', '),
                icon: Icons.apartment_outlined,
              ),
              InfoRow(
                S.courses,
                p.courses.isEmpty ? '-' : p.courses.map((c) => c.name).join(', '),
                icon: Icons.menu_book_outlined,
              ),
              InfoRow(
                S.batches,
                p.batches.isEmpty ? '-' : p.batches.map((b) => b.name).join(', '),
                icon: Icons.groups_outlined,
              ),
              if (p.joinedOn != null) InfoRow(S.joinedOn, Dates.day(p.joinedOn), icon: Icons.event_outlined),
              InfoRow(S.status, p.status[0].toUpperCase() + p.status.substring(1), icon: Icons.verified_user_outlined),
              const SizedBox(height: 6),
              Text(S.adminManaged, style: TextStyle(fontSize: 12, color: muted)),
            ],
          ),
        ),
      ],
    );
  }

  Future<void> _changePhoto(BuildContext context, WidgetRef ref) async {
    if (!await ensureGalleryPermission(context)) return;
    final x = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      maxWidth: 800,
      maxHeight: 800,
      imageQuality: 85,
    );
    if (x == null) return;
    try {
      await ref.read(trainerRepositoryProvider).updatePhoto(await x.readAsBytes(), x.name);
      ref.invalidate(staffProfileProvider);
      if (context.mounted) showSnack(context, S.photoUpdated);
    } catch (e) {
      if (context.mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    }
  }
}

class TrainerHelpScreen extends ConsumerWidget {
  const TrainerHelpScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = ref.watch(staffProfileProvider).value;
    return Scaffold(
      appBar: AppBar(title: const Text(S.helpAndSupport)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          PaddedCard(
            child: Row(
              children: [
                Icon(Icons.apartment_outlined, color: SwColors.indigo),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (p != null && p.branches.isNotEmpty)
                        Text(
                          p.branches.map((b) => b.name).join(', '),
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                      const Text(S.contactBranch),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SectionHeader(S.faq),
          PaddedCard(
            padding: EdgeInsets.zero,
            child: Theme(
              data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
              child: Column(
                children: [
                  for (final (q, a) in S.trainerFaq)
                    ExpansionTile(
                      title: Text(q, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
                      childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
                      expandedAlignment: Alignment.centerLeft,
                      children: [Text(a, style: const TextStyle(height: 1.4))],
                    ),
                ],
              ),
            ),
          ),
          const SectionHeader(S.about),
          PaddedCard(
            child: Column(
              children: [InfoRow('App', ref.watch(brandProvider).name), const InfoRow('Version', appVersion)],
            ),
          ),
        ],
      ),
    );
  }
}
