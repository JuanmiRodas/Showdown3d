package com.ps3d.client

import android.annotation.SuppressLint
import android.net.Uri
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebChromeClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import android.widget.FrameLayout
import androidx.webkit.WebViewAssetLoader
import java.io.File

/**
 * Hosts the web app (official Showdown battle engine + Three.js renderer) in a
 * hardware-accelerated WebView. Everything visual is served locally:
 *   https://appassets.androidplatform.net/app/        → APK assets/web/
 *   https://appassets.androidplatform.net/app/pack/   → filesDir/pack/ (downloaded or imported asset pack)
 * Only the Showdown websocket / login traffic goes to the network.
 */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    lateinit var packs: AssetPackManager
        private set

    private val importZip = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) packs.importZip(uri)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val packDir = File(filesDir, "pack").apply { mkdirs() }
        packs = AssetPackManager(this, packDir) { js -> runOnUiThread { web.evaluateJavascript(js, null) } }

        val loader = WebViewAssetLoader.Builder()
            // Order matters: the more specific /app/pack/ handler must be registered first.
            .addPathHandler("/app/pack/", WebViewAssetLoader.InternalStoragePathHandler(this, packDir))
            .addPathHandler("/app/", WebViewAssetLoader.AssetsPathHandler(this).let { assets ->
                WebViewAssetLoader.PathHandler { path -> assets.handle("web/$path") }
            })
            .build()

        web = WebView(this)
        // Android 15 draws apps edge-to-edge: pad the page so nothing sits under the
        // status bar, camera cutout, navigation bar or keyboard.
        val root = FrameLayout(this).apply { setBackgroundColor(0xFF0F1420.toInt()); addView(web) }
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            cacheMode = WebSettings.LOAD_NO_CACHE
        }
        web.addJavascriptInterface(JsBridge(this, web), "AndroidBridge")
        web.webChromeClient = WebChromeClient() // enables JS prompt/confirm dialogs (pack URL, confirmations)
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                request.url.host != WebViewAssetLoader.DEFAULT_DOMAIN // never navigate the app away
        }
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        web.loadUrl("https://${WebViewAssetLoader.DEFAULT_DOMAIN}/app/index.html")

        // Back = leave the battle / open the menu (handled by the page); otherwise close the app.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("(window.ps3dBack && window.ps3dBack()) ? 'yes' : 'no'") { result ->
                    if (result?.contains("yes") != true) {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        })
    }

    fun pickPackZip() = importZip.launch(arrayOf("application/zip"))

    override fun onPause() { super.onPause(); web.onPause() }   // stops the render loop → battery
    override fun onResume() { super.onResume(); web.onResume() }
    override fun onDestroy() { web.destroy(); super.onDestroy() }
}
