import 'package:flutter_animate/flutter_animate.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';

import '../../../shared/gallery_permission.dart';

import 'package:material_ui/material_ui.dart';

import '../../../app/config.dart';
import '../../../app/theme/app_theme.dart';
import '../../../app/theme/theme_mode.dart';
import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../core/utils/validators.dart';
import '../../../shared/widgets/glass.dart';
import '../../../shared/widgets/widgets.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../student_fees/data/fees_repository.dart';
import '../data/profile_repository.dart';
import '../domain/profile.dart';
import 'avatar.dart';
import '../../../app/theme/brand.dart';

class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final profile = ref.watch(myProfileProvider);
    final pad = MediaQuery.paddingOf(context);
    return Scaffold(
      body: Stack(
        children: [
          const Positioned.fill(child: AmbientBackground(secondary: AppColors.pink, secondaryOpacity: 0.12)),
          RefreshIndicator(
            color: AppColors.primary,
            backgroundColor: AppColors.sheet,
            edgeOffset: pad.top,
            onRefresh: () async {
              final _ = await ref.refresh(myProfileProvider.future);
            },
            child: SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: EdgeInsets.fromLTRB(20, pad.top + 18, 20, pad.bottom + 24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  AsyncView(
                    value: profile,
                    onRetry: () => ref.invalidate(myProfileProvider),
                    loading: const SkeletonList(count: 3, height: 140),
                    data: (p) => _ProfileBody(p),
                  ),
                  const SizedBox(height: 22),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const _Label('Appearance'),
                      // const nahi: theme badalne par card ka rang bhi naya bane
                      _RowsCard(rows: const [AppearanceTile()]),
                      const SizedBox(height: 22),
                      const _Label('Account'),
                      _RowsCard(
                        rows: [
                          _NavRow(
                            icon: Icons.lock_reset_rounded,
                            label: 'Change password',
                            onTap: () => context.push('/change-password'),
                          ),
                          _NavRow(
                            icon: Icons.folder_shared_outlined,
                            label: 'My documents',
                            onTap: () => context.push('/documents'),
                          ),
                          _NavRow(
                            icon: Icons.groups_outlined,
                            label: 'My batch and timetable',
                            onTap: () => context.push('/my-batch'),
                          ),
                          _NavRow(
                            icon: Icons.support_agent_outlined,
                            label: 'Help and support',
                            onTap: () => context.push('/support'),
                          ),
                          _NavRow(
                            icon: Icons.logout_rounded,
                            label: 'Log out',
                            color: AppColors.dangerSoft,
                            chevron: false,
                            onTap: () => _logout(context, ref),
                          ),
                        ],
                      ),
                    ],
                  ).fadeUp(5),
                  const SizedBox(height: 20),
                  Center(
                    child: Text(
                      '${ref.watch(brandProvider).name} · v$appVersion',
                      style: TextStyle(fontSize: 12, color: AppColors.navInactive),
                    ),
                  ).fadeUp(6),
                ],
              ),
            ),
          ),
        ],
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
          TextButton(
            onPressed: () => Navigator.pop(d, true),
            child: Text('Log out', style: TextStyle(color: AppColors.dangerSoft)),
          ),
        ],
      ),
    );
    if (ok == true) await ref.read(authControllerProvider.notifier).logout();
  }
}

/// Uppercase section label
class _Label extends StatelessWidget {
  const _Label(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(left: 4, bottom: 10),
    child: Text(
      text.toUpperCase(),
      style: TextStyle(fontSize: 11, letterSpacing: 1.4, fontWeight: FontWeight.w700, color: AppColors.navInactive),
    ),
  );
}

class _RowsCard extends StatelessWidget {
  const _RowsCard({required this.rows});

  final List<Widget> rows;

  @override
  Widget build(BuildContext context) => Container(
    clipBehavior: Clip.antiAlias,
    decoration: glassDecoration(radius: 22),
    child: Column(
      children: [
        for (final (i, r) in rows.indexed) ...[
          if (i > 0) Divider(height: 1, indent: 64, color: AppColors.cardBorder),
          r,
        ],
      ],
    ),
  );
}

class _IconBox extends StatelessWidget {
  const _IconBox(this.icon, {this._color});

  final IconData icon;
  final Color? _color;

  /// Default AppColors.primarySoft (light/dark ke hisaab se)
  Color get color => _color ?? AppColors.primarySoft;

  @override
  Widget build(BuildContext context) => Container(
    width: 38,
    height: 38,
    decoration: BoxDecoration(color: color.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(12)),
    child: Icon(icon, size: 19, color: color),
  );
}

class _NavRow extends StatelessWidget {
  const _NavRow({required this.icon, required this.label, required this.onTap, this.color, this.chevron = true});

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final Color? color;
  final bool chevron;

  @override
  Widget build(BuildContext context) => Material(
    type: MaterialType.transparency,
    child: InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        child: Row(
          children: [
            _IconBox(icon, color: color ?? AppColors.primarySoft),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                label,
                style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14, color: color ?? AppColors.text),
              ),
            ),
            if (chevron) Icon(Icons.chevron_right_rounded, color: AppColors.navInactive),
          ],
        ),
      ),
    ),
  );
}

/// Contact row: icon box, label above value, optional trailing action
class _InfoLine extends StatelessWidget {
  const _InfoLine({required this.icon, required this.label, required this.value, this.trailing});

