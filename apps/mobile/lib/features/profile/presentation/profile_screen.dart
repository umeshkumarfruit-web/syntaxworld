import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/config.dart';
import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../core/utils/validators.dart';
import '../../../shared/widgets/widgets.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../student_fees/data/fees_repository.dart';
import '../data/profile_repository.dart';
import '../domain/profile.dart';
import 'avatar.dart';

class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final profile = ref.watch(myProfileProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Profile')),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(myProfileProvider.future),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(value: profile, onRetry: () => ref.invalidate(myProfileProvider), data: (p) => _ProfileBody(p)),
            const SizedBox(height: 16),
            PaddedCard(
              padding: EdgeInsets.zero,
              child: Column(
                children: [
                  ListTile(
                    leading: const Icon(Icons.lock_reset),
                    title: const Text('Change password'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/change-password'),
                  ),
                  ListTile(
                    leading: const Icon(Icons.support_agent_outlined),
                    title: const Text('Help and support'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => context.push('/support'),
                  ),
                  ListTile(
                    leading: const Icon(Icons.logout, color: SwColors.danger),
                    title: const Text('Log out', style: TextStyle(color: SwColors.danger)),
                    onTap: () => _logout(context, ref),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            Center(
              child: Text(
                'Syntax World Student v$appVersion',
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
        title: const Text('Log out?'),
        content: const Text('You will need your password to log in again on this phone.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(d, true), child: const Text('Log out')),
        ],
      ),
    );
    if (ok == true) await ref.read(authControllerProvider.notifier).logout();
  }
}

class _ProfileBody extends ConsumerWidget {
  const _ProfileBody(this.p);

  final StudentProfile p;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final g = p.primaryGuardian;
    final enrolledOn = ref.watch(myFeesProvider).value?.accounts;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        HeroCard(
          child: Row(
            children: [
              Stack(
                children: [
                  StudentAvatar(profile: p, radius: 36),
                  Positioned(
                    right: -6,
                    bottom: -6,
                    child: IconButton.filled(
                      tooltip: 'Change photo',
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
                      p.studentCode,
                      style: const TextStyle(color: SwColors.goldDark, fontWeight: FontWeight.w600, letterSpacing: 0.4),
                    ),
                    const SizedBox(height: 4),
                    Text(p.isEnrolled ? 'Enrolled' : 'Not enrolled yet', style: const TextStyle(color: Colors.white70)),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SectionHeader('Contact'),
        PaddedCard(
          child: Column(
            children: [
              InfoRow('Mobile', p.phone, icon: Icons.phone_outlined),
              InfoRow('Email', p.email, icon: Icons.mail_outline),
              InfoRow('Date of birth', p.dob == null ? null : Dates.day(p.dob), icon: Icons.cake_outlined),
              InfoRow(
                'Address',
                null,
                icon: Icons.home_outlined,
                trailing: Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    Flexible(
                      child: Text(
                        (p.address ?? '').isEmpty ? 'Not provided' : p.address!,
                        textAlign: TextAlign.right,
                        style: const TextStyle(fontWeight: FontWeight.w500),
                      ),
                    ),
                    IconButton(
                      tooltip: 'Edit address',
                      visualDensity: VisualDensity.compact,
                      icon: const Icon(Icons.edit_outlined, size: 18),
                      onPressed: () => _editAddress(context, ref),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SectionHeader('Guardian'),
        PaddedCard(
          child: g == null
              ? Text(
                  'No guardian on record. Your branch office can add one.',
                  style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant),
                )
              : Column(
                  children: [
                    InfoRow('Name', g.name, icon: Icons.family_restroom),
                    InfoRow('Relation', g.relation[0].toUpperCase() + g.relation.substring(1)),
                    InfoRow('Mobile', g.phone),
                  ],
                ),
        ),
        const SectionHeader('Admission'),
        PaddedCard(
          child: Column(
            children: [
              InfoRow('Branch', '${p.homeBranch.name} (${p.homeBranch.code})', icon: Icons.apartment_outlined),
              InfoRow(
                'Batches',
                p.batches.isEmpty ? 'None yet' : p.batches.map((b) => b.name).join(', '),
                icon: Icons.groups_outlined,
              ),
              InfoRow(
                'Status',
                p.isEnrolled ? 'Active enrollment' : 'No active enrollment',
                icon: Icons.verified_outlined,
              ),
              if (enrolledOn != null && enrolledOn.isNotEmpty)
                InfoRow('Fee plan', enrolledOn.map((a) => a.feePlanName ?? '-').join(', ')),
              const SizedBox(height: 6),
              Text(
                'Student ID, branch, batch and fees are managed by your branch office and cannot be changed in the app.',
                style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
              ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        TextButton.icon(
          onPressed: () => context.push('/my-batch'),
          icon: const Icon(Icons.groups_outlined),
          label: const Text('My batch and timetable'),
        ),
      ],
    );
  }

  Future<void> _changePhoto(BuildContext context, WidgetRef ref) async {
    final x = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      maxWidth: 800,
      maxHeight: 800,
      imageQuality: 85,
    );
    if (x == null) return;
    try {
      final bytes = await x.readAsBytes();
      await ref.read(profileRepositoryProvider).updatePhoto(bytes, x.name);
      ref.invalidate(myProfileProvider);
      if (context.mounted) showSnack(context, 'Profile photo updated');
    } catch (e) {
      if (context.mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    }
  }

  Future<void> _editAddress(BuildContext context, WidgetRef ref) async {
    final ctrl = TextEditingController(text: p.address ?? '');
    final saved = await showDialog<String>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text('Edit address'),
        content: TextField(controller: ctrl, maxLines: 3, maxLength: 500, autofocus: true),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(d, ctrl.text), child: const Text('Save')),
        ],
      ),
    );
    ctrl.dispose();
    if (saved == null || saved.trim() == (p.address ?? '')) return;
    if (saved.trim().length < 3) {
      if (context.mounted) showSnack(context, 'Address is too short', error: true);
      return;
    }
    try {
      await ref.read(profileRepositoryProvider).updateAddress(saved);
      ref.invalidate(myProfileProvider);
      if (context.mounted) showSnack(context, 'Address updated');
    } catch (e) {
      if (context.mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    }
  }
}

class ChangePasswordScreen extends ConsumerStatefulWidget {
  const ChangePasswordScreen({super.key});

  @override
  ConsumerState<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends ConsumerState<ChangePasswordScreen> {
  final _form = GlobalKey<FormState>();
  final _cur = TextEditingController();
  final _new = TextEditingController();
  final _new2 = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_cur, _new, _new2]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(profileRepositoryProvider).changePassword(_cur.text, _new.text);
      if (!mounted) return;
      showSnack(context, 'Password changed');
      context.pop();
    } catch (e) {
      if (mounted) setState(() => _error = ApiError.from(e).friendly);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Change password')),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextFormField(
              controller: _cur,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'Current password'),
              validator: (v) => Validators.required(v, 'Current password'),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _new,
              obscureText: true,
              decoration: const InputDecoration(
                labelText: 'New password',
                helperText: 'At least 10 characters with letters and numbers',
              ),
              validator: (v) => Validators.password(v) ?? (v == _cur.text ? 'Choose a different password' : null),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _new2,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'Confirm new password'),
              validator: (v) => Validators.confirm(v, _new.text),
            ),
            const SizedBox(height: 16),
            if (_error != null) ...[
              Text(_error!, style: const TextStyle(color: SwColors.danger)),
              const SizedBox(height: 12),
            ],
            AppButton(label: 'Save password', busy: _busy, onPressed: _save),
          ],
        ),
      ),
    );
  }
}
