import 'dart:convert';
import 'dart:io';

import 'package:path_provider/path_provider.dart';

/// GET responses on the phone (app-private folder), so screens open instantly with the last data
/// while fresh data loads in the background. Cleared on logout / another user.
abstract class ResponseCache {
  Future<Map<String, dynamic>?> read(String key);
  Future<void> write(String key, Map<String, dynamic> json);
  Future<void> clear();
}

class DiskResponseCache implements ResponseCache {
  Directory? _dir;

  Future<Directory> _folder() async {
    final d = _dir ??= Directory('${(await getApplicationSupportDirectory()).path}/api_cache');
    if (!d.existsSync()) await d.create(recursive: true);
    return d;
  }

  /// FNV-1a 64-bit: short, stable file name for a URL
  static String _name(String key) {
    var h = 0xcbf29ce484222325;
    for (final b in utf8.encode(key)) {
      h ^= b;
      h = (h * 0x100000001b3) & 0xFFFFFFFFFFFFFFFF;
    }
    return '${h.toUnsigned(64).toRadixString(16)}.json';
  }

  @override
  Future<Map<String, dynamic>?> read(String key) async {
    try {
      final f = File('${(await _folder()).path}/${_name(key)}');
      if (!f.existsSync()) return null;
      final j = jsonDecode(await f.readAsString()) as Map<String, dynamic>;
      return j['k'] == key ? j['d'] as Map<String, dynamic>? : null;
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> write(String key, Map<String, dynamic> json) async {
    try {
      final f = File('${(await _folder()).path}/${_name(key)}');
      await f.writeAsString(jsonEncode({'k': key, 'd': json}), flush: false);
    } catch (_) {
      // cache best-effort hai
    }
  }

  @override
  Future<void> clear() async {
    try {
      final d = await _folder();
      if (d.existsSync()) await d.delete(recursive: true);
      _dir = null;
    } catch (_) {}
  }
}