  final IconData icon;
  final String label;
  final String? value;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final empty = value == null || value!.trim().isEmpty;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      child: Row(
        children: [
          _IconBox(icon),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
                const SizedBox(height: 2),
                Text(
                  empty ? 'Not provided' : value!,
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: empty ? AppColors.navInactive : AppColors.text,
                  ),
                ),
              ],
            ),
          ),
          ?trailing,
        ],
      ),
    );
  }
}

/// Avatar inside a slowly spinning indigo / gold / pink ring
class _RingAvatar extends StatelessWidget {
  const _RingAvatar({required this.profile, required this.onCamera});

  final StudentProfile profile;
  final VoidCallback onCamera;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 112,
      height: 112,
      child: Stack(
        alignment: Alignment.center,
        children: [
          Container(
            width: 112,
            height: 112,
            decoration: const BoxDecoration(
              shape: BoxShape.circle,
              gradient: SweepGradient(colors: [AppColors.primary, AppColors.gold, AppColors.pink, AppColors.primary]),
            ),
          ).animate(onPlay: loop(context)).rotate(duration: 6.seconds),
          Container(
            width: 104,
            height: 104,
            decoration: BoxDecoration(shape: BoxShape.circle, color: AppColors.bg),
          ),
          StudentAvatar(profile: profile, radius: 48),
          Positioned(
            right: 2,
            bottom: 2,
            child: Tooltip(
              message: 'Change photo',
              child: PressScale(
                label: 'Change photo',
                onTap: onCamera,
                scale: 0.88,
                child: Container(
                  width: 34,
                  height: 34,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: AppColors.goldGradient,
                    border: Border.all(color: AppColors.bg, width: 3),
                  ),
                  child: const Icon(Icons.photo_camera_rounded, size: 16, color: Color(0xFF1A1205)),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _ProfileBody extends ConsumerWidget {
  const _ProfileBody(this.p);

  final StudentProfile p;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final g = p.primaryGuardian;
    final enrolledOn = ref.watch(myFeesProvider).value?.accounts;
    final statusColor = p.isEnrolled ? AppColors.greenSoft : AppColors.goldSoft;
    Widget tile(String label, String value) => Container(
      padding: const EdgeInsets.all(14),
      decoration: glassDecoration(radius: 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
          const SizedBox(height: 4),
          Text(
            value,
            maxLines: 3,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, height: 1.3),
          ),
        ],
      ),
    );
    final sections = <Widget>[
      // header
      Column(
        children: [
          _RingAvatar(profile: p, onCamera: () => _changePhoto(context, ref)),
          const SizedBox(height: 14),
          Text(
            p.fullName,
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -0.3),
          ),
          const SizedBox(height: 4),
          SelectableText(p.studentCode, style: AppText.mono(size: 13, color: AppColors.lavender)),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(
              color: statusColor.withValues(alpha: 0.14),
              borderRadius: BorderRadius.circular(99),
              border: Border.all(color: statusColor.withValues(alpha: 0.3)),
            ),
            child: Text(
              p.isEnrolled ? '● Active enrollment' : 'Not enrolled yet',
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: statusColor),
            ),
          ),
        ],
      ),
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const _Label('Contact'),
          _RowsCard(
            rows: [
              _InfoLine(icon: Icons.phone_outlined, label: 'Mobile', value: p.phone),
              _InfoLine(icon: Icons.mail_outline_rounded, label: 'Email', value: p.email),
              _InfoLine(
                icon: Icons.cake_outlined,
                label: 'Date of birth',
                value: p.dob == null ? null : Dates.day(p.dob),
              ),
              _InfoLine(
                icon: Icons.home_outlined,
                label: 'Address',
                value: p.address,
                trailing: IconButton(
                  tooltip: 'Edit address',
                  icon: Icon(Icons.edit_outlined, size: 18, color: AppColors.primarySoft),
                  onPressed: () => _editAddress(context, ref),
                ),
              ),
            ],
          ),
        ],
      ),
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const _Label('Guardian'),
          if (g == null)
            PaddedCard(
              child: Text(
                'No guardian on record. Your branch office can add one.',
                style: TextStyle(color: AppColors.muted, fontSize: 13),
              ),
            )
          else
            _RowsCard(
              rows: [
                _InfoLine(icon: Icons.family_restroom_rounded, label: 'Name', value: g.name),
                _InfoLine(
                  icon: Icons.favorite_outline_rounded,
                  label: 'Relation',
                  value: g.relation.isEmpty ? null : g.relation[0].toUpperCase() + g.relation.substring(1),
                ),
                _InfoLine(icon: Icons.phone_outlined, label: 'Mobile', value: g.phone),
              ],
            ),
        ],
      ),
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const _Label('Admission'),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: tile('Branch', '${p.homeBranch.name} (${p.homeBranch.code})')),
              const SizedBox(width: 10),
              Expanded(
                child: tile('Batches', p.batches.isEmpty ? 'None yet' : p.batches.map((b) => b.name).join(', ')),
              ),
            ],
          ),
          if (enrolledOn != null && enrolledOn.isNotEmpty) ...[
            const SizedBox(height: 10),
            tile('Fee plan', enrolledOn.map((a) => a.feePlanName ?? '-').join(', ')),
          ],
          const SizedBox(height: 10),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Text(
              'Student ID, branch, batch and fees are managed by your branch office and cannot be changed in the app.',
              style: TextStyle(fontSize: 11.5, height: 1.45, color: AppColors.navInactive),
            ),
          ),
        ],
      ),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (i, w) in sections.indexed) ...[if (i > 0) const SizedBox(height: 22), w.fadeUp(i)],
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
