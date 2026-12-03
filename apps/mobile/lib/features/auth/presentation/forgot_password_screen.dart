import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/providers.dart';
import '../../../core/utils/validators.dart';
import '../../../shared/widgets/widgets.dart';
import 'auth_controller.dart';
import 'login_screen.dart';

/// Step 1: request a reset code. Step 2: enter the code + new password.
class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final _form = GlobalKey<FormState>();
  final _id = TextEditingController();
  final _code = TextEditingController();
  final _pw = TextEditingController();
  final _pw2 = TextEditingController();
  bool _sent = false;

  /// Server cannot send codes: show "contact your branch office" instead of the code step
  bool _officeOnly = false;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_id, _code, _pw, _pw2]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _run(Future<void> Function() fn) async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await fn();
    } catch (e) {
      if (mounted) setState(() => _error = ApiError.from(e).friendly);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final repo = ref.read(authRepositoryProvider);
    return AuthScaffold(
      title: 'Reset password',
      subtitle: _officeOnly
          ? 'Your branch office will reset your password'
          : _sent
          ? 'Enter the reset code and choose a new password'
          : 'We will email a 6-digit code to your registered email',
      back: true,
      child: Form(
        key: _form,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_officeOnly) ...[
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: SwColors.indigo.withValues(alpha: 0.10),
                  borderRadius: BorderRadius.circular(SwRadius.control),
                ),
                child: const Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(Icons.support_agent_outlined, size: 20),
                        SizedBox(width: 8),
                        Text('Contact your branch office', style: TextStyle(fontWeight: FontWeight.w700)),
                      ],
                    ),
                    SizedBox(height: 8),
                    Text(
                      'Visit or call your branch office with your Student ID. They will reset your password and '
                      'give you a new temporary password. Log in with it, then change it from Profile → Change password.',
                      style: TextStyle(fontSize: 13, height: 1.4),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              AppButton(label: 'Back to login', onPressed: () => context.go('/login')),
            ] else if (!_sent) ...[
              TextFormField(
                controller: _id,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(labelText: 'Email or mobile number'),
                validator: (v) => Validators.required(v, 'Email or mobile number'),
              ),
              const SizedBox(height: 16),
              if (_error != null) ...[
                Text(_error!, style: const TextStyle(color: SwColors.danger)),
                const SizedBox(height: 12),
              ],
              AppButton(
                label: 'Send reset code',
                busy: _busy,
                onPressed: () => _run(() async {
                  final selfService = await repo.forgotPassword(ref.read(configProvider).instituteSlug, _id.text);
                  if (mounted) setState(() => selfService ? _sent = true : _officeOnly = true);
                }),
              ),
            ] else ...[
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: SwColors.indigo.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(SwRadius.control),
                ),
                child: const Text(
                  'If an account exists for these details, a 6-digit code has been sent to its registered email. '
                  'Check your inbox and spam folder. The code works for 15 minutes. '
                  'No email on your account? Contact your branch office.',
                  style: TextStyle(fontSize: 13),
                ),
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: _code,
                keyboardType: TextInputType.number,
                maxLength: 6,
                decoration: const InputDecoration(labelText: '6-digit code from email', counterText: ''),
                validator: (v) => RegExp(r'^\d{6}$').hasMatch((v ?? '').trim()) ? null : 'Enter the 6-digit code',
              ),
              const SizedBox(height: 12),
              TextFormField(
                controller: _pw,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'New password',
                  helperText: 'At least 10 characters with letters and numbers',
                ),
                validator: Validators.password,
              ),
              const SizedBox(height: 12),
              TextFormField(
                controller: _pw2,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'Confirm new password'),
                validator: (v) => Validators.confirm(v, _pw.text),
              ),
              const SizedBox(height: 16),
              if (_error != null) ...[
                Text(_error!, style: const TextStyle(color: SwColors.danger)),
                const SizedBox(height: 12),
              ],
              AppButton(
                label: 'Set new password',
                busy: _busy,
                onPressed: () => _run(() async {
                  await repo.resetPassword(
                    instituteSlug: ref.read(configProvider).instituteSlug,
                    identifier: _id.text,
                    code: _code.text,
                    newPassword: _pw.text,
                  );
                  if (!context.mounted) return;
                  showSnack(context, 'Password changed. Please log in with your new password.');
                  context.go('/login');
                }),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
