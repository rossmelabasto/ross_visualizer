package com.rossmel.visualizer

import android.media.audiofx.Visualizer
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import org.json.JSONObject

/**
 * Everything the phone plays, through Android's Visualizer on session 0 (the output mix), as
 * 8-bit waveforms. Used by the app (NativeBridge) and by the overlay (OverlayService).
 *
 * The Visualizer sometimes goes quiet for good while music plays: when the output changes
 * (Bluetooth, speaker), when the system restarts its sound effects, or when another Visualizer
 * on the same session (another app's) takes over. A watchdog notices that (no data at all for
 * 2 s, or a flat line for 3 s while a player says it's playing) and opens it again.
 * The app and its overlay share one tap (AudioHub), so they don't take it from each other.
 */
class AudioTap(
    /** Whether a player says it's playing (MediaWatcher), to tell silence from a dead tap. */
    private val isPlaying: () -> Boolean,
    /** Each waveform, on the Visualizer's own thread. */
    private val onData: (ByteArray) -> Unit,
    /** After the watchdog reopened the tap: its format, as `describe()` gives it. */
    private val onReopen: (String) -> Unit = {},
) {
    private val main = Handler(Looper.getMainLooper())
    private var visualizer: Visualizer? = null
    @Volatile private var lastData = 0L
    @Volatile private var lastSound = 0L
    private var lastReopen = 0L
    private var watching = false

    val enabled get() = visualizer?.enabled == true

    /** Open it (or keep the one that's open): its format, or why it couldn't. */
    fun start(): String {
        visualizer?.let { if (it.enabled) return describe(it) }
        val result = open()
        if (!watching) {
            watching = true
            main.postDelayed(watchdog, CHECK_MS)
        }
        return result
    }

    fun stop() {
        watching = false
        main.removeCallbacks(watchdog)
        close()
    }

    private fun open(): String = try {
        close()
        val v = Visualizer(0)
        v.enabled = false
        v.captureSize = Visualizer.getCaptureSizeRange()[1]
        // Normalized: the scenes react the same at any volume.
        v.scalingMode = Visualizer.SCALING_MODE_NORMALIZED
        v.setDataCaptureListener(object : Visualizer.OnDataCaptureListener {
            override fun onWaveFormDataCapture(vis: Visualizer, waveform: ByteArray, samplingRate: Int) {
                val now = SystemClock.elapsedRealtime()
                lastData = now
                // Silence is a flat line at 128 (the bytes are unsigned).
                if (waveform.any { val b = it.toInt() and 0xff; b < 126 || b > 130 }) lastSound = now
                onData(waveform)
            }

            override fun onFftDataCapture(vis: Visualizer, fft: ByteArray, samplingRate: Int) {}
        }, Visualizer.getMaxCaptureRate(), true, false)
        v.enabled = true
        visualizer = v
        val now = SystemClock.elapsedRealtime()
        lastData = now
        lastSound = now
        describe(v)
    } catch (e: Exception) {
        visualizer = null
        JSONObject().put("ok", false).put("reason", e.message ?: e.javaClass.simpleName).toString()
    }

    private fun close() {
        visualizer?.let {
            try {
                it.enabled = false
                it.release()
            } catch (_: Exception) {
            }
        }
        visualizer = null
    }

    private val watchdog = object : Runnable {
        override fun run() {
            if (!watching) return
            val now = SystemClock.elapsedRealtime()
            // Losing control of the effect (to another app's Visualizer) shows up as no data.
            val dead = visualizer == null || now - lastData > NO_DATA_MS
            val flat = isPlaying() && now - lastSound > FLAT_MS
            if ((dead || flat) && now - lastReopen > REOPEN_EVERY_MS) {
                lastReopen = now
                val result = open()
                if (JSONObject(result).optBoolean("ok")) onReopen(result)
            }
            main.postDelayed(this, CHECK_MS)
        }
    }

    fun describe(): String = visualizer?.let { describe(it) } ?: JSONObject().put("ok", false).toString()

    private fun describe(v: Visualizer) = JSONObject()
        .put("ok", true)
        .put("rate", v.samplingRate / 1000)
        .put("size", v.captureSize)
        .put("hz", Visualizer.getMaxCaptureRate() / 1000.0)
        .toString()

    companion object {
        private const val CHECK_MS = 1000L
        private const val NO_DATA_MS = 2000L
        private const val FLAT_MS = 3000L
        private const val REOPEN_EVERY_MS = 4000L
    }
}
