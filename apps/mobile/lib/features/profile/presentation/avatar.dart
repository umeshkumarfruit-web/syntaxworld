import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../data/profile_repository.dart';
import '../domain/profile.dart';

/// Profile photo (authenticated download) with initials fallback
class StudentAvatar extends ConsumerWidget {
  const StudentAvatar({super.key, required this.profile, this.radius = 28});

  final StudentProfile profile;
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
    final photo = ref.watch(photoProvider(id));
    return Semantics(
      label: 'Profile photo',
      child: photo.maybeWhen(
        data: (bytes) => CircleAvatar(radius: radius, backgroundImage: MemoryImage(bytes)),
        orElse: () => fallback,
      ),
    );
  }
}
