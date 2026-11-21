import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:syntaxworld_mobile/app/app.dart';
import 'package:syntaxworld_mobile/core/api/api_client.dart';
import 'package:syntaxworld_mobile/core/providers.dart';
import 'package:syntaxworld_mobile/core/storage/token_store.dart';

import 'helpers.dart';

Widget appWith(FakeAdapter adapter) => ProviderScope(
  overrides: [
    apiClientProvider.overrideWith(
      (ref) => ApiClient(baseUrl: 'http://test/api/v1', tokens: ref.watch(tokenStoreProvider), adapter: adapter),
    ),
  ],
  child: const SyntaxWorldApp(),
);

void main() {
  testWidgets('first launch shows onboarding, then login with validation and server error', (tester) async {
    FlutterSecureStorage.setMockInitialValues({});
    final adapter = FakeAdapter(
      (o) => o.path == '/auth/login'
          ? (status: 401, body: apiError('INVALID_CREDENTIALS', 'Invalid login details', 401))
          : (status: 404, body: apiError('NOT_FOUND', 'x', 404)),
    );
    await tester.pumpWidget(appWith(adapter));
    await tester.pumpAndSettle();

    expect(find.text('Your courses in one place'), findsOneWidget);
    await tester.tap(find.text('Skip'));
    await tester.pumpAndSettle();

    expect(find.text('Welcome back'), findsOneWidget);
    await tester.tap(find.text('Log in'));
    await tester.pumpAndSettle();
    expect(find.text('Enter your email or mobile number'), findsOneWidget);
    expect(find.text('Enter your password'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('login-identifier')), 'student@x.test');
    await tester.enterText(find.byKey(const Key('login-password')), 'Wrongpass2026');
    await tester.tap(find.text('Log in'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('login-error')), findsOneWidget);
    expect(find.textContaining('Incorrect email/phone or password'), findsOneWidget);
    // password is never stored when login fails
    expect(await TokenStore().refreshToken, isNull);
  });

  testWidgets('onboarding is not shown again', (tester) async {
    FlutterSecureStorage.setMockInitialValues({'sw_onboarding_done': '1'});
    await tester.pumpWidget(appWith(FakeAdapter((o) => (status: 404, body: null))));
    await tester.pumpAndSettle();
    expect(find.text('Welcome back'), findsOneWidget);
    expect(find.text('Skip'), findsNothing);
  });

  testWidgets('login as trainer: no self sign-up, loginAs sent, wrong account type shown', (tester) async {
    FlutterSecureStorage.setMockInitialValues({'sw_onboarding_done': '1'});
    Object? sentAs;
    final adapter = FakeAdapter((o) {
      if (o.path == '/auth/login') {
        sentAs = (o.data as Map)['loginAs'];
        return (
          status: 403,
          body: apiError('WRONG_ACCOUNT_TYPE', 'This is not a trainer account. Choose "Student" to log in.', 403),
        );
      }
      return (status: 404, body: null);
    });
    await tester.pumpWidget(appWith(adapter));
    await tester.pumpAndSettle();
    expect(find.text('Create account'), findsOneWidget); // student mode by default

    await tester.tap(find.text('Trainer'));
    await tester.pumpAndSettle();
    expect(find.text('Create account'), findsNothing);
    expect(find.byKey(const Key('trainer-hint')), findsOneWidget);

    await tester.enterText(find.byKey(const Key('login-identifier')), 'student@x.test');
    await tester.enterText(find.byKey(const Key('login-password')), 'Studentpass2026');
    await tester.tap(find.text('Log in'));
    await tester.pumpAndSettle();
    expect(sentAs, 'trainer');
    expect(find.textContaining('not a trainer account'), findsOneWidget);
  });

  testWidgets('register form validates before calling the server', (tester) async {
    FlutterSecureStorage.setMockInitialValues({'sw_onboarding_done': '1'});
    final adapter = FakeAdapter(
      (o) => o.path == '/public/branches'
          ? (
              status: 200,
              body: {
                'data': {
                  'institute': {'name': 'Syntax World'},
                  'branches': [
                    {'id': 'b1', 'code': 'KNP', 'name': 'Kanpur'},
                  ],
                },
              },
            )
          : (status: 404, body: null),
    );
    await tester.pumpWidget(appWith(adapter));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Create account'));
    await tester.pumpAndSettle();
    expect(find.text('Create your account'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('reg-mobile')), '12345');
    await tester.enterText(find.byKey(const Key('reg-password')), 'short');
    await tester.enterText(find.byKey(const Key('reg-password2')), 'different');
    final submit = find.text('Create account').last;
    await tester.ensureVisible(submit);
    await tester.tap(submit);
    await tester.pumpAndSettle();

    expect(find.text('Enter your full name'), findsOneWidget);
    expect(find.text('Enter a valid 10-digit mobile number'), findsOneWidget);
    expect(find.text('Select your branch'), findsOneWidget);
    expect(find.text('Passwords do not match'), findsOneWidget);
    expect(adapter.calls.where((c) => c.path == '/auth/register'), isEmpty);
  });
}
