package com.ds4cc.bastionafterdark

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.webkit.JavascriptInterface

/** `window.AndroidHost` in the game's JavaScript (see platform.js). Called on a WebView thread. */
class HostBridge(private val activity: MainActivity) {

    private val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (activity.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
    } else {
        @Suppress("DEPRECATION")
        activity.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }

    /** timings alternate off/on, starting with off; amplitudes (0..255) match them. */
    private class Pattern(val timings: LongArray, val amplitudes: IntArray)

    private val patterns = mapOf(
        "tick" to Pattern(longArrayOf(0, 10), intArrayOf(0, 70)),
        "medium" to Pattern(longArrayOf(0, 28), intArrayOf(0, 150)),
        "heavy" to Pattern(longArrayOf(0, 55), intArrayOf(0, 255)),
        "unlock" to Pattern(longArrayOf(0, 18, 50, 18, 50, 40), intArrayOf(0, 110, 0, 150, 0, 220)),
        "death" to Pattern(longArrayOf(0, 70, 60, 170), intArrayOf(0, 255, 0, 200)),
    )

    @JavascriptInterface
    fun haptic(kind: String) {
        val pattern = patterns[kind] ?: return
        val device = vibrator?.takeIf { it.hasVibrator() } ?: return
        try {
            when {
                Build.VERSION.SDK_INT < Build.VERSION_CODES.O ->
                    @Suppress("DEPRECATION") device.vibrate(pattern.timings, -1)
                device.hasAmplitudeControl() ->
                    device.vibrate(VibrationEffect.createWaveform(pattern.timings, pattern.amplitudes, -1))
                else -> device.vibrate(VibrationEffect.createWaveform(pattern.timings, -1))
            }
        } catch (_: RuntimeException) {
            // Some vendor vibrators reject patterns; haptics are never worth a crash.
        }
    }

    @JavascriptInterface
    fun keepScreenOn(on: Boolean) = activity.setKeepScreenOn(on)

    @JavascriptInterface
    fun exitApp() = activity.runOnUiThread { activity.finish() }

    @JavascriptInterface
    fun version(): String = try {
        activity.packageManager.getPackageInfo(activity.packageName, 0).versionName ?: ""
    } catch (_: Exception) {
        ""
    }
}
