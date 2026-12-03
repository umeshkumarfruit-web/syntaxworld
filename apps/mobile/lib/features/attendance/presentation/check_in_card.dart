import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/app_theme.dart';
import '../../../core/errors/api_error.dart';
import '../../../shared/widgets/glass.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/attendance_repository.dart';
import '../domain/attendance.dart';

/// Today's classes: the student checks in from the app after reaching the branch.
/// Location is read ONCE, only after the tap. The backend compares it with the branch area;
/// the app never decides inside/outside. Online class attendance is marked by the trainer.
class TodayCheckInSection extends ConsumerWidget {
  const TodayCheckInSection({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final today = ref.watch(todayCheckInProvider);
    return today.when(
      loading: () => const SizedBox.shrink(),
      error: (_, _) => const SizedBox.shrink(),
      data: (list) {
        if (list.isEmpty) return const SizedBox.shrink();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const GlassSectionHeader("Today's classes"),
            for (final (i, c) in list.indexed) ...[if (i > 0) const SizedBox(height: 10), _CheckInTile(c)],
          ],
        );
      },
    );
  }
}

class _CheckInTile extends ConsumerStatefulWidget {
  const _CheckInTile(this.c);

  final TodayCheckIn c;

  @override
  ConsumerState<_CheckInTile> createState() => _CheckInTileState();
}

class _CheckInTileState extends ConsumerState<_CheckInTile> {
  bool _busy = false;

  Future<Position?> _location() async {
    var perm = await Geolocator.checkPermission();
    if (perm != LocationPermission.always && perm != LocationPermission.whileInUse) {
      if (!mounted) return null;
      final go = await showDialog<bool>(
        context: context,
        builder: (d) => AlertDialog(
          title: const Text('Use your location?'),
          content: const Text(
            'Your location is read once, only when you tap Check in, so we can confirm you are at the '
            'branch. It is never tracked in the background.',
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Cancel')),
            TextButton(onPressed: () => Navigator.pop(d, true), child: const Text('Continue')),
          ],
        ),
      );
      if (go != true) return null;
      perm = await Geolocator.requestPermission();
    }
    if (perm != LocationPermission.always && perm != LocationPermission.whileInUse) {
      _fail('Location permission is needed to check in at the branch.');
      return null;
    }
    if (!await Geolocator.isLocationServiceEnabled()) {
      _fail('Turn on location (GPS) and try again.');
      return null;
    }
    try {
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 20)),
      );
    } catch (_) {
      _fail('Could not get your location. Try again.');
      return null;
    }
  }

  void _fail(String msg) {
    if (mounted) showSnack(context, msg, error: true);
  }

  Future<void> _checkIn() async {
    setState(() => _busy = true);
    try {
      final pos = await _location();
      if (pos == null) return;
      final status = await ref
          .read(attendanceRepositoryProvider)
          .checkIn(batchId: widget.c.batchId, lat: pos.latitude, lng: pos.longitude, accuracyM: pos.accuracy);
      ref.invalidate(todayCheckInProvider);
      ref.invalidate(myAttendanceProvider);
      if (mounted) showSnack(context, status == 'late' ? 'Checked in (late)' : 'Checked in. Attendance marked.');
    } catch (e) {
      ref.invalidate(todayCheckInProvider);
      _fail(ApiError.from(e).friendly);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.c;
    final time = [if (c.start != null) c.start!, if (c.end != null) c.end!].join(' - ');
    final hint = switch (c) {
      _ when c.holiday != null => 'Holiday: ${c.holiday}',
      _ when c.status != null => c.selfCheckIn ? 'Checked in at branch' : 'Marked by trainer',
      _ when !c.branchLocationSet => 'Branch check-in is not set up. Your trainer will mark attendance.',
      _ when c.window == 'not_open' => 'Check-in opens at ${c.opensAt}',
      _ when c.window == 'closed' => 'Check-in time is over. Online class? Your trainer marks attendance.',
      _ => 'At the branch? Check in. For an online class your trainer marks attendance.',
    };
    return PaddedCard(
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(c.batchName, style: const TextStyle(fontWeight: FontWeight.w700)),
                Text(
                  [if (time.isNotEmpty) time, if (c.branchName.isNotEmpty) c.branchName].join(' · '),
                  style: const TextStyle(color: AppColors.muted, fontSize: 12.5),
                ),
                ...[
                  const SizedBox(height: 4),
                  Text(hint, style: const TextStyle(color: AppColors.muted, fontSize: 12)),
                ],
              ],
            ),
          ),
          const SizedBox(width: 10),
          if (c.status != null)
            StatusChip(c.status!)
          else if (_busy)
            const AppLoader(size: 24)
          else if (c.canCheckIn && c.branchLocationSet)
            FilledButton.icon(
              onPressed: _checkIn,
              icon: const Icon(Icons.where_to_vote_outlined, size: 18),
              label: const Text('Check in'),
            ),
        ],
      ),
    );
  }
}
