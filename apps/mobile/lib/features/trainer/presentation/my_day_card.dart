import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../l10n/strings.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/trainer_repository.dart';

/// Trainer's own day check-in / check-out (staff attendance).
/// Location is read ONCE, only after the trainer taps the button and agrees. No background tracking.
/// The backend compares it with the branch geofence; the app never decides inside/outside itself.
class MyDayCard extends ConsumerStatefulWidget {
  const MyDayCard({super.key});

  @override
  ConsumerState<MyDayCard> createState() => _MyDayCardState();
}

class _MyDayCardState extends ConsumerState<MyDayCard> {
  bool _busy = false;

  Future<Position?> _location() async {
    var perm = await Geolocator.checkPermission();
    if (perm != LocationPermission.always && perm != LocationPermission.whileInUse) {
      if (!mounted) return null;
      final go = await showDialog<bool>(
        context: context,
        builder: (d) => AlertDialog(
          title: const Text(S.locationWhyTitle),
          content: const Text(S.locationWhyBody),
          actions: [
            TextButton(onPressed: () => Navigator.pop(d, false), child: const Text(S.cancel)),
            TextButton(onPressed: () => Navigator.pop(d, true), child: const Text(S.continueLabel)),
          ],
        ),
      );
      if (go != true) throw const _Cancelled();
      perm = await Geolocator.requestPermission();
    }
    if (perm != LocationPermission.always && perm != LocationPermission.whileInUse) {
      return _askWithout(S.locationDenied);
    }
    if (!await Geolocator.isLocationServiceEnabled()) return _askWithout(S.locationOff);
    try {
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 15)),
      );
    } catch (_) {
      return _askWithout(S.locationOff);
    }
  }

  /// null = continue without location; throws _Cancelled when the trainer stops
  Future<Position?> _askWithout(String why) async {
    if (!mounted) throw const _Cancelled();
    final ok = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        content: Text(why),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d, false), child: const Text(S.cancel)),
          TextButton(onPressed: () => Navigator.pop(d, true), child: const Text(S.checkInWithoutLocation)),
        ],
      ),
    );
    if (ok != true) throw const _Cancelled();
    return null;
  }

  Future<void> _punch({required bool checkOut}) async {
    setState(() => _busy = true);
    try {
      final pos = await _location();
      final verdict = await ref
          .read(trainerRepositoryProvider)
          .punch(checkOut: checkOut, lat: pos?.latitude, lng: pos?.longitude, accuracyM: pos?.accuracy);
      ref.invalidate(myDayProvider);
      if (!mounted) return;
      showSnack(
        context,
        verdict == 'outside_fence' ? S.outsideBranch : (checkOut ? S.checkedOutOk : S.checkedInOk),
        error: verdict == 'outside_fence',
      );
    } on _Cancelled {
      // trainer chose not to continue
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final day = ref.watch(myDayProvider);
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    return PaddedCard(
      child: AsyncView(
        value: day,
        onRetry: () => ref.invalidate(myDayProvider),
        loading: const LinearProgressIndicator(),
        data: (d) {
          final status = d == null
              ? S.notCheckedIn
              : [
                  S.checkedInAt(Dates.hm(d.checkIn!)),
                  if (d.late) S.late,
                  if (d.checkedOut) S.checkedOutAt(Dates.hm(d.checkOut!)),
                ].join(' · ');
          return Row(
            children: [
              Icon(
                d?.checkedOut ?? false ? Icons.task_alt : Icons.badge_outlined,
                color: d == null ? muted : SwColors.success,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(S.myDay, style: TextStyle(fontWeight: FontWeight.w700)),
                    Text(status, style: TextStyle(fontSize: 13, color: muted)),
                  ],
                ),
              ),
              if (_busy)
                const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 2))
              else if (d == null)
                FilledButton(onPressed: () => _punch(checkOut: false), child: const Text(S.checkIn))
              else if (!d.checkedOut)
                OutlinedButton(onPressed: () => _punch(checkOut: true), child: const Text(S.checkOut)),
            ],
          );
        },
      ),
    );
  }
}

class _Cancelled implements Exception {
  const _Cancelled();
}
