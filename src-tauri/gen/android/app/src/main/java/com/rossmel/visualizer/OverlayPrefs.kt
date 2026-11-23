package com.rossmel.visualizer

import android.content.Context
import org.json.JSONObject

/**
 * The overlay's last style and every style's settings, kept by the app so the overlay can come
 * back from places that aren't the page: the Quick Settings tile, the notification, the floating
 * panel. The page sends them here whenever they change (NativeBridge), and reads them back.
 */
object OverlayPrefs {
    /** In menu order; src/overlay/modes.ts keeps the same list. */
    val MODES = listOf("halo", "horizon", "orbit", "curtain", "embers", "rain", "wave", "lyrics")

    private fun prefs(c: Context) = c.getSharedPreferences("overlay", Context.MODE_PRIVATE)

    fun last(c: Context): String = prefs(c).getString("last", null)?.takeIf { it in MODES } ?: MODES[0]

    fun options(c: Context): String = prefs(c).getString("options", null) ?: "{}"

    fun save(c: Context, mode: String? = null, options: String? = null) {
        val e = prefs(c).edit()
        if (mode != null && mode in MODES) e.putString("last", mode)
        if (options != null && runCatching { JSONObject(options) }.isSuccess) e.putString("options", options)
        e.apply()
    }

    /** The style after (or before) this one, wrapping around. */
    fun step(mode: String?, by: Int): String {
        val i = MODES.indexOf(mode)
        return MODES[((if (i < 0) -1 else i) + by + MODES.size) % MODES.size]
    }
}
