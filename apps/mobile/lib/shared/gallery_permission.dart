import 'dart:io';

import 'package:device_info_plus/device_info_plus.dart';
import 'package:material_ui/material_ui.dart';
import 'package:permission_handler/permission_handler.dart';

import '../l10n/strings.dart';

/// Gallery se photo lene se pehle user se permission maango.
/// Android 13+: READ_MEDIA_IMAGES (Permission.photos); usse purane: READ_EXTERNAL_STORAGE.
/// Mana kar diya toh false; "Don't ask again" ke baad Settings kholne ka option.
Future<bool> ensureGalleryPermission(BuildContext context) async {
  if (!Platform.isAndroid && !Platform.isIOS) return true;
  final permission = Platform.isAndroid && (await DeviceInfoPlugin().androidInfo).version.sdkInt < 33
      ? Permission.storage
      : Permission.photos;

  var status = await permission.status;
  if (status.isGranted || status.isLimited) return true;
  if (!status.isPermanentlyDenied) {
    status = await permission.request();
    if (status.isGranted || status.isLimited) return true;
  }
  if (!context.mounted) return false;

  if (status.isPermanentlyDenied) {
    final open = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text(S.galleryPermissionTitle),
        content: const Text(S.galleryPermissionSettingsBody),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d, false), child: const Text(S.cancel)),
          TextButton(onPressed: () => Navigator.pop(d, true), child: const Text(S.openSettings)),
        ],
      ),
    );
    if (open == true) await openAppSettings();
  } else {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(const SnackBar(content: Text(S.galleryPermissionDenied)));
  }
  return false;
}
