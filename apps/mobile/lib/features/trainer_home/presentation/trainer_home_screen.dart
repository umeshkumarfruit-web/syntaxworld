import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../shared/widgets/widgets.dart';
import '../../auth/presentation/auth_controller.dart';

/// Trainer home placeholder: the Trainer app is Phase 7
class TrainerHomeScreen extends ConsumerWidget {
  const TrainerHomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Trainer'),
        actions: [
          IconButton(
            tooltip: 'Logout',
            icon: const Icon(Icons.logout),
            onPressed: () => ref.read(authControllerProvider.notifier).logout(),
          ),
        ],
      ),
      body: const Center(
        child: EmptyState(
          message: 'The trainer app is coming in the next phase. Please use this app with a student account.',
          icon: Icons.groups_outlined,
        ),
      ),
    );
  }
}
