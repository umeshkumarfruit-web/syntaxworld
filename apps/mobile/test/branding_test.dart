import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:syntaxworld_mobile/app/theme/brand.dart';
import 'package:syntaxworld_mobile/app/theme/tokens.dart';
import 'package:syntaxworld_mobile/features/auth/domain/session.dart';

void main() {
  Map<String, dynamic> me(Map<String, dynamic>? branding) => {
    'user': {'id': 'u1', 'email': 's@a.test', 'phone': null},
    'institute': {'name': 'Head Office Name'},
    'roles': [
      {'key': 'student'},
    ],
    'permissions': <String>[],
    'branding': branding,
  };

  test('session reads the branch branding set by Super Admin', () {
    final s = Session.fromJson(me({'name': 'Rohit Classes', 'logoFileId': 'f1', 'color': '#E11D48'}));
    expect(s.brandName, 'Rohit Classes');
    expect(s.brandLogoFileId, 'f1');
    expect(BrandLook.parseColor(s.brandColor), const Color(0xFFE11D48));

    final plain = Session.fromJson(me(null));
    expect(plain.brandName, isNull);
    expect(plain.instituteName, 'Head Office Name');
  });

  test('brand look: initials, hex round trip, bad colors ignored', () {
    const b = BrandLook(name: 'Rohit Classes', color: Color(0xFFE11D48));
    expect(b.initials, 'RC');
    expect(b.colorHex, '#E11D48');
    expect(const BrandLook(name: 'Akash').initials, 'AK');
    expect(BrandLook.parseColor('red'), isNull);
  });

  test('theme colors follow the branch color and reset to default', () {
    SwColors.applyBrand(const Color(0xFF16A34A));
    expect(SwColors.indigo, const Color(0xFF16A34A));
    expect(SwColors.heroGradient.colors.first, isNot(const Color(0xFF4F46E5)));
    SwColors.applyBrand(null);
    expect(SwColors.indigo, const Color(0xFF6C6CFF));
    expect(SwColors.heroGradient.colors.first, const Color(0xFF4F46E5));
  });
}
