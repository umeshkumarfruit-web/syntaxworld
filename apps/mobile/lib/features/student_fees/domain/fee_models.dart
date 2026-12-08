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
    reference: (j['upiReference'] ?? j['gatewayPaymentId']) as String?,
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
    this.onlinePaymentAvailable = false,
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

  /// Backend decides: branch has an active payment account and fees are pending
  final bool onlinePaymentAvailable;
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
    onlinePaymentAvailable: (j['onlinePaymentAvailable'] ?? false) as bool,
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

/// One online payment attempt (Razorpay order) from `/finance/online-payments`
class OnlineOrder {
  const OnlineOrder({
    required this.id,
    required this.feeAccountId,
    required this.amount,
    required this.status,
    required this.createdAt,
    this.purpose = 'fee_payment',
    this.batchName,
    this.method,
    this.providerPaymentId,
    this.receiptNo,
    this.failureReason,
  });

  final String id;

  /// Null for a batch purchase until the payment is captured
  final String? feeAccountId;
  final String amount;

  /// fee_payment | batch_purchase
  final String purpose;
  final String? batchName;

  /// created | paid | failed | expired | needs_review
  final String status;
  final DateTime createdAt;
  final String? method;
  final String? providerPaymentId;
  final String? receiptNo;
  final String? failureReason;

  bool get isPaid => status == 'paid';

  /// Worth showing in "Pending online payments" (money may be on its way)
  bool get isPending => status == 'created' || status == 'failed' || status == 'needs_review';

  String get statusLabel => switch (status) {
    'created' => 'Waiting',
    'paid' => 'Paid',
    'failed' => 'Failed',
    'expired' => 'Expired',
    'needs_review' => 'Under review',
    _ => status,
  };

  factory OnlineOrder.fromJson(Map<String, dynamic> j) => OnlineOrder(
    id: j['id'] as String,
    feeAccountId: j['feeAccountId'] as String?,
    amount: j['amount'] as String,
    purpose: (j['purpose'] ?? 'fee_payment') as String,
    batchName: (j['batch'] as Map<String, dynamic>?)?['name'] as String?,
    status: j['status'] as String,
    createdAt: DateTime.parse(j['createdAt'] as String).toLocal(),
    method: j['method'] as String?,
    providerPaymentId: j['providerPaymentId'] as String?,
    receiptNo: j['receiptNo'] as String?,
    failureReason: j['failureReason'] as String?,
  );
}

/// What the Razorpay Checkout needs. Only public values: never a secret.
class CheckoutInfo {
  const CheckoutInfo({
    required this.order,
    required this.keyId,
    required this.orderId,
    required this.amountPaise,
    required this.currency,
    required this.name,
    required this.description,
    required this.prefill,
  });

  final OnlineOrder order;
  final String keyId;
  final String orderId;
  final int amountPaise;
  final String currency;
  final String name;
  final String description;
  final Map<String, String> prefill;

  /// Options map for `Razorpay.open`
  Map<String, dynamic> toCheckoutOptions() => {
    'key': keyId,
    'order_id': orderId,
    'amount': amountPaise,
    'currency': currency,
    'name': name,
    'description': description,
    'prefill': {
      for (final e in prefill.entries)
        if (e.value.isNotEmpty) e.key: e.value,
    },
    'retry': {'enabled': true, 'max_count': 2},
    'theme': {'color': '#4F46E5'},
    // UPI first; card / net banking stay available below it
    // No custom display blocks: a UPI-only block opened an app list that never loaded (test mode
    // has no UPI apps). Razorpay's default checkout already puts UPI first and keeps UPI ID / card /
    // net banking; installed UPI apps show up with live keys (AndroidManifest <queries>).
  };

  factory CheckoutInfo.fromJson(Map<String, dynamic> j) {
    final c = j['checkout'] as Map<String, dynamic>;
    return CheckoutInfo(
      order: OnlineOrder.fromJson(j['order'] as Map<String, dynamic>),
      keyId: c['keyId'] as String,
      orderId: c['orderId'] as String,
      amountPaise: c['amount'] as int,
      currency: c['currency'] as String,
      name: c['name'] as String,
      description: c['description'] as String,
      prefill: {
        for (final e in ((c['prefill'] as Map<String, dynamic>?) ?? const {}).entries) e.key: '${e.value ?? ''}',
      },
    );
  }
}
