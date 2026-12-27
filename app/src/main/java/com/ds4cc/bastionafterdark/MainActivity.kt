package com.ds4cc.bastionafterdark

import android.annotation.SuppressLint
import android.graphics.Color
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream

/** Hosts the HTML5 game from the APK's assets in a full-screen, offline WebView. */
class MainActivity : ComponentActivity() {

    private lateinit var root: FrameLayout
    private var web: WebView? = null
    private var pageReady = false

    private val assetLoader by lazy {
        WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                } else {
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                }
            }
        }

        volumeControlStream = AudioManager.STREAM_MUSIC // volume keys set game volume even in silence

        root = FrameLayout(this).apply { setBackgroundColor(BACKDROP) }
        setContentView(root)
        attachWebView()
        hideSystemBars()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = forwardBack()
        })
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun attachWebView() {
        pageReady = false
        val view = WebView(this)
        web = view
        view.setBackgroundColor(BACKDROP)
        view.setLayerType(View.LAYER_TYPE_NONE, null) // draw through the window's hardware pipeline
        view.overScrollMode = View.OVER_SCROLL_NEVER
        view.isVerticalScrollBarEnabled = false
        view.isHorizontalScrollBarEnabled = false
        view.isHapticFeedbackEnabled = false
        view.isLongClickable = false
        view.setOnLongClickListener { true } // no text selection or context menus
        view.isFocusable = true
        view.isFocusableInTouchMode = true

        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            textZoom = 100 // the HUD is laid out in fixed gutters; system font scaling would clip it
            cacheMode = WebSettings.LOAD_NO_CACHE
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
        }
        view.addJavascriptInterface(HostBridge(this), "AndroidHost")
        view.webViewClient = GameClient()

        // Older WebViews don't report env(safe-area-inset-*) reliably, so pass the cutout along.
        ViewCompat.setOnApplyWindowInsetsListener(view) { v, insets ->
            sendInsets(insets)
            ViewCompat.onApplyWindowInsets(v, insets)
        }

        root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        view.loadUrl(START_URL)
        view.requestFocus()
    }

    private fun sendInsets(insets: WindowInsetsCompat?) {
        val cut = insets?.getInsets(WindowInsetsCompat.Type.displayCutout()) ?: return
        if (!pageReady) return
        val d = resources.displayMetrics.density
        js("window.__bastionInsets&&window.__bastionInsets(${cut.left / d},${cut.top / d},${cut.right / d},${cut.bottom / d})")
    }

    private fun js(code: String, result: ((String?) -> Unit)? = null) {
        web?.evaluateJavascript(code) { result?.invoke(it) }
    }

    private fun forwardBack() {
        if (!pageReady) { finish(); return }
        js("!!(window.__bastionBack&&window.__bastionBack())") { handled -> if (handled != "true") finish() }
    }

    private fun hideSystemBars() {
        WindowCompat.getInsetsController(window, window.decorView).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            hideSystemBars()
            web?.requestFocus()
        }
    }

    /**
     * Real key events reach the WebView untouched. Fallback events are dropped: Android synthesises
     * them (BACK from a controller's B/Circle or a keyboard's Esc, D-pad arrows from a stick or hat)
     * when the first event went unhandled, and the game already reads the controller and keyboard
     * itself, so acting on both would count every press twice.
     */
    @SuppressLint("RestrictedApi") // lint mistakes this Activity override for androidx.core's internal one
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.flags and KeyEvent.FLAG_FALLBACK != 0) return true
        return super.dispatchKeyEvent(event)
    }

    override fun onPause() {
        js("window.__bastionLifecycle&&window.__bastionLifecycle('pause')")
        web?.apply { onPause(); pauseTimers() }
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        web?.apply { resumeTimers(); onResume(); requestFocus() }
        js("window.__bastionLifecycle&&window.__bastionLifecycle('resume')")
        hideSystemBars()
    }

    override fun onDestroy() {
        releaseWebView()
        super.onDestroy()
    }

    private fun releaseWebView() {
        web?.let {
            root.removeView(it)
            it.removeJavascriptInterface("AndroidHost")
            it.destroy()
        }
        web = null
    }

    fun setKeepScreenOn(on: Boolean) = runOnUiThread {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    /** Serves packaged assets only; every other request and navigation is refused. */
    private inner class GameClient : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
            val served = if (request.url.host == WebViewAssetLoader.DEFAULT_DOMAIN) assetLoader.shouldInterceptRequest(request.url) else null
            return served ?: WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

        override fun onPageFinished(view: WebView, url: String) {
            pageReady = true
            sendInsets(ViewCompat.getRootWindowInsets(view))
        }

        /** The system may kill the renderer under memory pressure; start a fresh page instead of crashing. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view === web) {
                releaseWebView()
                if (!isFinishing && !isDestroyed) attachWebView()
            }
            return true
        }
    }

    private companion object {
        const val START_URL = "https://appassets.androidplatform.net/assets/game/index.html"
        val BACKDROP = Color.rgb(0x0B, 0x11, 0x0F)
    }
}
