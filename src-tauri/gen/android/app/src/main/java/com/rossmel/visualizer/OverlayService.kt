package com.rossmel.visualizer

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.service.quicksettings.TileService
import android.content.ComponentName
import android.util.Base64
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.app.NotificationCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

/**
 * The overlay: a transparent, untouchable window above every app that runs overlay.html, the same
 * page the desktop app draws its overlay with. It lives in a foreground service so it keeps going
 * with the app closed, and it hears the music on its own (AudioTap + MediaWatcher).
 *
 * It can be driven without opening the app: its notification has "Next style", "Settings" (a
 * floating panel with the style picker and its settings, panel.html) and "Turn off", and a Quick
 * Settings tile (OverlayTile) turns it on and off. The last style and its settings are kept in
 * OverlayPrefs for that.
 *
 * Android only lets touches through a window of another app when it's at most 80 % opaque.
 */
class OverlayService : Service() {
    companion object {
        const val EXTRA_MODE = "mode"
        const val EXTRA_OPTIONS = "options"
        const val ACTION_STOP = "com.rossmel.visualizer.OVERLAY_STOP"
        const val ACTION_NEXT = "com.rossmel.visualizer.OVERLAY_NEXT"
        const val ACTION_PANEL = "com.rossmel.visualizer.OVERLAY_PANEL"
        private const val CHANNEL = "overlay"
        private const val NOTIFICATION_ID = 7
        /** Android lets touches through another app's window only up to this opacity. */
        private const val MAX_ALPHA = 0.8f
        private const val PANEL_WIDTH_DP = 340
        private const val PANEL_TOP_DP = 56

        @Volatile
        var mode: String? = null
            private set

        fun canDraw(context: Context) = Settings.canDrawOverlays(context)
    }

    private val main = Handler(Looper.getMainLooper())
    private var windowManager: WindowManager? = null
    private var webView: WebView? = null
    private var params: WindowManager.LayoutParams? = null
    private var audio: AudioHub.Listener? = null
    private var media: MediaWatcher? = null
    private var options = "{}"
    private var lastMedia = "null"
    private var ready = false
    private var panel: WebView? = null
    private var panelParams: WindowManager.LayoutParams? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP || !canDraw(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        options = intent?.getStringExtra(EXTRA_OPTIONS) ?: if (webView == null) OverlayPrefs.options(this) else options
        val asked = when (intent?.action) {
            ACTION_NEXT -> OverlayPrefs.step(mode, 1)
            else -> intent?.getStringExtra(EXTRA_MODE) ?: mode ?: OverlayPrefs.last(this)
        }
        startInForeground()
        if (webView == null) open()
        setMode(asked)
        if (intent?.action == ACTION_PANEL) togglePanel()
        return START_STICKY
    }

    private fun setMode(m: String) {
        mode = m
        OverlayPrefs.save(this, m, options)
        applyOpacity()
        push()
        pushPanel()
        TileService.requestListeningState(this, ComponentName(this, OverlayTile::class.java))
    }

