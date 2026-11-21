import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../profile/data/profile_repository.dart';
import '../domain/trainer_models.dart';

/// Trainer photo (own uploaded file, authenticated download) with initials fallback
class StaffAvatar extends ConsumerWidget {
  const StaffAvatar({super.key, required this.profile, this.radius = 28});

  final StaffProfile profile;
  final double radius;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final fallback = CircleAvatar(
      radius: radius,
      backgroundColor: SwColors.indigo,
      child: Text(
        profile.initials,
        style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: radius * 0.7),
      ),
    );
    final id = profile.photoFileId;
    if (id == null) return Semantics(label: 'Profile photo', child: fallback);
    return Semantics(
      label: 'Profile photo',
      child: ref
          .watch(photoProvider(id))
          .maybeWhen(
            data: (bytes) => CircleAvatar(radius: radius, backgroundImage: MemoryImage(bytes)),
            orElse: () => fallback,
          ),
    );
  }
}
