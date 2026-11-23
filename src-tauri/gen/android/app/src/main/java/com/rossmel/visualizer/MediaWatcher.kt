package com.rossmel.visualizer

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.VolumeProvider
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.support.v4.media.session.MediaControllerCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/** Exists so the user can grant notification access, which is what lets us read media sessions. */
class MediaListener : NotificationListenerService()

/**
 * Follows the media session that is playing (Spotify, YouTube, a browser…) and reports what's on,
 * the same shape the desktop app gets from MPRIS: player, status, title, artist, album, the
 * artwork (as a data: URL, sent only when it changes), length and position (seconds), volume
 * (0–1), and shuffle and repeat when the player offers them.
 *
 * Shuffle and repeat aren't in Android's own MediaController: they come through AndroidX's
 * MediaControllerCompat, which talks to the MediaSessionCompat most players (Spotify included)
 * are built on.
 */
class MediaWatcher(private val context: Context, private val onChange: (String) -> Unit) {
    private val manager = context.getSystemService(MediaSessionManager::class.java)
    private val component = ComponentName(context, MediaListener::class.java)
    private val handler = Handler(Looper.getMainLooper())
    private var controller: MediaController? = null
    private var compat: MediaControllerCompat? = null
    private var listening = false
    private var lastArtKey: String? = null

    private val sessionsListener = MediaSessionManager.OnActiveSessionsChangedListener { list -> pick(list ?: emptyList()) }

    private val callback = object : MediaController.Callback() {
        override fun onMetadataChanged(metadata: MediaMetadata?) = report()
        override fun onPlaybackStateChanged(state: PlaybackState?) {
            // Another app may have started playing: re-pick, then report.
            pick(sessions())
        }
        override fun onSessionDestroyed() = pick(sessions())
        override fun onAudioInfoChanged(info: MediaController.PlaybackInfo) = report()
    }

    private val compatCallback = object : MediaControllerCompat.Callback() {
        override fun onShuffleModeChanged(shuffleMode: Int) = report()
        override fun onRepeatModeChanged(repeatMode: Int) = report()
    }

