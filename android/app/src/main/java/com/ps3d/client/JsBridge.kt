package com.ps3d.client

import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlin.concurrent.thread

/**
 * Native helpers exposed to the page as `AndroidBridge`.
 *
 * httpPost exists so the login request (which may carry a password) is made
 * natively to play.pokemonshowdown.com only — no CORS issues, and the page
 * cannot use it to talk to any other host.
 */
class JsBridge(private val activity: MainActivity, private val web: WebView) {

    private val allowedHosts = setOf("play.pokemonshowdown.com")

    @JavascriptInterface
    fun httpPost(url: String, formJson: String, callbackId: String) {
        val u = URL(url)
        if (u.protocol != "https" || u.host !in allowedHosts) {
            reply(callbackId, ";;blocked host")
            return
        }
        thread(name = "ps-http") {
            val body = try {
                val form = JSONObject(formJson)
                val encoded = form.keys().asSequence().joinToString("&") { k ->
                    URLEncoder.encode(k, "UTF-8") + "=" + URLEncoder.encode(form.getString(k), "UTF-8")
                }
                (u.openConnection() as HttpURLConnection).run {
                    requestMethod = "POST"
                    doOutput = true
                    connectTimeout = 15000; readTimeout = 15000
                    setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                    outputStream.use { it.write(encoded.toByteArray()) }
                    (if (responseCode in 200..299) inputStream else errorStream).bufferedReader().use { it.readText() }
                }
            } catch (e: Exception) {
                ";;network error: ${e.message}"
            }
            reply(callbackId, body)
        }
    }

    /** GET for replay logs only (replay.pokemonshowdown.com). */
    @JavascriptInterface
    fun httpGet(url: String, callbackId: String) {
        val u = URL(url)
        if (u.protocol != "https" || u.host != "replay.pokemonshowdown.com") {
            reply(callbackId, ";;blocked host")
            return
        }
        thread(name = "ps-http-get") {
            val body = try {
                (u.openConnection() as HttpURLConnection).run {
                    connectTimeout = 15000; readTimeout = 20000
                    if (responseCode in 200..299) inputStream.bufferedReader().use { it.readText() } else ";;HTTP $responseCode"
                }
            } catch (e: Exception) {
                ";;network error: ${e.message}"
            }
            reply(callbackId, body)
        }
    }

    @JavascriptInterface
    fun assetPackStatus(): String = activity.packs.statusJson()

    /** Downloads the pack described by the index URL the user configured (Settings → Asset pack). */
    @JavascriptInterface
    fun startAssetDownload(indexUrl: String?) {
        activity.packs.download(indexUrl ?: activity.packs.configuredIndexUrl() ?: return)
    }

    @JavascriptInterface
    fun importAssetPackZip() {
        activity.runOnUiThread { activity.pickPackZip() }
    }

    @JavascriptInterface
    fun verifyAssetPack() {
        thread { activity.packs.verifyInstalled() }
    }

    private fun reply(id: String, body: String) {
        val js = "window.__ps3dHttpCallback(${JSONObject.quote(id)}, ${JSONObject.quote(body)})"
        web.post { web.evaluateJavascript(js, null) }
    }
}
