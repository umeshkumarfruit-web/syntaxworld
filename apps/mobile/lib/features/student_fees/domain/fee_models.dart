import '../../../core/utils/money.dart';

/// Money values stay strings (exactly as the backend sends them); maths is done in paise
/// with `core/utils/money.dart`, never with double.
class Installment {
  const Installment({
    required this.seq,
    required this.dueDate,
    required this.amountDue,
    required this.amountPaid,
    required this.remaining,
    required this.status,
    required this.daysOverdue,
  });

  final int seq;
  final DateTime dueDate;
  final String amountDue;
  final String amountPaid;
  final String remaining;
  final String status;
  final int daysOverdue;

  bool get open => status != 'paid' && status != 'waived';

  factory Installment.fromJson(Map<String, dynamic> j) => Installment(
    seq: j['seq'] as int,
    dueDate: DateTime.parse(j['dueDate'] as String),
    amountDue: j['amountDue'] as String,
    amountPaid: j['amountPaid'] as String,
    remaining: (j['remaining'] ?? '0.00') as String,
    status: j['status'] as String,
    daysOverdue: (j['daysOverdue'] ?? 0) as int,
  );
}

class FeePayment {
  const FeePayment({
    required this.id,
    required this.amount,
    required this.mode,
    required this.status,
    required this.receivedAt,
    required this.receiptNo,
    this.reference,
  });

  final String id;
  final String amount;
  final String mode;
  final String status;
  final DateTime receivedAt;
  final String? receiptNo;

  /// UPI transaction reference (null for cash)
  final String? reference;

  /// Receipt PDF exists only for a successful payment with a receipt number
  bool get hasReceipt => receiptNo != null && status == 'success';

  String get modeLabel => switch (mode) {
    'cash' => 'Cash',
    'upi' => 'UPI',
    'online' => 'Online',
    _ => mode,
  };

  factory FeePayment.fromJson(Map<String, dynamic> j) => FeePayment(
    id: j['id'] as String,
    amount: j['amount'] as String,
    mode: j['mode'] as String,
    status: j['status'] as String,
    receivedAt: DateTime.parse(j['receivedAt'] as String).toLocal(),
    receiptNo: j['receiptNo'] as String?,
    reference: j['upiReference'] as String?,
  );
}

class FeeAccount {
  const FeeAccount({
    required this.id,
    required this.status,
    required this.batchName,
    required this.netAmount,
    required this.paidAmount,
    required this.balanceAmount,
    required this.installments,
    required this.payments,
    this.grossAmount = '0.00',
    this.discountAmount = '0.00',
    this.feePlanName,
  });

  final String id;
  final String status;
  final String batchName;
  final String grossAmount;
  final String discountAmount;
  final String netAmount;
  final String paidAmount;
  final String balanceAmount;
  final String? feePlanName;
  final List<Installment> installments;
  final List<FeePayment> payments;

  Installment? get nextDue {
    for (final i in installments) {
      if (i.open) return i;
    }
    return null;
  }

  int get overdueCount => installments.where((i) => i.status == 'overdue').length;
  bool get hasDiscount => toPaise(discountAmount) > 0;

  factory FeeAccount.fromJson(Map<String, dynamic> j) => FeeAccount(
    id: j['id'] as String,
    status: j['status'] as String,
    batchName: ((j['batch'] as Map<String, dynamic>?)?['name'] ?? '-') as String,
    grossAmount: (j['grossAmount'] ?? j['netAmount']) as String,
    discountAmount: (j['discountAmount'] ?? '0.00') as String,
    netAmount: j['netAmount'] as String,
    paidAmount: j['paidAmount'] as String,
    balanceAmount: j['balanceAmount'] as String,
    feePlanName: (j['feePlan'] as Map<String, dynamic>?)?['name'] as String?,
    installments: [
      for (final i in (j['installments'] as List? ?? const [])) Installment.fromJson(i as Map<String, dynamic>),
    ],
    payments: [for (final p in (j['payments'] as List? ?? const [])) FeePayment.fromJson(p as Map<String, dynamic>)],
  );
}

class MyFees {
  const MyFees({required this.totalBalance, required this.accounts});

  final String totalBalance;
  final List<FeeAccount> accounts;

  /// Sum over all accounts, in paise (exact)
  int get totalPayablePaise => accounts.fold(0, (s, a) => s + toPaise(a.netAmount));
  int get totalPaidPaise => accounts.fold(0, (s, a) => s + toPaise(a.paidAmount));

  /// Earliest open installment across accounts
  ({Installment inst, FeeAccount account})? get nextDue {
    ({Installment inst, FeeAccount account})? best;
    for (final a in accounts) {
      final n = a.nextDue;
      if (n != null && (best == null || n.dueDate.isBefore(best.inst.dueDate))) best = (inst: n, account: a);
    }
    return best;
  }

  /// All payments, newest first
  List<FeePayment> get allPayments =>
      [for (final a in accounts) ...a.payments]..sort((x, y) => y.receivedAt.compareTo(x.receivedAt));

  factory MyFees.fromJson(Map<String, dynamic> j) => MyFees(
    totalBalance: j['totalBalance'] as String,
    accounts: [for (final a in j['accounts'] as List) FeeAccount.fromJson(a as Map<String, dynamic>)],
  );
}
