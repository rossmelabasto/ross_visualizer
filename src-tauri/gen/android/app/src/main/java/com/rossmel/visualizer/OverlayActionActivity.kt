package com.rossmel.visualizer

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import androidx.core.content.ContextCompat

/**
 * An invisible step between the notification or the Quick Settings tile and the overlay service.
 * Opening an activity (unlike a service) closes the notification shade, so the floating panel
 * isn't left under it, and Android lets a visible app start its foreground service, which the
 * tile on its own may not. It passes the action on and closes at once.
 */
class OverlayActionActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val action = when (intent?.getStringExtra(EXTRA_DO)) {
            "panel" -> OverlayService.ACTION_PANEL
            else -> null
        }
        if (OverlayService.canDraw(this)) {
            val service = Intent(this, OverlayService::class.java)
            if (action != null) service.action = action
            ContextCompat.startForegroundService(this, service)
        } else {
            // The permission is off: the app explains it and has the button for it.
            startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        finish()
        overridePendingTransition(0, 0)
    }

    companion object {
        const val EXTRA_DO = "do"
    }
}
