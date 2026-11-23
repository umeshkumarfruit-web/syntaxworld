import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:syntaxworld_mobile/core/api/api_client.dart';
import 'package:syntaxworld_mobile/core/storage/token_store.dart';
import 'package:syntaxworld_mobile/features/student_fees/data/checkout_launcher.dart';
import 'package:syntaxworld_mobile/features/student_fees/data/fees_repository.dart';
import 'package:syntaxworld_mobile/features/student_fees/domain/fee_models.dart';
import 'package:syntaxworld_mobile/features/student_fees/presentation/pay_fees_screen.dart';

import 'helpers.dart';

class FakeLauncher implements CheckoutLauncher {
  FakeLauncher(this.result);

  CheckoutResult result;
  Map<String, dynamic>? opened;

  @override
  Future<CheckoutResult> open(Map<String, dynamic> options) async {
    opened = options;
    return result;
  }

  @override
  void dispose() {}
}

Map<String, Object?> account({bool online = true, String balance = '16000.00'}) => {
  'id': 'fa1',
  'status': 'open',
  'batch': {'name': 'Web Batch'},
  'netAmount': '24000.00',
  'paidAmount': '8000.00',
  'balanceAmount': balance,
  'onlinePaymentAvailable': online,
  'installments': [
    {
      'seq': 1,
      'dueDate': '2026-11-01',
      'amountDue': '8000.00',
      'amountPaid': '8000.00',
      'remaining': '0.00',
      'status': 'paid',
    },
    {
      'seq': 2,
      'dueDate': '2026-12-01',
      'amountDue': '8000.00',
      'amountPaid': '0.00',
      'remaining': '8000.00',
      'status': 'pending',
    },
  ],
  'payments': [],
};

Map<String, Object?> order(String status, {String amount = '8000.00'}) => {
  'id': 'go1',
  'feeAccountId': 'fa1',
  'amount': amount,
  'status': status,
  'createdAt': '2026-11-23T10:00:00.000Z',
  'providerPaymentId': status == 'paid' ? 'pay_abc123' : null,
  'receiptNo': status == 'paid' ? 'RCP-BR01-2026-00007' : null,
};

void main() {
  group('amount rules (same as server)', () {
    test('min 100, max balance, small balance can be paid in full', () {
      expect(validateOnlineAmount(5000, 1600000), contains('Minimum'));
      expect(validateOnlineAmount(1600001, 1600000), contains('more than'));
      expect(validateOnlineAmount(5000, 5000), isNull);
      expect(validateOnlineAmount(10000, 1600000), isNull);
      expect(validateOnlineAmount(null, 1600000), isNotNull);
    });
  });

  test('checkout info parses and the options carry only public values', () {
    final c = CheckoutInfo.fromJson({
      'order': order('created'),
      'checkout': {
        'keyId': 'rzp_test_abc',
        'orderId': 'order_xyz123',
        'amount': 800000,
        'currency': 'INR',
        'name': 'Syntax World',
        'description': 'Fees - Web Batch',
        'prefill': {'name': 'Asha', 'email': 'a@x.test', 'contact': ''},
      },
    });
    final o = c.toCheckoutOptions();
    expect(o['key'], 'rzp_test_abc');
    expect(o['order_id'], 'order_xyz123');
    expect(o['amount'], 800000);
    expect((o['prefill'] as Map).containsKey('contact'), isFalse);
    expect(jsonEncode(o).toLowerCase(), isNot(contains('secret')));
  });

  group('Pay fees screen', () {
    late FakeAdapter adapter;
    late List<Object?> bodies;

    Widget screen(FakeLauncher launcher, {bool online = true, String verifyStatus = 'paid'}) {
      bodies = [];
      adapter = FakeAdapter((o) {
        if (o.path == '/me/fees') {
          return (
            status: 200,
            body: {
              'data': {
                'totalBalance': '16000.00',
                'accounts': [account(online: online)],
              },
            },
          );
        }
        if (o.path == '/finance/online-payments/orders') {
          bodies.add(o.data);
          final amt = (o.data as Map)['amount'] as String;
          return (
            status: 201,
            body: {
              'data': {
                'order': order('created', amount: amt),
                'checkout': {
                  'keyId': 'rzp_test_abc',
                  'orderId': 'order_xyz123',
                  'amount': (double.parse(amt) * 100).round(),
                  'currency': 'INR',
                  'name': 'Syntax World',
                  'description': 'Fees',
                  'prefill': {'name': 'Asha'},
                },
                'reused': false,
              },
            },
          );
        }
        if (o.path == '/finance/online-payments/verify') {
          bodies.add(o.data);
          return (status: 200, body: {'data': order(verifyStatus)});
        }
        if (o.path == '/finance/online-payments') return (status: 200, body: {'data': [], 'meta': {}});
        return (status: 404, body: apiError('NOT_FOUND', 'x', 404));
      });
      return ProviderScope(
        overrides: [
          feesRepositoryProvider.overrideWithValue(
            FeesRepository(ApiClient(baseUrl: 'http://test/api/v1', tokens: TokenStore(), adapter: adapter)),
          ),
          checkoutLauncherProvider.overrideWithValue(launcher),
        ],
        child: const MaterialApp(home: PayFeesScreen(accountId: 'fa1')),
      );
    }

    setUp(() => FlutterSecureStorage.setMockInitialValues({}));

    testWidgets('next installment -> checkout -> server verify -> success with receipt', (tester) async {
      final launcher = FakeLauncher(
        const CheckoutSuccess(orderId: 'order_xyz123', paymentId: 'pay_abc123', signature: 'sig'),
      );
      await tester.pumpWidget(screen(launcher));
      await tester.pumpAndSettle();

      expect(find.text('Next installment'), findsOneWidget);
      await tester.tap(find.text('Pay ₹8,000.00'));
      await tester.pumpAndSettle();

      expect(bodies.first, {'feeAccountId': 'fa1', 'amount': '8000.00'});
      expect(launcher.opened!['key'], 'rzp_test_abc');
      expect(bodies[1], {
        'razorpayOrderId': 'order_xyz123',
        'razorpayPaymentId': 'pay_abc123',
        'razorpaySignature': 'sig',
      });
      expect(find.text('Payment successful'), findsOneWidget);
      expect(find.textContaining('RCP-BR01-2026-00007'), findsOneWidget);
    });

    testWidgets('custom amount below the minimum is blocked before any API call', (tester) async {
      final launcher = FakeLauncher(const CheckoutFailed(cancelled: true));
      await tester.pumpWidget(screen(launcher));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Other amount'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), '50');
      await tester.pump();
      await tester.tap(find.text('Pay ₹50.00'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Minimum online payment'), findsOneWidget);
      expect(bodies, isEmpty);
      expect(launcher.opened, isNull);
    });

    testWidgets('cancelled checkout: nothing is verified', (tester) async {
      final launcher = FakeLauncher(const CheckoutFailed(cancelled: true));
      await tester.pumpWidget(screen(launcher));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Full pending amount'));
      await tester.pump();
      await tester.tap(find.text('Pay ₹16,000.00'));
      await tester.pumpAndSettle();
      expect(bodies.length, 1); // only the order
      expect(find.textContaining('Payment cancelled'), findsOneWidget);
    });

    testWidgets('branch without online payment shows the branch office message', (tester) async {
      await tester.pumpWidget(screen(FakeLauncher(const CheckoutFailed(cancelled: true)), online: false));
      await tester.pumpAndSettle();
      expect(find.text('Online payment is not available'), findsOneWidget);
      expect(find.textContaining('Pay ₹'), findsNothing);
    });
  });
}
