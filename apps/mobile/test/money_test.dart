import 'package:flutter_test/flutter_test.dart';
import 'package:syntaxworld_mobile/core/utils/money.dart';

void main() {
  test('string -> paise, double kabhi nahi', () {
    expect(toPaise('24000.00'), 2400000);
    expect(toPaise('0.10') + toPaise('0.20'), toPaise('0.30'));
    expect(toPaise('5'), 500);
    expect(toPaise('5.5'), 550);
    expect(toPaise('-100.25'), -10025);
    expect(() => toPaise('1.234'), throwsFormatException);
    expect(() => toPaise('abc'), throwsFormatException);
  });

  test('Indian grouping', () {
    expect(inr('24000.00'), '₹24,000.00');
    expect(inr('1234567.50'), '₹12,34,567.50');
    expect(inr('999.00'), '₹999.00');
    expect(inr('0.00'), '₹0.00');
    expect(inr('-16000.00'), '-₹16,000.00');
  });
}
