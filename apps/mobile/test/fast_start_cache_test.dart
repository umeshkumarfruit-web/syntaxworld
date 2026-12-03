import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:syntaxworld_mobile/core/api/api_client.dart';
import 'package:syntaxworld_mobile/core/api/api_x.dart';
import 'package:syntaxworld_mobile/core/api/response_cache.dart';
import 'package:syntaxworld_mobile/core/storage/token_store.dart';

import 'helpers.dart';

class MemCache implements ResponseCache {
  final Map<String, Map<String, dynamic>> m = {};
  @override
  Future<Map<String, dynamic>?> read(String key) async => m[key];
  @override
  Future<void> write(String key, Map<String, dynamic> json) async => m[key] = json;
  @override
  Future<void> clear() async => m.clear();
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  test('first open shows saved data instantly, then fresh data arrives in the background', () async {
    var serverValue = 'new';
    final adapter = FakeAdapter((o) => (status: 200, body: {'data': serverValue}));
    final cache = MemCache()..m['/me/fees'] = {'data': 'old'};
    final api = ApiClient(baseUrl: 'http://x/api/v1', tokens: TokenStore(), adapter: adapter, cache: cache);
    var changed = 0;
    api.onDataChanged = () => changed++;

    // Instant: phone ka pichla data
    expect(await api.getData<String>('/me/fees'), 'old');
    await Future<void>.delayed(const Duration(milliseconds: 400));
    expect(changed, 1);
    expect(cache.m['/me/fees'], {'data': 'new'});
    // Screen dobara padhe: naya data, bina nayi request ke
    final before = adapter.calls.length;
    expect(await api.getData<String>('/me/fees'), 'new');
    expect(adapter.calls.length, before);

    // Baad mein (pull to refresh): seedha server
    await Future<void>.delayed(const Duration(seconds: 4));
    serverValue = 'newer';
    expect(await api.getData<String>('/me/fees'), 'newer');
  });

  test('nothing saved: waits for the server; same data does not trigger a refresh', () async {
    final adapter = FakeAdapter((o) => (status: 200, body: {'data': 1}));
    final cache = MemCache();
    final api = ApiClient(baseUrl: 'http://x/api/v1', tokens: TokenStore(), adapter: adapter, cache: cache);
    var changed = 0;
    api.onDataChanged = () => changed++;
    expect(await api.getData<int>('/batches', query: {'page': 1}), 1);
    expect(cache.m['/batches?page=1'], {'data': 1});

    final api2 = ApiClient(baseUrl: 'http://x/api/v1', tokens: TokenStore(), adapter: adapter, cache: cache);
    api2.onDataChanged = () => changed++;
    expect(await api2.getData<int>('/batches', query: {'page': 1}), 1);
    await Future<void>.delayed(const Duration(milliseconds: 400));
    expect(changed, 0);
  });

  test('logout / other user clears the saved data', () async {
    final cache = MemCache()..m['/me/fees'] = {'data': 'secret'};
    final api = ApiClient(
      baseUrl: 'http://x/api/v1',
      tokens: TokenStore(),
      adapter: FakeAdapter((o) => (status: 200, body: {'data': 'x'})),
      cache: cache,
    );
    await api.clearCache();
    expect(cache.m, isEmpty);
  });
}
