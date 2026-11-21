/// Paisa backend se string ("24000.50") aata hai. App mein hamesha paise (int) mein rakhte hain,
/// double kabhi nahi (0.1 + 0.2 wali galti se bachne ke liye).
int toPaise(String v) {
  final s = v.trim();
  final neg = s.startsWith('-');
  final body = neg ? s.substring(1) : s;
  final parts = body.split('.');
  if (parts.length > 2 || parts[0].isEmpty) throw FormatException('Bad money: $v');
  final rupees = int.parse(parts[0]);
  final frac = parts.length == 2 ? '${parts[1]}00'.substring(0, 2) : '00';
  if (parts.length == 2 && parts[1].length > 2) throw FormatException('Bad money: $v');
  final p = rupees * 100 + int.parse(frac);
  return neg ? -p : p;
}

/// 1234567 paise -> "₹12,345.67" (Indian grouping)
String formatInr(int paise, {bool showPaise = true}) {
  final neg = paise < 0;
  final abs = paise.abs();
  final rupees = (abs ~/ 100).toString();
  final p = (abs % 100).toString().padLeft(2, '0');
  String grouped;
  if (rupees.length <= 3) {
    grouped = rupees;
  } else {
    final last3 = rupees.substring(rupees.length - 3);
    var rest = rupees.substring(0, rupees.length - 3);
    final chunks = <String>[];
    while (rest.length > 2) {
      chunks.insert(0, rest.substring(rest.length - 2));
      rest = rest.substring(0, rest.length - 2);
    }
    if (rest.isNotEmpty) chunks.insert(0, rest);
    grouped = '${chunks.join(',')},$last3';
  }
  final tail = showPaise ? '.$p' : '';
  return '${neg ? '-' : ''}₹$grouped$tail';
}

String inr(String v, {bool showPaise = true}) => formatInr(toPaise(v), showPaise: showPaise);

/// 2400050 paise -> "24000.50" (backend money string format)
String paiseToAmount(int paise) {
  final neg = paise < 0;
  final abs = paise.abs();
  return '${neg ? '-' : ''}${abs ~/ 100}.${(abs % 100).toString().padLeft(2, '0')}';
}
