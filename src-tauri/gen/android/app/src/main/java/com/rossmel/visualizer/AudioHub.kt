package com.rossmel.visualizer

import java.util.concurrent.CopyOnWriteArraySet

/**
 * One AudioTap for the whole app, shared by the app's page (NativeBridge) and the overlay
 * (OverlayService). Android has a single Visualizer effect on the output mix, and only one of its
 * clients controls it: with a tap each, the app and the overlay took control from each other
 * until neither got any data. Here there's one client, and every waveform goes to everyone
 * listening. Call from the main thread.
 */
object AudioHub {
    class Listener(
        val isPlaying: () -> Boolean,
        val onData: (ByteArray) -> Unit,
        val onReopen: (String) -> Unit,
    )

    private val listeners = CopyOnWriteArraySet<Listener>()
    private var tap: AudioTap? = null

    val enabled get() = tap?.enabled == true

    /** Start listening (opening the tap if nobody was): its format, or why it couldn't open. */
    fun subscribe(l: Listener): String {
        listeners.add(l)
        val t = tap ?: AudioTap(
            isPlaying = { listeners.any { it.isPlaying() } },
            onData = { waveform -> listeners.forEach { it.onData(waveform) } },
            onReopen = { info -> listeners.forEach { it.onReopen(info) } },
        ).also { tap = it }
        return t.start()
    }

    /** Stop listening; the tap closes when nobody is left. */
    fun unsubscribe(l: Listener) {
        listeners.remove(l)
        if (listeners.isEmpty()) {
            tap?.stop()
            tap = null
        }
    }

    fun describe(): String = tap?.describe() ?: """{"ok":false}"""
}
