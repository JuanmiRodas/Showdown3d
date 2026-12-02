# Keep the JavaScript bridge methods callable from the WebView.
-keepclassmembers class com.ps3d.client.JsBridge {
    @android.webkit.JavascriptInterface <methods>;
}
