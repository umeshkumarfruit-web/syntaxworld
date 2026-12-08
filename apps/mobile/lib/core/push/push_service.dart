import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/router.dart';
import '../../features/auth/presentation/auth_controller.dart';
import '../../features/notifications/data/notifications_repository.dart';
import '../api/api_x.dart';
import '../providers.dart';

/// Firebase project (public app config, not secrets). Build with:
/// --dart-define=FIREBASE_API_KEY=... --dart-define=FIREBASE_APP_ID=...
/// --dart-define=FIREBASE_SENDER_ID=... --dart-define=FIREBASE_PROJECT_ID=...
/// Missing = push off; in-app notifications keep working.
const _fbApiKey = String.fromEnvironment('FIREBASE_API_KEY');
const _fbAppId = String.fromEnvironment('FIREBASE_APP_ID');
const _fbSenderId = String.fromEnvironment('FIREBASE_SENDER_ID');
const _fbProjectId = String.fromEnvironment('FIREBASE_PROJECT_ID');

bool get pushConfigured =>
    _fbApiKey.isNotEmpty && _fbAppId.isNotEmpty && _fbSenderId.isNotEmpty && _fbProjectId.isNotEmpty;

/// Same id as the server (FcmClient.ANDROID_CHANNEL_ID): high importance = heads-up + lock screen
const _channel = AndroidNotificationChannel(
  'syntax_alerts',
  'Alerts',
  description: 'Fees, classes, admissions and announcements',
  importance: Importance.high,
);

final _local = FlutterLocalNotificationsPlugin();

/// Lock-screen / home-screen notifications (FCM). Starts when the user is signed in,
/// sends this phone's token to the server, and opens Notifications when one is tapped.
class PushController {
  PushController(this._ref);

  final Ref _ref;
  bool _ready = false;
  String? _sentFor;
  final _subs = <StreamSubscription<dynamic>>[];

  Future<bool> _init() async {
    if (_ready) return true;
    if (!pushConfigured || kIsWeb || defaultTargetPlatform != TargetPlatform.android) return false;
    try {
      if (Firebase.apps.isEmpty) {
        await Firebase.initializeApp(
          options: const FirebaseOptions(
            apiKey: _fbApiKey,
            appId: _fbAppId,
            messagingSenderId: _fbSenderId,
            projectId: _fbProjectId,
          ),
        );
      }
      await _local.initialize(
        settings: const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher')),
        onDidReceiveNotificationResponse: (_) => _openNotifications(),
      );
      await _local
          .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
          ?.createNotificationChannel(_channel);

      // App open: Android does not show FCM banners itself, so show one
      _subs.add(FirebaseMessaging.onMessage.listen(_showForeground));
      // Tapped while the app was in the background
      _subs.add(FirebaseMessaging.onMessageOpenedApp.listen((_) => _openNotifications()));
      // Registration token (works with the server's HTTP v1 `token` target); newer FID API not used yet
      // ignore: deprecated_member_use
      _subs.add(FirebaseMessaging.instance.onTokenRefresh.listen(_send));
      // Opened from a notification while the app was closed
      final initial = await FirebaseMessaging.instance.getInitialMessage();
      if (initial != null) _openNotifications();
      _ready = true;
      return true;
    } catch (e) {
      debugPrint('Push init failed: $e');
      return false;
    }
  }

  /// Called after sign-in. Asks permission (Android 13+) and registers the token.
  Future<void> start(String userId) async {
    if (!await _init()) return;
    try {
      await FirebaseMessaging.instance.requestPermission();
      // ignore: deprecated_member_use
      final token = await FirebaseMessaging.instance.getToken();
      if (token == null || _sentFor == '$userId:$token') return;
      await _send(token);
      _sentFor = '$userId:$token';
    } catch (e) {
      debugPrint('Push register failed: $e');
    }
  }

  Future<void> _send(String token) async {
    if (_ref.read(authControllerProvider) is! SignedIn) return;
    await _ref.read(apiClientProvider).postJson('/me/push-token', body: {'token': token});
  }

  void stopped() => _sentFor = null;

  Future<void> _showForeground(RemoteMessage m) async {
    _ref.invalidate(unreadCountProvider);
    final n = m.notification;
    if (n == null) return;
    await _local.show(
      id: m.messageId?.hashCode ?? DateTime.now().millisecondsSinceEpoch ~/ 1000,
      title: n.title,
      body: n.body,
      notificationDetails: NotificationDetails(
        android: AndroidNotificationDetails(
          _channel.id,
          _channel.name,
          channelDescription: _channel.description,
          importance: Importance.high,
          priority: Priority.high,
          visibility: NotificationVisibility.public,
          styleInformation: BigTextStyleInformation(n.body ?? ''),
        ),
      ),
    );
  }

  void _openNotifications() {
    _ref.invalidate(unreadCountProvider);
    try {
      _ref.read(routerProvider).push('/notifications');
    } catch (_) {}
  }

  void dispose() {
    for (final s in _subs) {
      s.cancel();
    }
  }
}

final pushControllerProvider = Provider<PushController>((ref) {
  final c = PushController(ref);
  ref.onDispose(c.dispose);
  // Signed in -> register this phone; signed out -> forget (server token removed in logout)
  ref.listen<AuthState>(authControllerProvider, (_, next) {
    if (next is SignedIn) {
      unawaited(c.start(next.session.userId));
    } else if (next is SignedOut) {
      c.stopped();
    }
  }, fireImmediately: true);
  return c;
});