    /** The volume keys change the music stream without telling the session: listen for that too. */
    private val volumeReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, i: Intent?) = report()
    }

    fun isPlaying() = controller?.playbackState?.state == PlaybackState.STATE_PLAYING

    fun hasAccess(): Boolean {
        val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: ""
        return enabled.split(":").any { ComponentName.unflattenFromString(it) == component }
    }

    private fun sessions(): List<MediaController> =
        try { manager.getActiveSessions(component) } catch (e: SecurityException) { emptyList() }

    fun start() {
        if (!hasAccess()) return
        if (!listening) {
            try {
                manager.addOnActiveSessionsChangedListener(sessionsListener, component, handler)
                listening = true
                val filter = IntentFilter("android.media.VOLUME_CHANGED_ACTION")
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    context.registerReceiver(volumeReceiver, filter, Context.RECEIVER_EXPORTED)
                } else {
                    context.registerReceiver(volumeReceiver, filter)
                }
            } catch (e: SecurityException) {
                return
            }
        }
        pick(sessions())
    }

    fun stop() {
        if (listening) {
            manager.removeOnActiveSessionsChangedListener(sessionsListener)
            try {
                context.unregisterReceiver(volumeReceiver)
            } catch (_: Exception) {
            }
        }
        listening = false
        controller?.unregisterCallback(callback)
        compat?.unregisterCallback(compatCallback)
        controller = null
        compat = null
    }

    private fun pick(list: List<MediaController>) {
        val playing = list.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING }
        val next = playing ?: list.firstOrNull()
        if (next?.sessionToken != controller?.sessionToken) {
            controller?.unregisterCallback(callback)
            compat?.unregisterCallback(compatCallback)
            controller = next
            next?.registerCallback(callback, handler)
            compat = next?.let {
                try {
                    MediaControllerCompat(context, MediaSessionCompat.Token.fromToken(it.sessionToken))
                        .also { c -> c.registerCallback(compatCallback, handler) }
                } catch (e: Exception) {
                    null
                }
            }
            lastArtKey = null
        }
        report()
    }

    /**
     * Report again now, artwork included: for a page that (re)starts listening. The position is
     * computed afresh; resending an old report would put the lyrics back to where the song was
     * then.
     */
    fun resend() {
        lastArtKey = null
        report()
    }

    private fun report() {
        val c = controller
        if (c == null) {
            onChange("null")
            return
        }
        val m = c.metadata
        val title = m?.getString(MediaMetadata.METADATA_KEY_TITLE) ?: m?.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE) ?: ""
        val artist = m?.getString(MediaMetadata.METADATA_KEY_ARTIST)
            ?: m?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)
            ?: m?.getString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE) ?: ""
        val status = when (c.playbackState?.state) {
            PlaybackState.STATE_PLAYING -> "Playing"
            PlaybackState.STATE_PAUSED -> "Paused"
            else -> "Stopped"
        }
        val state = c.playbackState
        // Where the song is now: the position the player last reported, moved on by the time
        // since (at the player's speed) while it plays.
        var position = state?.position ?: 0L
        if (state?.state == PlaybackState.STATE_PLAYING && state.lastPositionUpdateTime > 0) {
            position += ((SystemClock.elapsedRealtime() - state.lastPositionUpdateTime) * state.playbackSpeed).toLong()
        }
        val actions = state?.actions ?: 0L
        val json = JSONObject()
            .put("player", appLabel(c.packageName))
            .put("status", status)
            .put("title", title)
            .put("artist", artist)
            .put("album", m?.getString(MediaMetadata.METADATA_KEY_ALBUM) ?: "")
            .put("length", maxOf(0L, m?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0L) / 1000.0)
            .put("position", maxOf(0L, position) / 1000.0)
            .put("canSeek", actions and PlaybackState.ACTION_SEEK_TO != 0L)
        c.playbackInfo?.let { info ->
            if (info.volumeControl != VolumeProvider.VOLUME_CONTROL_FIXED && info.maxVolume > 0) {
                json.put("volume", info.currentVolume.toDouble() / info.maxVolume)
            }
        }
        compat?.let { cc ->
            if (actions and PlaybackStateCompat.ACTION_SET_SHUFFLE_MODE != 0L) {
                when (cc.shuffleMode) {
                    PlaybackStateCompat.SHUFFLE_MODE_NONE -> json.put("shuffle", false)
                    PlaybackStateCompat.SHUFFLE_MODE_ALL, PlaybackStateCompat.SHUFFLE_MODE_GROUP -> json.put("shuffle", true)
                }
            }
            if (actions and PlaybackStateCompat.ACTION_SET_REPEAT_MODE != 0L) {
                when (cc.repeatMode) {
                    PlaybackStateCompat.REPEAT_MODE_NONE -> json.put("loop", "None")
                    PlaybackStateCompat.REPEAT_MODE_ONE -> json.put("loop", "Track")
                    PlaybackStateCompat.REPEAT_MODE_ALL, PlaybackStateCompat.REPEAT_MODE_GROUP -> json.put("loop", "Playlist")
                }
            }
        }
        val bitmap = m?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)
            ?: m?.getBitmap(MediaMetadata.METADATA_KEY_ART)
            ?: m?.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)
        val artKey = "${c.packageName}|$title|$artist|${bitmap?.width}x${bitmap?.height}"
        json.put("artKey", artKey)
        if (artKey != lastArtKey) {
            lastArtKey = artKey
            json.put("art", bitmap?.let { toDataUrl(it) } ?: "")
        }
        onChange(json.toString())
    }

    private fun appLabel(pkg: String): String = try {
        val pm = context.packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
    } catch (e: Exception) {
        pkg
    }

    private fun toDataUrl(src: Bitmap): String {
        val scale = 512f / maxOf(src.width, src.height)
        val bmp = if (scale < 1f) Bitmap.createScaledBitmap(src, (src.width * scale).toInt(), (src.height * scale).toInt(), true) else src
        val out = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.JPEG, 88, out)
        return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }

    fun control(action: String) {
        val c = controller ?: return
        val t = c.transportControls
        when (action) {
            "play-pause" -> if (c.playbackState?.state == PlaybackState.STATE_PLAYING) t.pause() else t.play()
            "next" -> t.skipToNext()
            "previous" -> t.skipToPrevious()
        }
    }

    /** Seek (`position`, seconds), `volume` (0–1), `shuffle` (true/false) or `loop` ("None", "Track", "Playlist"). */
    fun set(what: String, value: String) {
        val c = controller ?: return
        val v = try {
            org.json.JSONTokener(value).nextValue()
        } catch (e: Exception) {
            return
        }
        when (what) {
            "position" -> (v as? Number)?.let { c.transportControls.seekTo((it.toDouble() * 1000).toLong()) }
            "volume" -> (v as? Number)?.let { n ->
                val max = c.playbackInfo?.maxVolume ?: return
                c.setVolumeTo(Math.round(n.toDouble().coerceIn(0.0, 1.0) * max).toInt(), 0)
            }
            "shuffle" -> (v as? Boolean)?.let {
                compat?.transportControls?.setShuffleMode(if (it) PlaybackStateCompat.SHUFFLE_MODE_ALL else PlaybackStateCompat.SHUFFLE_MODE_NONE)
            }
            "loop" -> (v as? String)?.let {
                val mode = when (it) {
                    "Track" -> PlaybackStateCompat.REPEAT_MODE_ONE
                    "Playlist" -> PlaybackStateCompat.REPEAT_MODE_ALL
                    else -> PlaybackStateCompat.REPEAT_MODE_NONE
                }
                compat?.transportControls?.setRepeatMode(mode)
            }
        }
        // Volume changes on the local stream don't always come back as an event.
        handler.postDelayed({ report() }, 250)
    }
}
