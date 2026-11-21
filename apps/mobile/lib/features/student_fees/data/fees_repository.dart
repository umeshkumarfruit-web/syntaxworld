import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/providers.dart';
import '../domain/fee_models.dart';

class FeesRepository {
  FeesRepository(this._api);

  final ApiClient _api;

  Future<MyFees> myFees() async {
    try {
      final r = await _api.dio.get<Map<String, dynamic>>('/me/fees');
      return MyFees.fromJson(r.data!['data'] as Map<String, dynamic>);
    } catch (e) {
      throw ApiError.from(e);
    }
  }
}

final feesRepositoryProvider = Provider<FeesRepository>((ref) => FeesRepository(ref.watch(apiClientProvider)));

final myFeesProvider = FutureProvider.autoDispose<MyFees>((ref) => ref.watch(feesRepositoryProvider).myFees());
