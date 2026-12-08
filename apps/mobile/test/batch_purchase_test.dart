import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:syntaxworld_mobile/core/api/api_client.dart';
import 'package:syntaxworld_mobile/core/storage/token_store.dart';
import 'package:syntaxworld_mobile/features/courses/domain/course.dart';
import 'package:syntaxworld_mobile/features/student_fees/data/fees_repository.dart';

import 'helpers.dart';

Map<String, Object?> batch({Map<String, Object?>? online, bool enrolled = false}) => {
  'id': 'b1',
  'code': 'WEB1',
  'name': 'Web Batch',
  'startDate': '2026-12-01',
  'endDate': null,
  'status': 'upcoming',
  'schedule': null,
  'seatsLeft': 5,
  'branch': {'code': 'BR01', 'name': 'Main Branch'},
  'enrolled': enrolled,
  'onlineAdmission': online,
};

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  test('open batch: online admission offer parsed; missing = not sold in app', () {
    final b = OpenBatch.fromJson(batch(online: {'price': '20000.00', 'feePlanName': 'Full', 'available': true}));
    expect(b.online!.price, '20000.00');
    expect(b.online!.available, isTrue);
    expect(b.enrolled, isFalse);
    final off = OpenBatch.fromJson(batch(enrolled: true));
    expect(off.online, isNull);
    expect(off.enrolled, isTrue);
  });

  test('buy batch: posts batch id + payment mode; order without fee account parses', () async {
    Object? sent;
    final adapter = FakeAdapter((o) {
      if (o.path == '/finance/online-payments/batch-orders') {
        sent = o.data;
        return (
          status: 201,
          body: {
            'data': {
              'order': {
                'id': 'go1',
                'feeAccountId': null,
                'purpose': 'batch_purchase',
                'batch': {'id': 'b1', 'code': 'WEB1', 'name': 'Web Batch'},
                'amount': '20000.00',
                'status': 'created',
                'createdAt': '2026-11-23T10:00:00.000Z',
              },
              'checkout': {
                'keyId': 'rzp_test_abc',
                'orderId': 'order_1',
                'amount': 2000000,
                'currency': 'INR',
                'name': 'Syntax World',
                'description': 'Admission - Web Batch (Main Branch)',
                'prefill': {'name': 'Asha'},
              },
              'reused': false,
            },
          },
        );
      }
      return (status: 404, body: apiError('NOT_FOUND', 'x', 404));
    });
    final repo = FeesRepository(ApiClient(baseUrl: 'http://test/api/v1', tokens: TokenStore(), adapter: adapter));
    final info = await repo.createBatchOrder('b1');
    expect(sent, {'batchId': 'b1', 'payment': 'full'});
    expect(info.order.feeAccountId, isNull);
    expect(info.order.purpose, 'batch_purchase');
    expect(info.order.batchName, 'Web Batch');
    expect(info.toCheckoutOptions()['amount'], 2000000);

    await repo.createBatchOrder('b1', feePlanId: 'p2', emi: true);
    expect(sent, {'batchId': 'b1', 'feePlanId': 'p2', 'payment': 'first_installment'});
  });
}
