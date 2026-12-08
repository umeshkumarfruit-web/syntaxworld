package com.syntaxworld.syntaxworld_mobile

import android.view.WindowManager
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // Lesson video khula ho tab screenshot / screen recording band (FLAG_SECURE).
        // Baaki app mein (fee receipt waghera) screenshot chalta rahe.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "syntaxworld/secure_screen")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "on" -> { window.addFlags(WindowManager.LayoutParams.FLAG_SECURE); result.success(null) }
                    "off" -> { window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE); result.success(null) }
                    else -> result.notImplemented()
                }
            }
    }
}
