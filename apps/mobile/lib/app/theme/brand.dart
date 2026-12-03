import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/providers.dart';
import '../../features/auth/presentation/auth_controller.dart';

/// Branch ki branding jo app mein dikhti hai (naam, logo, theme rang).
/// Super Admin admin panel se har branch ke liye set karta hai.
class BrandLook {
  const BrandLook({required this.name, this.color, this.logoFileId});

  /// Kuch set na ho (pehli baar install, login se pehle)
  static const fallback = BrandLook(name: 'Student App');

  final String name;
  final Color? color;

  /// Logo download ke liye login chahiye, isliye sirf signed-in hone par
  final String? logoFileId;

  String get initials {
    final w = name.trim().split(RegExp(r'\s+')).where((x) => x.isNotEmpty).toList();
    if (w.isEmpty) return '';
    return (w.length == 1 ? w.first.substring(0, w.first.length.clamp(0, 2)) : '${w[0][0]}${w[1][0]}').toUpperCase();
  }

  static Color? parseColor(String? hex) {
    if (hex == null || !RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(hex)) return null;
    return Color(int.parse('FF${hex.substring(1)}', radix: 16));
  }

  String? get colorHex =>
      color == null ? null : '#${(color!.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0').toUpperCase()}';

  @override
  bool operator ==(Object other) =>
      other is BrandLook && other.name == name && other.color == color && other.logoFileId == logoFileId;

  @override
  int get hashCode => Object.hash(name, color, logoFileId);
}

/// Login ke baad server ki branding; login se pehle is phone par pichli baar wali (naam + rang).
class BrandController extends Notifier<BrandLook> {
  @override
  BrandLook build() {
    final auth = ref.watch(authControllerProvider);
    if (auth is SignedIn) {
      final s = auth.session;
      final look = BrandLook(
        name: s.brandName ?? s.instituteName,
        color: BrandLook.parseColor(s.brandColor),
        logoFileId: s.brandLogoFileId,
      );
      _remember(look);
      return look;
    }
    _loadSaved();
    final prev = stateOrNull;
    return prev == null ? BrandLook.fallback : BrandLook(name: prev.name, color: prev.color);
  }

  Future<void> _loadSaved() async {
    try {
      final raw = await ref.read(tokenStoreProvider).lastBrand;
      if (raw == null) return;
      final j = jsonDecode(raw) as Map<String, dynamic>;
      if (ref.read(authControllerProvider) is SignedIn) return;
      state = BrandLook(
        name: j['name'] as String? ?? BrandLook.fallback.name,
        color: BrandLook.parseColor(j['color'] as String?),
      );
    } catch (_) {
      // kharab cache: default hi theek
    }
  }

  void _remember(BrandLook b) {
    ref.read(tokenStoreProvider).setLastBrand(jsonEncode({'name': b.name, 'color': b.colorHex})).ignore();
  }
}

final brandProvider = NotifierProvider<BrandController, BrandLook>(BrandController.new);

/// Branch ka naam (Super Admin jo rakhe), "Syntax World" hardcode nahi
class BrandName extends ConsumerWidget {
  const BrandName({super.key, this.style, this.suffix = ''});

  final TextStyle? style;
  final String suffix;

  @override
  Widget build(BuildContext context, WidgetRef ref) =>
      Text('${ref.watch(brandProvider).name}$suffix', style: style, overflow: TextOverflow.ellipsis);
}
