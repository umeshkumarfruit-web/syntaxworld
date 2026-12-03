import 'dart:ui' show ImageFilter;

import 'package:flutter_animate/flutter_animate.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/app_theme.dart';
import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../shared/widgets/glass.dart';
import '../../../shared/widgets/widgets.dart';
import '../../onboarding/presentation/splash_screen.dart';
import '../../../l10n/strings.dart';
import '../domain/session.dart';
import 'auth_controller.dart';
import '../../../app/theme/brand.dart';

/// Shared gradient layout for login / register / forgot password
class AuthScaffold extends StatelessWidget {
  const AuthScaffold({super.key, required this.title, required this.subtitle, required this.child, this.back = false});

  final String title;
  final String subtitle;
  final Widget child;
  final bool back;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Stack(
        children: [
          const Positioned.fill(child: AmbientBackground(secondaryOpacity: 0.2)),
          SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(24),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 480),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (back)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: GlassIconButton(
                            icon: Icons.arrow_back_rounded,
                            tooltip: 'Back',
                            onTap: () => context.canPop() ? context.pop() : context.go('/login'),
                          ),
                        ).fadeUp(0),
                      if (back) const SizedBox(height: 18),
                      Row(
                        children: [
                          const BrandMark(size: 48)
                              .animate()
                              .scaleXY(begin: 0.6, end: 1, duration: 600.ms, curve: Curves.easeOutBack)
                              .then()
                              .shimmer(duration: 1200.ms, color: const Color(0x55FFFFFF)),
                          const SizedBox(width: 12),
                          const Expanded(
                            child: BrandName(style: TextStyle(fontSize: 21, fontWeight: FontWeight.w800)),
                          ),
                        ],
                      ).fadeUp(1),
                      const SizedBox(height: 30),
                      ShaderMask(
                        shaderCallback: (r) =>
                            const LinearGradient(colors: [Colors.white, AppColors.lavender]).createShader(r),
                        child: Text(
                          title,
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 30,
                            fontWeight: FontWeight.w800,
                            letterSpacing: -0.6,
                          ),
                        ),
                      ).fadeUp(2),
                      const SizedBox(height: 6),
                      Text(
                        subtitle,
                        style: const TextStyle(color: AppColors.muted, fontSize: 14, height: 1.45),
                      ).fadeUp(3),
                      const SizedBox(height: 24),
                      ClipRRect(
                        borderRadius: BorderRadius.circular(AppRadius.hero),
                        child: BackdropFilter(
                          filter: ImageFilter.blur(sigmaX: 16, sigmaY: 16),
                          child: Container(
                            padding: const EdgeInsets.all(22),
                            decoration: glassDecoration(radius: AppRadius.hero),
                            child: child,
                          ),
                        ),
                      ).fadeUp(4),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _form = GlobalKey<FormState>();
  final _id = TextEditingController();
  final _pw = TextEditingController();
  bool _busy = false;
  bool _hide = true;
  String? _error;
  AccountType _type = AccountType.student;

  @override
  void dispose() {
    _id.dispose();
    _pw.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(authControllerProvider.notifier).login(_id.text.trim(), _pw.text, type: _type);
    } catch (e) {
      if (mounted) setState(() => _error = ApiError.from(e).friendly);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final reason = auth is SignedOut ? auth.reason : null;
    return AuthScaffold(
      title: S.loginTitle,
      subtitle: S.loginSubtitle,
      child: Form(
        key: _form,
        child: AutofillGroup(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(S.loginAsLabel, style: Theme.of(context).textTheme.labelLarge),
              const SizedBox(height: 6),
              SegmentedButton<AccountType>(
                key: const Key('login-type'),
                segments: const [
                  ButtonSegment(value: AccountType.student, label: Text(S.student), icon: Icon(Icons.school_outlined)),
                  ButtonSegment(
                    value: AccountType.trainer,
                    label: Text(S.trainer),
                    icon: Icon(Icons.co_present_outlined),
                  ),
                ],
                selected: {_type},
                onSelectionChanged: (v) => setState(() {
                  _type = v.first;
                  _error = null;
                }),
              ),
              const SizedBox(height: 16),
              TextFormField(
                key: const Key('login-identifier'),
                controller: _id,
                keyboardType: TextInputType.emailAddress,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.username],
                decoration: const InputDecoration(
                  labelText: 'Email or mobile number',
                  prefixIcon: Icon(Icons.person_outline),
                ),
                validator: (v) => (v == null || v.trim().isEmpty) ? 'Enter your email or mobile number' : null,
              ),
              const SizedBox(height: 14),
              TextFormField(
                key: const Key('login-password'),
                controller: _pw,
                obscureText: _hide,
                autofillHints: const [AutofillHints.password],
                decoration: InputDecoration(
                  labelText: 'Password',
                  prefixIcon: const Icon(Icons.lock_outline),
                  suffixIcon: IconButton(
                    tooltip: _hide ? 'Show password' : 'Hide password',
                    icon: Icon(_hide ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                    onPressed: () => setState(() => _hide = !_hide),
                  ),
                ),
                validator: (v) => (v == null || v.isEmpty) ? 'Enter your password' : null,
                onFieldSubmitted: (_) => _submit(),
              ),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(
                  onPressed: () => context.push('/forgot-password'),
                  child: const Text('Forgot password?'),
                ),
              ),
              if (_error != null || reason != null) ...[
                Text(
                  _error ?? reason!,
                  key: const Key('login-error'),
                  style: const TextStyle(color: SwColors.danger),
                ),
                const SizedBox(height: 12),
              ],
              AppButton(label: 'Log in', busy: _busy, onPressed: _submit),
              const SizedBox(height: 16),
              // Only students can create an account; trainers are added by the branch office
              if (_type == AccountType.student)
                Wrap(
                  alignment: WrapAlignment.center,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    const Text('New here?'),
                    TextButton(onPressed: () => context.push('/register'), child: const Text('Create account')),
                  ],
                )
              else
                Text(
                  S.trainerLoginHint,
                  key: const Key('trainer-hint'),
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
