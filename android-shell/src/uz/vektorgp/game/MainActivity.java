package uz.vektorgp.game;

import android.app.Activity;
import android.content.Context;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Vektor GP — light Android shell: one full-screen WebView that serves the web build (assets/public) at
 * https://localhost/ (a secure origin: ES modules, WebGL 2, localStorage, WebSocket to a LAN server).
 * A small bridge (window.VGPNative) gives the game vibration, keep-screen-on and exit; the back button and
 * background / foreground are passed to the game (window.__vgpBack, window.__vgpActive).
 */
public class MainActivity extends Activity {
    private static final String HOST = "localhost";
    private WebView web;

    private static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put("html", "text/html"); MIME.put("js", "text/javascript"); MIME.put("mjs", "text/javascript");
        MIME.put("css", "text/css"); MIME.put("json", "application/json"); MIME.put("wasm", "application/wasm");
        MIME.put("png", "image/png"); MIME.put("jpg", "image/jpeg"); MIME.put("jpeg", "image/jpeg"); MIME.put("webp", "image/webp");
        MIME.put("svg", "image/svg+xml"); MIME.put("ico", "image/x-icon"); MIME.put("gif", "image/gif"); MIME.put("ktx2", "image/ktx2");
        MIME.put("glb", "model/gltf-binary"); MIME.put("gltf", "model/gltf+json"); MIME.put("bin", "application/octet-stream");
        MIME.put("mp3", "audio/mpeg"); MIME.put("ogg", "audio/ogg"); MIME.put("wav", "audio/wav"); MIME.put("m4a", "audio/mp4");
        MIME.put("woff", "font/woff"); MIME.put("woff2", "font/woff2"); MIME.put("ttf", "font/ttf"); MIME.put("txt", "text/plain");
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        w.getDecorView().setBackgroundColor(Color.rgb(11, 13, 18));

        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(11, 13, 18));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);   // ws:// to the teacher's LAN server
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setTextZoom(100);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setHapticFeedbackEnabled(false);
        web.setLongClickable(false);
        web.setOnLongClickListener(new View.OnLongClickListener() { public boolean onLongClick(View v) { return true; } });
        web.addJavascriptInterface(new Bridge(), "VGPNative");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new AssetClient(getAssets()));
        setContentView(web);
        immersive();
        // (v62: always a fresh start — a race left behind is not brought back)
        web.loadUrl("https://" + HOST + "/index.html");
    }

    /** Serves https://localhost/<path> from assets/public/<path>; everything else goes to the network. */
    private static final class AssetClient extends WebViewClient {
        private final AssetManager assets;
        AssetClient(AssetManager a) { assets = a; }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (!"https".equals(u.getScheme()) || !HOST.equals(u.getHost())) return null;
            String path = u.getPath();
            if (path == null || path.isEmpty() || path.equals("/")) path = "/index.html";
            String rel = "public" + Uri.decode(path);
            try {
                InputStream in = assets.open(rel, AssetManager.ACCESS_STREAMING);
                String ext = path.lastIndexOf('.') >= 0 ? path.substring(path.lastIndexOf('.') + 1).toLowerCase() : "";
                String mime = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
                String enc = mime.startsWith("text/") || mime.endsWith("json") || mime.endsWith("javascript") ? "utf-8" : null;
                WebResourceResponse r = new WebResourceResponse(mime, enc, in);
                Map<String, String> h = new HashMap<>();
                h.put("Access-Control-Allow-Origin", "*");
                h.put("Cache-Control", "no-cache");
                r.setResponseHeaders(h);
                return r;
            } catch (IOException e) {
                // unknown path inside the app: the single-page app's index
                if (path.lastIndexOf('.') < 0) {
                    try { return new WebResourceResponse("text/html", "utf-8", assets.open("public/index.html")); } catch (IOException ignored) { }
                }
                WebResourceResponse r = new WebResourceResponse("text/plain", "utf-8", null);
                r.setStatusCodeAndReasonPhrase(404, "Not Found");
                return r;
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (HOST.equals(u.getHost())) return false;
            // external links (credits, privacy): the phone's browser
            try { view.getContext().startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
            return true;
        }
    }

    /** window.VGPNative */
    private final class Bridge {
        @JavascriptInterface
        public void vibrate(final int ms) {
            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (v == null || !v.hasVibrator()) return;
            int d = Math.max(1, Math.min(500, ms));
            if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(d, VibrationEffect.DEFAULT_AMPLITUDE));
            else v.vibrate(d);
        }

        @JavascriptInterface
        public void keepAwake(final boolean on) {
            runOnUiThread(new Runnable() {
                public void run() {
                    if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        /**
         * v61 (test): a file from the game (the lap telemetry JSON) — saved to Downloads/VektorGP (MediaStore,
         * Android 10+; older: the app's own Downloads folder), then the share sheet opens with it.
         * Returns where it went ("" on failure).
         */
        @JavascriptInterface
        public String saveAndShare(final String name, final String text, final String mime) {
            try {
                byte[] data = text.getBytes("UTF-8");
                Uri uri;
                String where;
                if (Build.VERSION.SDK_INT >= 29) {
                    android.content.ContentValues v = new android.content.ContentValues();
                    v.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, name);
                    v.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime);
                    v.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, "Download/VektorGP");
                    uri = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    if (uri == null) return "";
                    java.io.OutputStream os = getContentResolver().openOutputStream(uri);
                    os.write(data); os.close();
                    where = "Download/VektorGP/" + name;
                } else {
                    java.io.File dir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
                    java.io.File f = new java.io.File(dir, name);
                    java.io.FileOutputStream os = new java.io.FileOutputStream(f);
                    os.write(data); os.close();
                    uri = null;
                    where = f.getAbsolutePath();
                }
                final Uri shareUri = uri;
                runOnUiThread(new Runnable() {
                    public void run() {
                        try {
                            android.content.Intent i = new android.content.Intent(android.content.Intent.ACTION_SEND);
                            i.setType(mime);
                            if (shareUri != null) { i.putExtra(android.content.Intent.EXTRA_STREAM, shareUri); i.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION); }
                            else i.putExtra(android.content.Intent.EXTRA_TEXT, text.length() > 400000 ? text.substring(0, 400000) : text);
                            i.putExtra(android.content.Intent.EXTRA_SUBJECT, name);
                            startActivity(android.content.Intent.createChooser(i, name));
                        } catch (Exception e) { /* no app to share with */ }
                    }
                });
                return where;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void exit() {
            runOnUiThread(new Runnable() { public void run() { finishAndRemoveTask(); } });
        }
    }

    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) immersive();
    }

    @Override
    public void onBackPressed() {
        // the game decides (close a panel, pause, ask before leaving)
        web.evaluateJavascript("window.__vgpBack ? (window.__vgpBack(), 1) : 0", null);
    }

    @Override
    protected void onPause() {
        if (web != null) { web.evaluateJavascript("window.__vgpActive && window.__vgpActive(false)", null); web.onPause(); web.pauseTimers(); }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) { web.onResume(); web.resumeTimers(); web.evaluateJavascript("window.__vgpActive && window.__vgpActive(true)", null); }
        immersive();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
    }

    @Override
    protected void onDestroy() {
        if (web != null) { web.stopLoading(); web.loadUrl("about:blank"); web.destroy(); web = null; }
        boolean leaving = isFinishing();
        super.onDestroy();
        // v62: leaving the game ends it — nothing kept in the background to come back to (sound, a race, memory)
        if (leaving) android.os.Process.killProcess(android.os.Process.myPid());
    }
}
