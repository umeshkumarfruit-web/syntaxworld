import 'package:flutter_test/flutter_test.dart';
import 'package:syntaxworld_mobile/core/utils/validators.dart';

void main() {
  group('login / registration validation', () {
    test('required', () {
      expect(Validators.required(''), isNotNull);
      expect(Validators.required('  '), isNotNull);
      expect(Validators.required('x'), isNull);
    });

    test('mobile numbers are normalised to +91', () {
      expect(Validators.normalizeMobile('98765 43210'), '+919876543210');
      expect(Validators.normalizeMobile('+91 98765-43210'), '+919876543210');
      expect(Validators.normalizeMobile('09876543210'), '+919876543210');
      expect(Validators.normalizeMobile('919876543210'), '+919876543210');
      expect(Validators.normalizeMobile('12345'), isNull);
      expect(Validators.normalizeMobile('5876543210'), isNull); // must start 6-9
      expect(Validators.mobile(''), 'Mobile number is required');
      expect(Validators.mobile('', optional: true), isNull);
      expect(Validators.mobile('98765'), isNotNull);
    });

    test('email (optional on registration)', () {
      expect(Validators.email('a@b.co'), isNull);
      expect(Validators.email('not-an-email'), isNotNull);
      expect(Validators.email('', optional: true), isNull);
      expect(Validators.email(''), isNotNull);
    });

    test('password rules match the backend', () {
      expect(Validators.password(''), 'Password is required');
      expect(Validators.passwordProblems('short1'), contains('at least 10 characters'));
      expect(Validators.passwordProblems('onlyletterslong'), ['at least one number']);
      expect(Validators.passwordProblems('1234567890'), ['at least one letter']);
      expect(Validators.password('Strongpass2026'), isNull);
      expect(Validators.passwordProblems('a1' * 70), ['at most 128 characters']);
    });

    test('confirm password and name', () {
      expect(Validators.confirm('abc', 'abd'), 'Passwords do not match');
      expect(Validators.confirm('abc', 'abc'), isNull);
      expect(Validators.fullName('A'), isNotNull);
      expect(Validators.fullName('Rahul Singh'), isNull);
    });
  });
}
