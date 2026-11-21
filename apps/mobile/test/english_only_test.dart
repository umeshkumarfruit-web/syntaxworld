import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// The app must be English-only. Scans every string literal in lib/ (comments are ignored:
/// developer comments may be in Hinglish) for Devanagari and common Hindi/Hinglish words.
void main() {
  final devanagari = RegExp('[ऀ-ॿ]');
  final hinglish = RegExp(
    r'\b(hai|hain|nahi|nahin|karo|karein|kijiye|kijie|aap|aapka|aapki|apna|apni|mein|ke liye|wala|wali|abhi|sirf|baad|pehle|kripya|dhanyavad|shukriya|kaise|kyun|samay|jaldi|thik|theek)\b',
    caseSensitive: false,
  );
  // single- or double-quoted Dart strings on one line
  final literal = RegExp(
    r"'((?:[^'\\]|\\.)*)'"
    '|'
    r'"((?:[^"\\]|\\.)*)"',
  );

  test('no Hindi, Hinglish or Devanagari in user-facing strings', () {
    final problems = <String>[];
    for (final f in Directory(
      'lib',
    ).listSync(recursive: true).whereType<File>().where((f) => f.path.endsWith('.dart'))) {
      final lines = f.readAsLinesSync();
      for (var i = 0; i < lines.length; i++) {
        final line = lines[i];
        final code = line.trimLeft();
        if (code.startsWith('//') || code.startsWith('///') || code.startsWith('*') || code.startsWith('import ')) {
          continue;
        }
        if (devanagari.hasMatch(line)) problems.add('${f.path}:${i + 1}: Devanagari');
        for (final m in literal.allMatches(line.split(' //').first)) {
          final s = m.group(1) ?? m.group(2) ?? '';
          final hit = hinglish.firstMatch(s);
          if (hit != null) problems.add('${f.path}:${i + 1}: "${hit.group(0)}" in "$s"');
        }
      }
    }
    expect(problems, isEmpty, reason: problems.join('\n'));
  });
}
