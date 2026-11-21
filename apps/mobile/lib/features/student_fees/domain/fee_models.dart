/// Paise ki values string hi rehti hain (backend jaisa); hisaab `core/utils/money.dart` se paise mein.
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
  });

  final String id;
  final String amount;
  final String mode;
  final String status;
  final DateTime receivedAt;
  final String? receiptNo;

  factory FeePayment.fromJson(Map<String, dynamic> j) => FeePayment(
        id: j['id'] as String,
        amount: j['amount'] as String,
        mode: j['mode'] as String,
        status: j['status'] as String,
        receivedAt: DateTime.parse(j['receivedAt'] as String).toLocal(),
        receiptNo: j['receiptNo'] as String?,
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
  });

  final String id;
  final String status;
  final String batchName;
  final String netAmount;
  final String paidAmount;
  final String balanceAmount;
  final List<Installment> installments;
  final List<FeePayment> payments;

  Installment? get nextDue {
    for (final i in installments) {
      if (i.status != 'paid' && i.status != 'waived') return i;
    }
    return null;
  }

  int get overdueCount => installments.where((i) => i.status == 'overdue').length;

  factory FeeAccount.fromJson(Map<String, dynamic> j) => FeeAccount(
        id: j['id'] as String,
        status: j['status'] as String,
        batchName: ((j['batch'] as Map<String, dynamic>?)?['name'] ?? '-') as String,
        netAmount: j['netAmount'] as String,
        paidAmount: j['paidAmount'] as String,
        balanceAmount: j['balanceAmount'] as String,
        installments: [
          for (final i in (j['installments'] as List? ?? const [])) Installment.fromJson(i as Map<String, dynamic>),
        ],
        payments: [
          for (final p in (j['payments'] as List? ?? const [])) FeePayment.fromJson(p as Map<String, dynamic>),
        ],
      );
}

class MyFees {
  const MyFees({required this.totalBalance, required this.accounts});

  final String totalBalance;
  final List<FeeAccount> accounts;

  factory MyFees.fromJson(Map<String, dynamic> j) => MyFees(
        totalBalance: j['totalBalance'] as String,
        accounts: [for (final a in j['accounts'] as List) FeeAccount.fromJson(a as Map<String, dynamic>)],
      );
}
