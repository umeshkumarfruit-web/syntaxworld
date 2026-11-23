import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:razorpay_flutter/razorpay_flutter.dart';

/// Result of the Razorpay Checkout screen. The app never decides "paid" by itself:
/// a success here is only sent to the server for verification.
sealed class CheckoutResult {
  const CheckoutResult();
}

class CheckoutSuccess extends CheckoutResult {
  const CheckoutSuccess({required this.orderId, required this.paymentId, required this.signature});

  final String orderId;
  final String paymentId;
  final String signature;
}

class CheckoutFailed extends CheckoutResult {
  const CheckoutFailed({required this.cancelled, this.message});

  final bool cancelled;
  final String? message;
}

/// Student chose an external wallet app: the result arrives later (webhook / check status)
class CheckoutExternalWallet extends CheckoutResult {
  const CheckoutExternalWallet(this.wallet);

  final String? wallet;
}

/// Wraps the payment SDK so screens can be tested with a fake.
abstract class CheckoutLauncher {
  Future<CheckoutResult> open(Map<String, dynamic> options);
  void dispose();
}

class RazorpayCheckoutLauncher implements CheckoutLauncher {
  Razorpay? _rzp;
  Completer<CheckoutResult>? _pending;

  void _finish(CheckoutResult r) {
    final c = _pending;
    _pending = null;
    if (c != null && !c.isCompleted) c.complete(r);
  }

  Razorpay _sdk() {
    final existing = _rzp;
    if (existing != null) return existing;
    final r = Razorpay()
      ..on(Razorpay.EVENT_PAYMENT_SUCCESS, (PaymentSuccessResponse s) {
        final orderId = s.orderId, paymentId = s.paymentId, signature = s.signature;
        if (orderId == null || paymentId == null || signature == null) {
          _finish(const CheckoutFailed(cancelled: false, message: 'Incomplete response from the payment page'));
        } else {
          _finish(CheckoutSuccess(orderId: orderId, paymentId: paymentId, signature: signature));
        }
      })
      ..on(Razorpay.EVENT_PAYMENT_ERROR, (PaymentFailureResponse f) {
        _finish(CheckoutFailed(cancelled: f.code == Razorpay.PAYMENT_CANCELLED, message: f.message));
      })
      ..on(Razorpay.EVENT_EXTERNAL_WALLET, (ExternalWalletResponse w) {
        _finish(CheckoutExternalWallet(w.walletName));
      });
    return _rzp = r;
  }

  @override
  Future<CheckoutResult> open(Map<String, dynamic> options) {
    _finish(const CheckoutFailed(cancelled: true)); // a previous one left open
    final c = Completer<CheckoutResult>();
    _pending = c;
    _sdk().open(options);
    return c.future;
  }

  @override
  void dispose() {
    _finish(const CheckoutFailed(cancelled: true));
    _rzp?.clear();
    _rzp = null;
  }
}

final checkoutLauncherProvider = Provider.autoDispose<CheckoutLauncher>((ref) {
  final l = RazorpayCheckoutLauncher();
  ref.onDispose(l.dispose);
  return l;
});