    private fun startInForeground() {
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Overlay", NotificationManager.IMPORTANCE_LOW))
        }
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val service = { code: Int, action: String ->
            PendingIntent.getService(this, code, Intent(this, OverlayService::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE)
        }
        val n: Notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_tile)
            .setContentTitle("ross_visualizer")
            .setContentText(getString(R.string.overlay_on))
            .setContentIntent(open)
            .addAction(0, getString(R.string.overlay_next), service(2, ACTION_NEXT))
            // Through an activity, so the notification shade closes and the panel shows.
            .addAction(0, getString(R.string.overlay_settings), PendingIntent.getActivity(
                this, 3,
                Intent(this, OverlayActionActivity::class.java)
                    .putExtra(OverlayActionActivity.EXTRA_DO, "panel")
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            ))
            .addAction(0, getString(R.string.overlay_stop), service(1, ACTION_STOP))
            .setOngoing(true)
            .setSilent(true)
            .build()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIFICATION_ID, n)
        }
    }

    /** A WebView that serves the built page (dist/, copied into the APK's assets: see app/build.gradle.kts). */
    @SuppressLint("SetJavaScriptEnabled")
    private fun pageView(): WebView {
        val loader = WebViewAssetLoader.Builder().addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        val view = WebView(this)
        view.setBackgroundColor(Color.TRANSPARENT)
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.mediaPlaybackRequiresUserGesture = false
        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)
        }
        return view
    }

    @SuppressLint("JavascriptInterface")
    private fun open() {
        val wm = getSystemService(WindowManager::class.java)
        windowManager = wm
        val view = pageView()
        view.addJavascriptInterface(PageBridge(), "RossAndroid")
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        )
        params.alpha = MAX_ALPHA
        this.params = params
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            params.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        wm.addView(view, params)
        webView = view
        view.loadUrl("https://appassets.androidplatform.net/overlay.html?android=1")

        val watcher = MediaWatcher(this) { data ->
            lastMedia = data
            emit("media", data)
        }.also { it.start() }
        media = watcher
        val listener = AudioHub.Listener(
            isPlaying = { watcher.isPlaying() },
            onData = { waveform ->
                if (ready) {
                    val b64 = Base64.encodeToString(waveform, Base64.NO_WRAP)
                    main.post { webView?.evaluateJavascript("window.__rossAudio && window.__rossAudio('$b64')", null) }
                }
            },
            onReopen = { info -> emit("audio", info) },
        )
        audio = listener
        AudioHub.subscribe(listener)
    }

    /** The "Opacity" slider (options.android.opacity), capped where touches still go through. */
    private fun applyOpacity() {
        val p = params ?: return
        val asked = try {
            JSONObject(options).optJSONObject("android")?.optDouble("opacity", MAX_ALPHA.toDouble()) ?: MAX_ALPHA.toDouble()
        } catch (e: Exception) {
            MAX_ALPHA.toDouble()
        }
        val alpha = asked.toFloat().coerceIn(0.2f, MAX_ALPHA)
        if (alpha != p.alpha) {
            p.alpha = alpha
            webView?.let { windowManager?.updateViewLayout(it, p) }
        }
    }

    private fun emit(type: String, data: String) {
        main.post {
            webView?.evaluateJavascript("window.__rossNative && window.__rossNative(${JSONObject.quote(type)}, $data)", null)
        }
    }

    /**
     * Style, settings, audio format and the current song, sent once the page is ready and on
     * every change of style or settings. The song is reported afresh (its position computed now):
     * the last report may be minutes old, and the lyrics would jump back to it.
     */
    private fun push() {
        if (!ready) return
        emit("overlay", JSONObject().put("mode", mode).put("options", JSONObject(options)).toString())
        if (audio != null) emit("audio", AudioHub.describe())
        media?.resend() ?: emit("media", lastMedia)
    }

    /** What overlay.html reaches as window.RossAndroid. */
    inner class PageBridge {
        @JavascriptInterface
        fun ready() {
            main.post {
                ready = true
                push()
            }
        }
    }

    // ------------------------------------------------------------------ the floating panel

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    /**
     * panel.html in a small window above the other apps: touchable (unlike the overlay), so it
     * takes the touches on it; a touch outside or Back closes it.
     */
    @SuppressLint("ClickableViewAccessibility", "JavascriptInterface")
    private fun togglePanel() {
        if (panel != null) {
            closePanel()
            return
        }
        val wm = windowManager ?: return
        val view = pageView()
        view.addJavascriptInterface(PanelBridge(), "RossPanel")
        val p = WindowManager.LayoutParams(
            dp(PANEL_WIDTH_DP).coerceAtMost(resources.displayMetrics.widthPixels - dp(24)),
            dp(420),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH,
            PixelFormat.TRANSLUCENT,
        )
        p.gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
        p.y = dp(PANEL_TOP_DP)
        view.setOnTouchListener { _, e ->
            if (e.action == MotionEvent.ACTION_OUTSIDE) {
                closePanel()
                true
            } else false
        }
        view.setOnKeyListener { _, code, e ->
            if (code == KeyEvent.KEYCODE_BACK && e.action == KeyEvent.ACTION_UP) {
                closePanel()
                true
            } else false
        }
        wm.addView(view, p)
        panel = view
        panelParams = p
        view.loadUrl("https://appassets.androidplatform.net/panel.html?android=1")
    }

    private fun closePanel() {
        val view = panel ?: return
        panel = null
        panelParams = null
        main.post {
            windowManager?.removeView(view)
            view.destroy()
        }
    }

    private fun panelState() = JSONObject().put("mode", mode ?: JSONObject.NULL).put("options", JSONObject(options)).toString()

    /** Tell the panel about a change made elsewhere (the notification's "Next style"). */
    private fun pushPanel() {
        panel?.evaluateJavascript("window.__rossPanel && window.__rossPanel(${panelState()})", null)
    }

    /** What panel.html reaches as window.RossPanel. */
    inner class PanelBridge {
        @JavascriptInterface
        fun state(): String = panelState()

        /** A style, or "" to turn the overlay (and this panel) off. */
        @JavascriptInterface
        fun setOverlay(m: String) {
            main.post {
                if (m.isEmpty()) stopSelf() else if (m in OverlayPrefs.MODES) setMode(m)
            }
        }

        @JavascriptInterface
        fun setOptions(json: String) {
            main.post {
                if (runCatching { JSONObject(json) }.isFailure) return@post
                options = json
                OverlayPrefs.save(this@OverlayService, options = json)
                applyOpacity()
                push()
            }
        }

        /** The page measured itself (CSS pixels): fit the window to it. */
        @JavascriptInterface
        fun fit(height: Double) {
            main.post {
                val view = panel ?: return@post
                val p = panelParams ?: return@post
                p.height = (height * resources.displayMetrics.density).toInt().coerceIn(dp(120), resources.displayMetrics.heightPixels - dp(80))
                windowManager?.updateViewLayout(view, p)
            }
        }

        @JavascriptInterface
        fun close() = closePanel()
    }

    override fun onDestroy() {
        mode = null
        ready = false
        closePanel()
        audio?.let { AudioHub.unsubscribe(it) }
        audio = null
        media?.stop()
        webView?.let {
            windowManager?.removeView(it)
            it.destroy()
        }
        webView = null
        TileService.requestListeningState(this, ComponentName(this, OverlayTile::class.java))
        super.onDestroy()
    }
}
