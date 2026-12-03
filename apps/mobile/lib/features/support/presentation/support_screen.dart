import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../app/config.dart';
import '../../../core/api/api_x.dart';
import '../../../core/providers.dart';
import '../../../shared/widgets/widgets.dart';
import '../../notifications/data/notifications_repository.dart';
import '../../../app/theme/brand.dart';

const _faq = [
  (
    'How do I get my Student ID?',
    'Your Student ID is created by your institute when you register or when the branch completes your admission. It is shown on the Home and Profile screens.',
  ),
  (
    'How do I join a course?',
    'Open Courses, choose a course and tap "Request admission". The branch office confirms your seat and fee plan.',
  ),
  (
    'How do I pay fees?',
    'Pay by cash or UPI at your branch office. The payment and receipt appear in Fees once the branch records it.',
  ),
  (
    'My attendance is wrong. What can I do?',
    'Open Attendance, tap the menu next to the class and choose "Request correction". The branch reviews it; the original record is kept in history.',
  ),
  ('Can I change my branch or batch?', 'No. Branch and batch changes are handled by your branch office.'),
  (
    'I forgot my password.',
    'Use "Forgot password?" on the login screen, or ask your branch office to help you reset it.',
  ),
];

class SupportScreen extends ConsumerWidget {
  const SupportScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final support = ref.watch(supportProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Help and support')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const SectionHeader('Contact your branch'),
          AsyncView(
            value: support,
            onRetry: () => ref.invalidate(supportProvider),
            data: (s) => _Contacts(institute: s.institute, branch: s.branch),
          ),
          const SectionHeader('Frequently asked questions'),
          PaddedCard(
            padding: EdgeInsets.zero,
            child: Theme(
              data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
              child: Column(
                children: [
                  for (final (q, a) in _faq)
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
          const SectionHeader('About'),
          PaddedCard(
            child: Column(
              children: [
                InfoRow('App', ref.watch(brandProvider).name),
                const InfoRow('Version', appVersion),
                InfoRow('Server', Uri.tryParse(ref.watch(configProvider).apiBaseUrl)?.host),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Contacts extends StatelessWidget {
  const _Contacts({required this.institute, required this.branch});

  final String? institute;
  final Json? branch;

  @override
  Widget build(BuildContext context) {
    final phone = branch?['phone'] as String?;
    final address = branch?['address'] as String?;
    return PaddedCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          InfoRow('Institute', institute, icon: Icons.school_outlined),
          InfoRow(
            'Branch',
            branch == null ? null : '${branch!['name']} (${branch!['code']})',
            icon: Icons.apartment_outlined,
          ),
          InfoRow('Address', address, icon: Icons.place_outlined),
          InfoRow('Phone', phone, icon: Icons.phone_outlined),
          if (phone != null) ...[
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: () => launchUrl(Uri(scheme: 'tel', path: phone)),
              icon: const Icon(Icons.call_outlined),
              label: const Text('Call branch'),
            ),
          ],
          if (phone == null || address == null) ...[
            const SizedBox(height: 8),
            Text(
              'Some contact details have not been added by the institute yet. Please visit your branch office.',
              style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
            ),
          ],
        ],
      ),
    );
  }
}
