import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/config.dart';
import 'api/api_client.dart';
import 'storage/token_store.dart';

/// main_dev / main_prod isse override karte hain
final configProvider = Provider<AppConfig>((ref) => AppConfig.dev);

final tokenStoreProvider = Provider<TokenStore>((ref) => TokenStore());

final apiClientProvider = Provider<ApiClient>((ref) {
  return ApiClient(
    baseUrl: ref.watch(configProvider).apiBaseUrl,
    tokens: ref.watch(tokenStoreProvider),
  );
});
