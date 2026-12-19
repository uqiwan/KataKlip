package com.manuskrip.affiliatescript;

import android.Manifest;
import android.app.Activity;
import android.app.Dialog;
import android.app.NotificationManager;
import android.content.ClipData;
import android.content.Context;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.media.MediaMuxer;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLExt;
import android.opengl.EGLSurface;
import android.opengl.GLES20;
import android.opengl.GLUtils;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.Surface;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

/**
 * MainActivity untuk KataKlip berbasis Capacitor.
 * Menyediakan antarmuka komunikasi (bridge) antara Web App dan layanan native Android
 * (FloatingPrompterService, Izin Overlay SYSTEM_ALERT_WINDOW, Izin Mikrofon & WebView Audio Capture,
 * Simpan Unduhan & Video Galeri, Papan Klip, Notifikasi).
 */
public class MainActivity extends BridgeActivity {
    private static final int OVERLAY_PERMISSION_REQUEST_CODE = 1234;
    private static final int NOTIFICATION_PERMISSION_REQUEST_CODE = 5678;
    private static final int MICROPHONE_PERMISSION_REQUEST_CODE = 9012;
    private static final int WEBVIEW_AUDIO_PERMISSION_REQUEST_CODE = 9013;
    private static final int CAMERA_PERMISSION_REQUEST_CODE = 9014;
    private static final int WEBVIEW_MEDIA_PERMISSION_REQUEST_CODE = 9015;
    private static final int FILE_CHOOSER_REQUEST_CODE = 9016;
    private static final int FOLDER_CHOOSER_REQUEST_CODE = 9017;

    private PermissionRequest pendingWebViewPermissionRequest = null;
    private ValueCallback<Uri[]> pendingFileChooserCallback = null;
    private volatile boolean pendingFileChooserIsFolder = false;
    private Dialog authPopupDialog = null;
    private final Map<String, PendingChunkedFile> pendingFileSaves = new ConcurrentHashMap<>();
    private final Map<String, RenderInputBuffer> pendingRenderInputs = new ConcurrentHashMap<>();
    private final Map<String, String> renderStatusJson = new ConcurrentHashMap<>();
    private final Map<String, String> renderedVideoFileCache = new ConcurrentHashMap<>();
    private final Map<String, String> downloadStatusJson = new ConcurrentHashMap<>();
    private final Map<String, PendingChunkedFile> pendingAnalysisFiles = new ConcurrentHashMap<>();
    private final Map<String, String> analysisStatusJson = new ConcurrentHashMap<>();
    private final ExecutorService videoRenderExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService downloadExecutor = Executors.newFixedThreadPool(2);
    private static java.lang.ref.WeakReference<MainActivity> activeInstanceRef = null;
    private volatile boolean focusDndActivatedByApp = false;
    private volatile int savedInterruptionFilter = -1;

    private static final class PendingChunkedFile {
        final File tempFile;
        final FileOutputStream out;
        final StringBuilder carry = new StringBuilder();
        boolean strippedHeader = false;

        PendingChunkedFile(File tempFile) throws Exception {
            this.tempFile = tempFile;
            this.out = new FileOutputStream(tempFile, false);
        }

        void closeQuietly() {
            try { out.flush(); } catch (Exception ignored) {}
            try { out.close(); } catch (Exception ignored) {}
        }

        void disposeQuietly() {
            closeQuietly();
            try {
                if (tempFile != null && tempFile.exists()) {
                    tempFile.delete();
                }
            } catch (Exception ignored) {}
        }
    }

    private static final class RenderInputBuffer {
        final StringBuilder imageBase64 = new StringBuilder();
        final StringBuilder audioBase64 = new StringBuilder();
    }

    private OnBackPressedCallback hardwareBackCallback;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstanceRef = new java.lang.ref.WeakReference<>(this);
        setupWebViewAudioPermissions();
        setupWebBridge();
        setupHardwareBackNavigation();
        checkAndRequestNotificationPermission();
        cleanupStaleRenderCacheFiles();
        handlePrompterIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handlePrompterIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        activeInstanceRef = new java.lang.ref.WeakReference<>(this);
        setupWebBridge();
        handlePrompterIntent(getIntent());
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                final WebView wv = this.bridge.getWebView();
                wv.post(() -> wv.evaluateJavascript(
                    "if (typeof window.__clipcutOnAndroidResume === 'function') { try { window.__clipcutOnAndroidResume(); } catch (e) {} }",
                    null
                ));
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        for (PendingChunkedFile pf : pendingFileSaves.values()) {
            pf.disposeQuietly();
        }
        pendingFileSaves.clear();
        for (PendingChunkedFile pf : pendingAnalysisFiles.values()) {
            pf.disposeQuietly();
        }
        pendingAnalysisFiles.clear();
        analysisStatusJson.clear();
        pendingRenderInputs.clear();
        renderStatusJson.clear();
        downloadStatusJson.clear();
        if (pendingFileChooserCallback != null) {
            try {
                pendingFileChooserCallback.onReceiveValue(null);
            } catch (Exception ignored) {}
            pendingFileChooserCallback = null;
        }
        dismissAuthPopupDialog();
        if (pendingWebViewPermissionRequest != null) {
            try {
                pendingWebViewPermissionRequest.deny();
            } catch (Exception ignored) {}
            pendingWebViewPermissionRequest = null;
        }
        try {
            videoRenderExecutor.shutdownNow();
        } catch (Exception ignored) {}
        try {
            downloadExecutor.shutdownNow();
        } catch (Exception ignored) {}
        restoreFocusDndIfNeeded();
        super.onDestroy();
    }

    public static void dispatchFocusActionToWeb(String action) {
        if (action == null || action.trim().isEmpty()) return;
        String safeAction = action.replaceAll("[^a-z_]", "");
        MainActivity inst = activeInstanceRef != null ? activeInstanceRef.get() : null;
        if (inst == null) return;
        inst.runOnUiThread(() -> {
            try {
                if (inst.bridge != null && inst.bridge.getWebView() != null) {
                    inst.bridge.getWebView().evaluateJavascript(
                        "if (typeof window.__focusflowOnNativeAction === 'function') { window.__focusflowOnNativeAction('" + safeAction + "'); }",
                        null
                    );
                }
            } catch (Exception ignored) {}
        });
    }

    private void restoreFocusDndIfNeeded() {
        if (!focusDndActivatedByApp) return;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && nm.isNotificationPolicyAccessGranted()) {
                int targetFilter = savedInterruptionFilter >= 0
                    ? savedInterruptionFilter
                    : NotificationManager.INTERRUPTION_FILTER_ALL;
                nm.setInterruptionFilter(targetFilter);
            }
        } catch (Exception ignored) {}
        focusDndActivatedByApp = false;
        savedInterruptionFilter = -1;
    }

    private void cleanupStaleRenderCacheFiles() {
        try {
            File cacheDir = getCacheDir();
            if (cacheDir == null || !cacheDir.exists()) return;
            File[] files = cacheDir.listFiles((dir, name) ->
                name != null && name.startsWith("vo_render_") && name.endsWith(".mp4")
            );
            if (files == null || files.length <= 5) return;
            Arrays.sort(files, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
            for (int i = 5; i < files.length; i++) {
                try {
                    files[i].delete();
                } catch (Exception ignored) {}
            }
        } catch (Exception ignored) {}
    }

    private void setupHardwareBackNavigation() {
        hardwareBackCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = (bridge != null) ? bridge.getWebView() : null;
                if (webView == null) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){ try { return typeof window.__handleAndroidBackPress === 'function' ? !!window.__handleAndroidBackPress() : false; } catch(e){ return false; } })()",
                    result -> {
                        boolean handledByWeb = "true".equalsIgnoreCase(result != null ? result.trim() : "");
                        if (handledByWeb) {
                            return;
                        }
                        if (webView.canGoBack()) {
                            webView.goBack();
                        } else {
                            setEnabled(false);
                            getOnBackPressedDispatcher().onBackPressed();
                            setEnabled(true);
                        }
                    }
                );
            }
        };
        getOnBackPressedDispatcher().addCallback(this, hardwareBackCallback);
    }

    private void markMicPermissionAsked() {
        try {
            getSharedPreferences("gagaswara_prompter_prefs", android.content.Context.MODE_PRIVATE)
                .edit()
                .putBoolean("mic_permission_asked", true)
                .apply();
        } catch (Exception ignored) {}
    }

    private String computeMicPermissionStatus() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            return "granted";
        }
        try {
            SharedPreferences prefs = getSharedPreferences("gagaswara_prompter_prefs", android.content.Context.MODE_PRIVATE);
            boolean askedBefore = prefs.getBoolean("mic_permission_asked", false);
            if (askedBefore && !ActivityCompat.shouldShowRequestPermissionRationale(this, Manifest.permission.RECORD_AUDIO)) {
                return "permanently_denied";
            }
            if (askedBefore) {
                return "denied";
            }
        } catch (Exception ignored) {}
        return "prompt";
    }

    private void openExternalHttpUrl(String url) {
        if (url == null) return;
        String trimmed = url.trim();
        if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(trimmed));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private boolean isInAppAuthUrl(String url) {
        if (url == null) return false;
        String lower = url.toLowerCase();
        return lower.contains("accounts.google.com")
            || lower.contains("apis.google.com")
            || lower.contains("googleusercontent.com")
            || lower.contains("/__/auth/")
            || lower.contains("firebaseapp.com");
    }

    private void dismissAuthPopupDialog() {
        try {
            if (authPopupDialog != null) {
                if (authPopupDialog.isShowing()) {
                    authPopupDialog.dismiss();
                }
                authPopupDialog = null;
            }
        } catch (Exception ignored) {
            authPopupDialog = null;
        }
    }

    private void setupWebViewAudioPermissions() {
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                WebView webView = this.bridge.getWebView();
                webView.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                    @Override
                    public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                        if (resultMsg == null) return false;
                        try {
                            WebView.HitTestResult hit = view.getHitTestResult();
                            if (hit != null && hit.getExtra() != null) {
                                String extra = hit.getExtra();
                                if ((extra.startsWith("https://") || extra.startsWith("http://")) && !isInAppAuthUrl(extra)) {
                                    openExternalHttpUrl(extra);
                                    return false;
                                }
                            }

                            dismissAuthPopupDialog();
                            final WebView popupWebView = new WebView(MainActivity.this);
                            WebSettings pSettings = popupWebView.getSettings();
                            pSettings.setJavaScriptEnabled(true);
                            pSettings.setDomStorageEnabled(true);
                            pSettings.setDatabaseEnabled(true);
                            pSettings.setSupportMultipleWindows(true);
                            pSettings.setJavaScriptCanOpenWindowsAutomatically(true);
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                                android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(popupWebView, true);
                            }

                            final Dialog dialog = new Dialog(MainActivity.this, android.R.style.Theme_DeviceDefault_Light_NoActionBar);
                            dialog.setContentView(
                                popupWebView,
                                new ViewGroup.LayoutParams(
                                    ViewGroup.LayoutParams.MATCH_PARENT,
                                    ViewGroup.LayoutParams.MATCH_PARENT
                                )
                            );
                            dialog.setOnDismissListener(d -> {
                                try {
                                    popupWebView.stopLoading();
                                    popupWebView.destroy();
                                } catch (Exception ignored) {}
                                if (authPopupDialog == dialog) {
                                    authPopupDialog = null;
                                }
                            });
                            authPopupDialog = dialog;

                            popupWebView.setWebChromeClient(new WebChromeClient() {
                                @Override
                                public void onCloseWindow(WebView window) {
                                    runOnUiThread(() -> dismissAuthPopupDialog());
                                }
                            });

                            popupWebView.setWebViewClient(new WebViewClient() {
                                @Override
                                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                                    if (req != null && req.getUrl() != null) {
                                        String target = req.getUrl().toString();
                                        if ((target.startsWith("http://") || target.startsWith("https://"))
                                            && !isInAppAuthUrl(target)
                                            && !target.contains("localhost")
                                            && !target.contains("127.0.0.1")) {
                                            openExternalHttpUrl(target);
                                            runOnUiThread(() -> dismissAuthPopupDialog());
                                            return true;
                                        }
                                    }
                                    return false;
                                }
                            });

                            dialog.show();
                            WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                            transport.setWebView(popupWebView);
                            resultMsg.sendToTarget();
                            return true;
                        } catch (Exception e) {
                            e.printStackTrace();
                            dismissAuthPopupDialog();
                            return false;
                        }
                    }

                    @Override
                    public void onCloseWindow(WebView window) {
                        runOnUiThread(() -> dismissAuthPopupDialog());
                    }

                    @Override
                    public boolean onShowFileChooser(
                        WebView webViewArg,
                        ValueCallback<Uri[]> filePathCallback,
                        FileChooserParams fileChooserParams
                    ) {
                        boolean isFolder = pendingFileChooserIsFolder;
                        pendingFileChooserIsFolder = false;
                        try {
                            if (pendingFileChooserCallback != null) {
                                try {
                                    pendingFileChooserCallback.onReceiveValue(null);
                                } catch (Exception ignored) {}
                            }
                            pendingFileChooserCallback = filePathCallback;

                            if (isFolder && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                                Intent treeIntent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                                treeIntent.addFlags(
                                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                                    | Intent.FLAG_GRANT_PREFIX_GRANT_URI_PERMISSION
                                );
                                Intent chooser = Intent.createChooser(treeIntent, "Pilih Folder Video");
                                startActivityForResult(chooser, FOLDER_CHOOSER_REQUEST_CODE);
                                return true;
                            }

                            Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                            intent.addCategory(Intent.CATEGORY_OPENABLE);
                            boolean allowMultiple = fileChooserParams != null
                                && fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                            if (allowMultiple) {
                                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                            }

                            String[] acceptTypes = fileChooserParams != null ? fileChooserParams.getAcceptTypes() : null;
                            List<String> validMimes = new ArrayList<>();
                            if (acceptTypes != null) {
                                for (String raw : acceptTypes) {
                                    if (raw == null) continue;
                                    for (String token : raw.split(",")) {
                                        String clean = token.trim().toLowerCase(Locale.ROOT);
                                        if (!clean.isEmpty() && clean.contains("/")) {
                                            validMimes.add(clean);
                                        }
                                    }
                                }
                            }
                            if (validMimes.size() == 1) {
                                intent.setType(validMimes.get(0));
                            } else if (!validMimes.isEmpty()) {
                                String baseType = null;
                                boolean allSameBase = true;
                                for (String m : validMimes) {
                                    int slash = m.indexOf('/');
                                    String prefix = slash > 0 ? m.substring(0, slash) : "";
                                    if (prefix.isEmpty() || "*".equals(prefix)) {
                                        allSameBase = false;
                                        break;
                                    }
                                    if (baseType == null) {
                                        baseType = prefix;
                                    } else if (!baseType.equals(prefix)) {
                                        allSameBase = false;
                                        break;
                                    }
                                }
                                intent.setType(allSameBase && baseType != null ? (baseType + "/*") : "*/*");
                                intent.putExtra(Intent.EXTRA_MIME_TYPES, validMimes.toArray(new String[0]));
                            } else {
                                intent.setType("*/*");
                            }

                            Intent chooser = Intent.createChooser(intent, "Pilih File Media");
                            startActivityForResult(chooser, FILE_CHOOSER_REQUEST_CODE);
                            return true;
                        } catch (Exception e) {
                            e.printStackTrace();
                            if (pendingFileChooserCallback != null) {
                                try {
                                    pendingFileChooserCallback.onReceiveValue(null);
                                } catch (Exception ignored) {}
                                pendingFileChooserCallback = null;
                            }
                            return super.onShowFileChooser(webViewArg, filePathCallback, fileChooserParams);
                        }
                    }

                    @Override
                    public void onPermissionRequest(final PermissionRequest request) {
                        if (request == null) return;
                        runOnUiThread(() -> {
                            try {
                                String[] resources = request.getResources();
                                List<String> resourceList = resources != null ? Arrays.asList(resources) : new ArrayList<>();
                                boolean wantsAudio = resourceList.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
                                boolean wantsVideo = resourceList.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
                                if (wantsAudio || wantsVideo) {
                                    List<String> needed = new ArrayList<>();
                                    if (wantsAudio && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                                        needed.add(Manifest.permission.RECORD_AUDIO);
                                    }
                                    if (wantsVideo && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                                        needed.add(Manifest.permission.CAMERA);
                                    }
                                    if (needed.isEmpty()) {
                                        request.grant(resources);
                                    } else {
                                        if (pendingWebViewPermissionRequest != null) {
                                            try {
                                                pendingWebViewPermissionRequest.deny();
                                            } catch (Exception ignored) {}
                                        }
                                        pendingWebViewPermissionRequest = request;
                                        ActivityCompat.requestPermissions(
                                            MainActivity.this,
                                            needed.toArray(new String[0]),
                                            WEBVIEW_MEDIA_PERMISSION_REQUEST_CODE
                                        );
                                    }
                                } else {
                                    super.onPermissionRequest(request);
                                }
                            } catch (Exception e) {
                                e.printStackTrace();
                                try {
                                    request.deny();
                                } catch (Exception ignored) {}
                            }
                        });
                    }
                });
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private void handlePrompterIntent(Intent intent) {
        if (intent == null) return;
        if (intent.getBooleanExtra("open_full_prompter", false)) {
            intent.removeExtra("open_full_prompter");
            try {
                if (this.bridge != null && this.bridge.getWebView() != null) {
                    this.bridge.getWebView().evaluateJavascript(
                        "if (window.__openFullPrompterFromNative) { window.__openFullPrompterFromNative(); }",
                        null
                    );
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }
        String focusAction = intent.getStringExtra("focus_action");
        if (focusAction != null && !focusAction.trim().isEmpty()) {
            intent.removeExtra("focus_action");
            dispatchFocusActionToWeb(focusAction);
        }
    }

    private void setupWebBridge() {
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                WebView webView = this.bridge.getWebView();
                android.webkit.WebSettings settings = webView.getSettings();
                settings.setDomStorageEnabled(true);
                settings.setDatabaseEnabled(true);
                settings.setJavaScriptEnabled(true);
                settings.setJavaScriptCanOpenWindowsAutomatically(true);
                settings.setSupportMultipleWindows(true);
                settings.setMediaPlaybackRequiresUserGesture(false);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    android.webkit.CookieManager cookieManager = android.webkit.CookieManager.getInstance();
                    cookieManager.setAcceptCookie(true);
                    cookieManager.setAcceptThirdPartyCookies(webView, true);
                }

                webView.addJavascriptInterface(new AndroidFloatingBridge(), "AndroidFloatingBridge");
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private void checkAndRequestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                    this,
                    new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    NOTIFICATION_PERMISSION_REQUEST_CODE
                );
            }
        }
    }

    public class AndroidFloatingBridge {
        @JavascriptInterface
        public void markNextFileChooserAsFolder(boolean isFolder) {
            pendingFileChooserIsFolder = isFolder;
        }

        @JavascriptInterface
        public boolean checkOverlayPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                return Settings.canDrawOverlays(MainActivity.this);
            }
            return true;
        }

        @JavascriptInterface
        public void requestOverlayPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                if (!Settings.canDrawOverlays(MainActivity.this)) {
                    Intent intent = new Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + getPackageName())
                    );
                    startActivityForResult(intent, OVERLAY_PERMISSION_REQUEST_CODE);
                } else {
                    Toast.makeText(MainActivity.this, "Izin Melayang sudah aktif!", Toast.LENGTH_SHORT).show();
                }
            }
        }

        @JavascriptInterface
        public boolean hasNotificationPermission() {
            if (Build.VERSION.SDK_INT >= 33) {
                return ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
            }
            return true;
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            if (Build.VERSION.SDK_INT >= 33) {
                runOnUiThread(() -> checkAndRequestNotificationPermission());
            }
        }

        @JavascriptInterface
        public boolean hasMicrophonePermission() {
            return ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public String getMicrophonePermissionStatus() {
            return computeMicPermissionStatus();
        }

        @JavascriptInterface
        public void requestMicrophonePermission() {
            runOnUiThread(() -> {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    notifyMicPermissionResult(true, "granted");
                    return;
                }
                ActivityCompat.requestPermissions(
                    MainActivity.this,
                    new String[]{Manifest.permission.RECORD_AUDIO},
                    MICROPHONE_PERMISSION_REQUEST_CODE
                );
            });
        }

        @JavascriptInterface
        public void openMicrophoneSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                    Toast.makeText(
                        MainActivity.this,
                        "Pilih menu Izin (Permissions) -> Mikrofon -> Izinkan saat aplikasi digunakan",
                        Toast.LENGTH_LONG
                    ).show();
                } catch (Exception e) {
                    e.printStackTrace();
                    try {
                        Intent fallbackIntent = new Intent(Settings.ACTION_MANAGE_APPLICATIONS_SETTINGS);
                        fallbackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(fallbackIntent);
                    } catch (Exception ignored) {}
                }
            });
        }

        @JavascriptInterface
        public boolean hasCameraPermission() {
            return ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void requestCameraPermission() {
            runOnUiThread(() -> {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    notifyCameraPermissionResult(true);
                    return;
                }
                ActivityCompat.requestPermissions(
                    MainActivity.this,
                    new String[]{Manifest.permission.CAMERA},
                    CAMERA_PERMISSION_REQUEST_CODE
                );
            });
        }

        private String normalizeMimeType(String mimeType, String safeName) {
            String clean = (mimeType != null) ? mimeType.trim() : "";
            int semiIdx = clean.indexOf(';');
            if (semiIdx > 0) {
                clean = clean.substring(0, semiIdx).trim();
            }
            String lowerName = safeName != null ? safeName.toLowerCase() : "";
            if (clean.isEmpty() || "application/octet-stream".equalsIgnoreCase(clean)) {
                if (lowerName.endsWith(".mp4")) return "video/mp4";
                if (lowerName.endsWith(".webm")) return "video/webm";
                if (lowerName.endsWith(".wav")) return "audio/wav";
                if (lowerName.endsWith(".mp3")) return "audio/mpeg";
                if (lowerName.endsWith(".txt")) return "text/plain";
                return "application/octet-stream";
            }
            return clean;
        }

        private String[] splitStemAndExt(String filename, String defaultExt) {
            int dotIdx = filename.lastIndexOf('.');
            if (dotIdx > 0 && dotIdx < filename.length() - 1) {
                return new String[]{ filename.substring(0, dotIdx), filename.substring(dotIdx) };
            }
            return new String[]{ filename, defaultExt };
        }

        private String buildIncrementedCandidate(String stem, String ext, int attemptOffset) {
            if (attemptOffset <= 0) return stem + ext;
            Matcher m = Pattern.compile("^(.*)\\s+\\((\\d+)\\)$").matcher(stem);
            String baseStem = stem;
            int startNum = 2;
            if (m.matches()) {
                baseStem = m.group(1);
                try {
                    startNum = Math.max(2, Integer.parseInt(m.group(2)) + 1);
                } catch (NumberFormatException ignored) {
                    startNum = 2;
                }
            }
            int suffixNum = startNum + (attemptOffset - 1);
            return baseStem + " (" + suffixNum + ")" + ext;
        }

        private boolean mediaStoreNameExists(
            ContentResolver resolver,
            Uri collection,
            String relativePathPrefix,
            String displayName
        ) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false;
            String[] projection = new String[]{ MediaStore.MediaColumns._ID };
            String selection = MediaStore.MediaColumns.DISPLAY_NAME + " = ? AND "
                + MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?";
            String[] selectionArgs = new String[]{ displayName, relativePathPrefix + "%" };
            try (Cursor cursor = resolver.query(collection, projection, selection, selectionArgs, null)) {
                return cursor != null && cursor.moveToFirst();
            } catch (Exception ignored) {
                return false;
            }
        }

        private String resolveUniqueMediaStoreFilename(
            ContentResolver resolver,
            Uri collection,
            String relativePathPrefix,
            String desiredName,
            String defaultExt
        ) {
            String[] parts = splitStemAndExt(desiredName, defaultExt);
            String stem = parts[0];
            String ext = parts[1];
            for (int attempt = 0; attempt < 500; attempt++) {
                String candidate = buildIncrementedCandidate(stem, ext, attempt);
                if (!mediaStoreNameExists(resolver, collection, relativePathPrefix, candidate)) {
                    return candidate;
                }
            }
            return stem + " (" + System.currentTimeMillis() + ")" + ext;
        }

        private File resolveUniqueLegacyFile(File baseDir, String desiredName, String defaultExt) {
            String[] parts = splitStemAndExt(desiredName, defaultExt);
            String stem = parts[0];
            String ext = parts[1];
            for (int attempt = 0; attempt < 500; attempt++) {
                String candidate = buildIncrementedCandidate(stem, ext, attempt);
                File f = new File(baseDir, candidate);
                if (!f.exists()) {
                    return f;
                }
            }
            return new File(baseDir, stem + " (" + System.currentTimeMillis() + ")" + ext);
        }

        private boolean saveBytesToMediaStore(byte[] bytes, String filename, String mimeType) {
            try {
                if (bytes == null || bytes.length == 0) return false;
                String safeName = (filename != null && !filename.trim().isEmpty())
                    ? filename.replaceAll("[\\\\/:*?\"<>|]+", " ").replaceAll("\\s+", " ").trim()
                    : "gagaswara-vo-" + System.currentTimeMillis() + ".mp4";
                String resolvedMime = normalizeMimeType(mimeType, safeName);
                boolean isVideo = resolvedMime.startsWith("video/")
                    || safeName.toLowerCase().endsWith(".mp4")
                    || safeName.toLowerCase().endsWith(".webm");
                String defaultExt = isVideo ? ".mp4" : ".wav";
                String finalSavedName = safeName;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContentResolver();
                    Uri uri = null;

                    if (isVideo) {
                        String relPath = Environment.DIRECTORY_MOVIES + "/KataKlip";
                        finalSavedName = resolveUniqueMediaStoreFilename(
                            resolver,
                            MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                            relPath,
                            safeName,
                            defaultExt
                        );
                        ContentValues videoValues = new ContentValues();
                        videoValues.put(MediaStore.Video.Media.DISPLAY_NAME, finalSavedName);
                        videoValues.put(MediaStore.Video.Media.MIME_TYPE, resolvedMime);
                        videoValues.put(MediaStore.Video.Media.RELATIVE_PATH, relPath);
                        videoValues.put(MediaStore.Video.Media.IS_PENDING, 1);
                        try {
                            uri = resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, videoValues);
                            if (uri != null) {
                                try (OutputStream os = resolver.openOutputStream(uri)) {
                                    if (os == null) throw new IllegalStateException("OutputStream null");
                                    os.write(bytes);
                                    os.flush();
                                }
                                ContentValues doneValues = new ContentValues();
                                doneValues.put(MediaStore.Video.Media.IS_PENDING, 0);
                                resolver.update(uri, doneValues, null, null);
                            }
                        } catch (Exception videoErr) {
                            videoErr.printStackTrace();
                            if (uri != null) {
                                try { resolver.delete(uri, null, null); } catch (Exception ignored) {}
                            }
                            uri = null;
                        }
                    }

                    if (uri == null) {
                        String dlRelPath = Environment.DIRECTORY_DOWNLOADS + "/KataKlip";
                        finalSavedName = resolveUniqueMediaStoreFilename(
                            resolver,
                            MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                            dlRelPath,
                            safeName,
                            defaultExt
                        );
                        ContentValues dlValues = new ContentValues();
                        dlValues.put(MediaStore.Downloads.DISPLAY_NAME, finalSavedName);
                        dlValues.put(MediaStore.Downloads.MIME_TYPE, resolvedMime);
                        dlValues.put(MediaStore.Downloads.RELATIVE_PATH, dlRelPath);
                        dlValues.put(MediaStore.Downloads.IS_PENDING, 1);
                        uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, dlValues);
                        if (uri == null) return false;
                        try (OutputStream os = resolver.openOutputStream(uri)) {
                            if (os == null) return false;
                            os.write(bytes);
                            os.flush();
                        }
                        ContentValues doneValues = new ContentValues();
                        doneValues.put(MediaStore.Downloads.IS_PENDING, 0);
                        resolver.update(uri, doneValues, null, null);
                    }
                } else {
                    File baseDir = isVideo
                        ? new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "KataKlip")
                        : new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "KataKlip");
                    if (!baseDir.exists() && !baseDir.mkdirs()) {
                        baseDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                        if (baseDir != null && !baseDir.exists()) {
                            baseDir.mkdirs();
                        }
                    }
                    File outFile = resolveUniqueLegacyFile(baseDir, safeName, defaultExt);
                    finalSavedName = outFile.getName();
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    MediaScannerConnection.scanFile(
                        MainActivity.this,
                        new String[]{ outFile.getAbsolutePath() },
                        new String[]{ resolvedMime },
                        null
                    );
                }

                final String toastMsg = isVideo
                    ? "Video tersimpan di Galeri (Movies/KataKlip): " + finalSavedName
                    : "Tersimpan di folder Download/KataKlip: " + finalSavedName;
                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, toastMsg, Toast.LENGTH_LONG).show()
                );
                return true;
            } catch (Exception e) {
                e.printStackTrace();
                return false;
            }
        }

        private void copyStream(InputStream is, OutputStream os) throws Exception {
            byte[] buf = new byte[65536];
            int read;
            while ((read = is.read(buf)) != -1) {
                os.write(buf, 0, read);
            }
            os.flush();
        }

        private String saveFileStreamToMediaStore(
            File sourceFile,
            String filename,
            String mimeType,
            long durationMs
        ) {
            try {
                if (sourceFile == null || !sourceFile.exists() || sourceFile.length() == 0) return null;
                String safeName = (filename != null && !filename.trim().isEmpty())
                    ? filename.replaceAll("[\\\\/:*?\"<>|]+", " ").replaceAll("\\s+", " ").trim()
                    : "gagaswara-vo-" + System.currentTimeMillis() + ".mp4";
                String resolvedMime = normalizeMimeType(mimeType, safeName);
                boolean isVideo = resolvedMime.startsWith("video/")
                    || safeName.toLowerCase().endsWith(".mp4")
                    || safeName.toLowerCase().endsWith(".webm");
                String defaultExt = isVideo ? ".mp4" : ".wav";
                String finalSavedName = safeName;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContentResolver();
                    Uri uri = null;

                    if (isVideo) {
                        String relPath = Environment.DIRECTORY_MOVIES + "/KataKlip";
                        finalSavedName = resolveUniqueMediaStoreFilename(
                            resolver,
                            MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                            relPath,
                            safeName,
                            defaultExt
                        );
                        ContentValues videoValues = new ContentValues();
                        videoValues.put(MediaStore.Video.Media.DISPLAY_NAME, finalSavedName);
                        videoValues.put(MediaStore.Video.Media.MIME_TYPE, resolvedMime);
                        videoValues.put(MediaStore.Video.Media.RELATIVE_PATH, relPath);
                        if (durationMs > 0) {
                            videoValues.put(MediaStore.Video.Media.DURATION, durationMs);
                        }
                        videoValues.put(MediaStore.Video.Media.IS_PENDING, 1);
                        try {
                            uri = resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, videoValues);
                            if (uri != null) {
                                try (InputStream is = new BufferedInputStream(new FileInputStream(sourceFile));
                                     OutputStream os = resolver.openOutputStream(uri)) {
                                    if (os == null) throw new IllegalStateException("OutputStream null");
                                    copyStream(is, os);
                                }
                                ContentValues doneValues = new ContentValues();
                                doneValues.put(MediaStore.Video.Media.IS_PENDING, 0);
                                if (durationMs > 0) {
                                    doneValues.put(MediaStore.Video.Media.DURATION, durationMs);
                                }
                                resolver.update(uri, doneValues, null, null);
                            }
                        } catch (Exception videoErr) {
                            videoErr.printStackTrace();
                            if (uri != null) {
                                try { resolver.delete(uri, null, null); } catch (Exception ignored) {}
                            }
                            uri = null;
                        }
                    }

                    if (uri == null) {
                        String dlRelPath = Environment.DIRECTORY_DOWNLOADS + "/KataKlip";
                        finalSavedName = resolveUniqueMediaStoreFilename(
                            resolver,
                            MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                            dlRelPath,
                            safeName,
                            defaultExt
                        );
                        ContentValues dlValues = new ContentValues();
                        dlValues.put(MediaStore.Downloads.DISPLAY_NAME, finalSavedName);
                        dlValues.put(MediaStore.Downloads.MIME_TYPE, resolvedMime);
                        dlValues.put(MediaStore.Downloads.RELATIVE_PATH, dlRelPath);
                        dlValues.put(MediaStore.Downloads.IS_PENDING, 1);
                        uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, dlValues);
                        if (uri == null) return null;
                        try (InputStream is = new BufferedInputStream(new FileInputStream(sourceFile));
                             OutputStream os = resolver.openOutputStream(uri)) {
                            if (os == null) return null;
                            copyStream(is, os);
                        }
                        ContentValues doneValues = new ContentValues();
                        doneValues.put(MediaStore.Downloads.IS_PENDING, 0);
                        resolver.update(uri, doneValues, null, null);
                    }
                } else {
                    File baseDir = isVideo
                        ? new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "KataKlip")
                        : new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "KataKlip");
                    if (!baseDir.exists() && !baseDir.mkdirs()) {
                        baseDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                        if (baseDir != null && !baseDir.exists()) {
                            baseDir.mkdirs();
                        }
                    }
                    File outFile = resolveUniqueLegacyFile(baseDir, safeName, defaultExt);
                    finalSavedName = outFile.getName();
                    try (InputStream is = new BufferedInputStream(new FileInputStream(sourceFile));
                         FileOutputStream fos = new FileOutputStream(outFile)) {
                        copyStream(is, fos);
                    }
                    MediaScannerConnection.scanFile(
                        MainActivity.this,
                        new String[]{ outFile.getAbsolutePath() },
                        new String[]{ resolvedMime },
                        null
                    );
                }

                final String toastMsg = isVideo
                    ? "Video tersimpan di Galeri (Movies/KataKlip): " + finalSavedName
                    : "Tersimpan di folder Download/KataKlip: " + finalSavedName;
                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, toastMsg, Toast.LENGTH_LONG).show()
                );
                return finalSavedName;
            } catch (Exception e) {
                e.printStackTrace();
                return null;
            }
        }

        @JavascriptInterface
        public void setKeepScreenOn(final boolean enabled) {
            runOnUiThread(() -> {
                try {
                    if (enabled) {
                        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    } else {
                        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public String beginFileSave() {
            try {
                String token = UUID.randomUUID().toString();
                File tempFile = File.createTempFile("gw_save_" + token.substring(0, 8) + "_", ".tmp", getCacheDir());
                pendingFileSaves.put(token, new PendingChunkedFile(tempFile));
                return token;
            } catch (Exception e) {
                e.printStackTrace();
                return "";
            }
        }

        @JavascriptInterface
        public boolean appendFileSaveChunk(String token, String base64Chunk) {
            if (token == null || base64Chunk == null) return false;
            PendingChunkedFile pf = pendingFileSaves.get(token);
            if (pf == null) return false;
            try {
                String clean = base64Chunk;
                if (!pf.strippedHeader) {
                    int commaIdx = clean.indexOf(",");
                    if (commaIdx >= 0) {
                        clean = clean.substring(commaIdx + 1);
                    }
                    pf.strippedHeader = true;
                }
                clean = clean.replaceAll("\\s+", "");
                if (clean.isEmpty()) return true;

                pf.carry.append(clean);
                int alignedLen = (pf.carry.length() / 4) * 4;
                if (alignedLen > 0) {
                    String block = pf.carry.substring(0, alignedLen);
                    pf.carry.delete(0, alignedLen);
                    byte[] decoded = Base64.decode(block, Base64.DEFAULT);
                    if (decoded.length > 0) {
                        pf.out.write(decoded);
                    }
                }
                return true;
            } catch (Throwable e) {
                e.printStackTrace();
                pendingFileSaves.remove(token);
                pf.disposeQuietly();
                return false;
            }
        }

        @JavascriptInterface
        public boolean finishFileSave(String token, String filename, String mimeType) {
            if (token == null) return false;
            PendingChunkedFile pf = pendingFileSaves.remove(token);
            if (pf == null) return false;
            try {
                if (pf.carry.length() > 0) {
                    byte[] tail = Base64.decode(pf.carry.toString(), Base64.DEFAULT);
                    if (tail.length > 0) {
                        pf.out.write(tail);
                    }
                    pf.carry.setLength(0);
                }
                pf.closeQuietly();
                String savedName = saveFileStreamToMediaStore(pf.tempFile, filename, mimeType, 0);
                return savedName != null;
            } catch (Throwable e) {
                e.printStackTrace();
                return false;
            } finally {
                pf.disposeQuietly();
            }
        }

        @JavascriptInterface
        public void cancelFileSave(String token) {
            if (token != null) {
                PendingChunkedFile pf = pendingFileSaves.remove(token);
                if (pf != null) {
                    pf.disposeQuietly();
                }
            }
        }

        @JavascriptInterface
        public boolean saveFileToDownloads(String base64Data, String filename, String mimeType) {
            try {
                if (base64Data == null || base64Data.isEmpty()) return false;
                String cleanBase64 = base64Data.contains(",") ? base64Data.substring(base64Data.indexOf(",") + 1) : base64Data;
                byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);
                return saveBytesToMediaStore(bytes, filename, mimeType);
            } catch (Throwable e) {
                e.printStackTrace();
                return false;
            }
        }

        @JavascriptInterface
        public boolean supportsNativeVideoRender() {
            return true;
        }

        @JavascriptInterface
        public String beginNativeVideoRender() {
            String token = UUID.randomUUID().toString();
            pendingRenderInputs.put(token, new RenderInputBuffer());
            return token;
        }

        @JavascriptInterface
        public boolean appendNativeVideoImageChunk(String token, String base64Chunk) {
            if (token == null || base64Chunk == null) return false;
            RenderInputBuffer buf = pendingRenderInputs.get(token);
            if (buf == null) return false;
            buf.imageBase64.append(base64Chunk);
            return true;
        }

        @JavascriptInterface
        public boolean appendNativeVideoAudioChunk(String token, String base64Chunk) {
            if (token == null || base64Chunk == null) return false;
            RenderInputBuffer buf = pendingRenderInputs.get(token);
            if (buf == null) return false;
            buf.audioBase64.append(base64Chunk);
            return true;
        }

        @JavascriptInterface
        public void cancelNativeVideoRender(String token) {
            if (token != null) {
                pendingRenderInputs.remove(token);
            }
        }

        @JavascriptInterface
        public boolean saveCachedNativeVideo(String cacheKey, String filename) {
            if (cacheKey == null || cacheKey.isEmpty()) return false;
            String cachedPath = renderedVideoFileCache.get(cacheKey);
            if (cachedPath == null) return false;
            File cachedFile = new File(cachedPath);
            if (!cachedFile.exists() || cachedFile.length() < 1000) {
                renderedVideoFileCache.remove(cacheKey);
                return false;
            }
            long durationMs = probeVideoFileDurationMs(cachedFile);
            return saveFileStreamToMediaStore(cachedFile, filename, "video/mp4", durationMs) != null;
        }

        @JavascriptInterface
        public String pollNativeVideoRenderStatus(String requestId) {
            if (requestId == null) return "";
            String status = renderStatusJson.get(requestId);
            return status != null ? status : "";
        }

        @JavascriptInterface
        public void finishNativeVideoRender(
            final String token,
            final String requestId,
            final String cacheKey,
            final String filename
        ) {
            final RenderInputBuffer input = token != null ? pendingRenderInputs.remove(token) : null;
            if (input == null || input.imageBase64.length() == 0 || input.audioBase64.length() == 0) {
                publishNativeVideoResult(requestId, false, 0L, false, null, "Data gambar atau audio video tidak lengkap.");
                return;
            }

            videoRenderExecutor.execute(() -> {
                File outFile = null;
                try {
                    String imgStr = input.imageBase64.toString();
                    input.imageBase64.setLength(0);
                    if (imgStr.contains(",")) {
                        imgStr = imgStr.substring(imgStr.indexOf(",") + 1);
                    }
                    String audStr = input.audioBase64.toString();
                    input.audioBase64.setLength(0);
                    if (audStr.contains(",")) {
                        audStr = audStr.substring(audStr.indexOf(",") + 1);
                    }

                    byte[] imageBytes = Base64.decode(imgStr, Base64.DEFAULT);
                    imgStr = null;
                    byte[] audioBytes = Base64.decode(audStr, Base64.DEFAULT);
                    audStr = null;

                    String safeCacheName = "vo_render_" + UUID.randomUUID().toString() + ".mp4";
                    outFile = new File(getCacheDir(), safeCacheName);

                    long durationMs = synthesizeExactMp4OnDevice(imageBytes, audioBytes, outFile);
                    if (!outFile.exists() || outFile.length() < 1000) {
                        throw new IllegalStateException("File MP4 hasil render kosong.");
                    }

                    if (cacheKey != null && !cacheKey.isEmpty()) {
                        String oldPath = renderedVideoFileCache.put(cacheKey, outFile.getAbsolutePath());
                        if (oldPath != null && !oldPath.equals(outFile.getAbsolutePath())) {
                            try { new File(oldPath).delete(); } catch (Exception ignored) {}
                        }
                    }
                    cleanupStaleRenderCacheFiles();
                    if (renderStatusJson.size() > 16) {
                        renderStatusJson.clear();
                    }

                    String savedFilename = saveFileStreamToMediaStore(outFile, filename, "video/mp4", durationMs);
                    boolean saved = savedFilename != null;
                    publishNativeVideoResult(
                        requestId,
                        saved,
                        durationMs,
                        saved,
                        savedFilename,
                        saved ? "" : "Gagal menyimpan video MP4 ke Galeri / Movies/KataKlip."
                    );
                } catch (Throwable e) {
                    e.printStackTrace();
                    if (outFile != null && outFile.exists()) {
                        try { outFile.delete(); } catch (Exception ignored) {}
                    }
                    String errMsg = e.getMessage() != null ? e.getMessage() : "Gagal merender video di perangkat.";
                    publishNativeVideoResult(requestId, false, 0L, false, null, errMsg);
                }
            });
        }

        @JavascriptInterface
        public String getClipboardText() {
            try {
                android.content.ClipboardManager clipboard = (android.content.ClipboardManager) getSystemService(android.content.Context.CLIPBOARD_SERVICE);
                if (clipboard != null && clipboard.hasPrimaryClip()) {
                    android.content.ClipData clip = clipboard.getPrimaryClip();
                    if (clip != null && clip.getItemCount() > 0) {
                        CharSequence text = clip.getItemAt(0).coerceToText(MainActivity.this);
                        if (text != null) {
                            return text.toString().trim();
                        }
                    }
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
            return "";
        }

        @JavascriptInterface
        public boolean copyToClipboard(String text, String toastMessage) {
            if (text == null || text.trim().isEmpty()) return false;
            try {
                android.content.ClipboardManager clipboard = (android.content.ClipboardManager) getSystemService(android.content.Context.CLIPBOARD_SERVICE);
                if (clipboard != null) {
                    android.content.ClipData clip = android.content.ClipData.newPlainText("Manuskrip Teleprompter", text.trim());
                    clipboard.setPrimaryClip(clip);
                    if (toastMessage != null && !toastMessage.trim().isEmpty()) {
                        final String notice = toastMessage.trim();
                        runOnUiThread(() -> Toast.makeText(MainActivity.this, notice, Toast.LENGTH_SHORT).show());
                    }
                    return true;
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
            return false;
        }

        @JavascriptInterface
        public void copyToClipboard(String text) {
            copyToClipboard(text, "Teks berhasil disalin ke papan klip!");
        }

        private String normalizeThemeId(String themeId) {
            return "light_clean".equals(themeId) ? "light_clean" : "dark_pro";
        }

        private String normalizePresetId(String presetId) {
            if ("neon_pop".equals(presetId)) {
                return "focus_line";
            }
            if ("editorial_serif".equals(presetId)) {
                return "classic_clean";
            }
            if ("classic_clean".equals(presetId)
                || "studio_bold".equals(presetId)
                || "focus_line".equals(presetId)
                || "card_highlight".equals(presetId)) {
                return presetId;
            }
            return "classic_clean";
        }

        private String normalizeTextFormat(String textFormat) {
            if ("original".equals(textFormat)) return "original";
            if ("keywords".equals(textFormat)) return "keywords";
            return "intonation";
        }

        private String normalizeReadingWidth(String readingWidth) {
            if ("narrow".equals(readingWidth)) return "narrow";
            if ("wide".equals(readingWidth)) return "wide";
            return "medium";
        }

        private double normalizeSpeed(double value) {
            if (Double.isNaN(value) || Double.isInfinite(value)) return 3.0;
            double clamped = Math.min(10.0, Math.max(1.0, value));
            return Math.round(clamped * 2.0) / 2.0;
        }

        private double normalizeLineHeight(double value) {
            if (Double.isNaN(value) || Double.isInfinite(value) || value <= 0.0) {
                return 1.55;
            }
            double clamped = Math.min(2.50, Math.max(0.90, value));
            return Math.round(clamped * 100.0) / 100.0;
        }

        private String writeFloatingPayloadCacheFile(String scriptText, String conceptsJson) {
            try {
                org.json.JSONObject payloadObj = new org.json.JSONObject();
                payloadObj.put("scriptText", scriptText != null ? scriptText : "");
                payloadObj.put("conceptsJson", conceptsJson != null ? conceptsJson : "");
                File cacheFile = new File(getCacheDir(), "floating_prompter_payload.json");
                byte[] bytes = payloadObj.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
                try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
                    fos.write(bytes);
                    fos.flush();
                }
                return cacheFile.getAbsolutePath();
            } catch (Exception e) {
                e.printStackTrace();
                return null;
            }
        }

        private void attachScriptPayloadToIntent(Intent intent, String scriptText, String conceptsJson) {
            String safeScript = scriptText != null ? scriptText : "";
            String safeConcepts = conceptsJson != null ? conceptsJson : "";
            int totalChars = safeScript.length() + safeConcepts.length();
            if (totalChars > 36000) {
                String cachePath = writeFloatingPayloadCacheFile(safeScript, safeConcepts);
                if (cachePath != null && !cachePath.isEmpty()) {
                    intent.putExtra("payloadFilePath", cachePath);
                    intent.putExtra("scriptText", "");
                    intent.putExtra("conceptsJson", "");
                    return;
                }
            }
            intent.putExtra("scriptText", safeScript);
            intent.putExtra("conceptsJson", safeConcepts);
        }

        @JavascriptInterface
        public void startFloatingService(String scriptText, int speed, int fontSize) {
            startFloatingServiceDetailed(scriptText, speed, fontSize, 85, "#FFFFFF", false, true, 12, 3, 660, 740);
        }

        @JavascriptInterface
        public void startFloatingServiceDetailed(
            String scriptText,
            int speed,
            int fontSize,
            int opacity,
            String textColorHex,
            boolean isMirrored,
            boolean showFocusGuide,
            int focusGuidePercent,
            int countdownSec,
            int windowWidth,
            int windowHeight
        ) {
            startFloatingServiceFull(
                scriptText,
                speed,
                fontSize,
                opacity,
                textColorHex,
                "classic_clean",
                0,
                isMirrored,
                showFocusGuide,
                focusGuidePercent,
                countdownSec,
                windowWidth,
                windowHeight
            );
        }

        @JavascriptInterface
        public void startFloatingServiceFull(
            String scriptText,
            String conceptsJson,
            int speed,
            int fontSize,
            int opacity,
            String textColorHex,
            String presetId,
            int rotation,
            boolean isMirrored,
            boolean showFocusGuide,
            int focusGuidePercent,
            int countdownSec,
            int windowWidth,
            int windowHeight
        ) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(MainActivity.this)) {
                requestOverlayPermission();
                return;
            }

            android.content.SharedPreferences prefs = getSharedPreferences("gagaswara_prompter_prefs", android.content.Context.MODE_PRIVATE);
            String savedThemeId = normalizeThemeId(prefs.getString("theme_id", "dark_pro"));
            String savedTextFormat = normalizeTextFormat(prefs.getString("text_format", "intonation"));
            double savedLineHeight = normalizeLineHeight(prefs.getFloat("line_height", 1.55f));
            boolean savedShowVisualCues = prefs.getBoolean("show_visual_cues", true);
            String savedReadingWidth = normalizeReadingWidth(prefs.getString("reading_width", "medium"));
            boolean savedTextGlowEnabled = prefs.getBoolean("text_glow_enabled", false);
            boolean savedOledBlack = prefs.getBoolean("oled_black", false);
            boolean savedZenAutoHide = prefs.getBoolean("zen_auto_hide", true);
            boolean savedCompactHeader = prefs.getBoolean("compact_header", true);
            boolean savedWpmCalibrated = prefs.getBoolean("wpm_calibrated", true);
            double resolvedSpeed = prefs.contains("speed_f")
                ? normalizeSpeed(prefs.getFloat("speed_f", (float) speed))
                : normalizeSpeed(speed);

            Intent intent = new Intent(MainActivity.this, FloatingPrompterService.class);
            attachScriptPayloadToIntent(intent, scriptText, conceptsJson);
            intent.putExtra("speed", (int) Math.round(resolvedSpeed));
            intent.putExtra("speedFloat", (float) resolvedSpeed);
            intent.putExtra("fontSize", fontSize);
            intent.putExtra("lineHeight", (float) savedLineHeight);
            intent.putExtra("opacity", opacity);
            intent.putExtra("textColorHex", textColorHex);
            intent.putExtra("presetId", normalizePresetId(presetId));
            intent.putExtra("textFormat", savedTextFormat);
            intent.putExtra("showVisualCues", savedShowVisualCues);
            intent.putExtra("themeId", savedThemeId);
            intent.putExtra("rotation", rotation);
            intent.putExtra("isMirrored", isMirrored);
            intent.putExtra("showFocusGuide", showFocusGuide);
            intent.putExtra("focusGuidePercent", focusGuidePercent);
            intent.putExtra("countdownSec", countdownSec);
            intent.putExtra("windowWidth", windowWidth);
            intent.putExtra("windowHeight", windowHeight);
            intent.putExtra("readingWidth", savedReadingWidth);
            intent.putExtra("textGlowEnabled", savedTextGlowEnabled);
            intent.putExtra("oledBlack", savedOledBlack);
            intent.putExtra("zenAutoHide", savedZenAutoHide);
            intent.putExtra("compactHeader", savedCompactHeader);
            intent.putExtra("wpmCalibrated", savedWpmCalibrated);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent);
            } else {
                startService(intent);
            }

            try {
                runOnUiThread(() -> moveTaskToBack(true));
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void startFloatingServiceFull(
            String scriptText,
            int speed,
            int fontSize,
            int opacity,
            String textColorHex,
            String presetId,
            int rotation,
            boolean isMirrored,
            boolean showFocusGuide,
            int focusGuidePercent,
            int countdownSec,
            int windowWidth,
            int windowHeight
        ) {
            startFloatingServiceFull(
                scriptText,
                "",
                speed,
                fontSize,
                opacity,
                textColorHex,
                presetId,
                rotation,
                isMirrored,
                showFocusGuide,
                focusGuidePercent,
                countdownSec,
                windowWidth,
                windowHeight
            );
        }

        @JavascriptInterface
        public void startFloatingServiceWithJson(String configJson) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(MainActivity.this)) {
                requestOverlayPermission();
                return;
            }
            try {
                org.json.JSONObject obj = new org.json.JSONObject(configJson);
                String scriptText = obj.optString("scriptText", "Skrip Teleprompter");
                String conceptsJson = obj.optString("conceptsJson", "");
                double speed = normalizeSpeed(obj.optDouble("speed", 3.0));
                int fontSize = obj.optInt("fontSize", 18);
                double lineHeight = normalizeLineHeight(obj.optDouble("lineHeight", 1.55));
                int opacity = obj.optInt("opacity", 85);
                String textColorHex = obj.optString("textColorHex", "#FFFFFF");
                String presetId = normalizePresetId(obj.optString("presetId", "classic_clean"));
                String textFormat = normalizeTextFormat(obj.optString("textFormat", "intonation"));
                boolean showVisualCues = obj.optBoolean("showVisualCues", true);
                String themeId = normalizeThemeId(obj.optString("themeId", "dark_pro"));
                String backgroundColorHex = obj.optString("backgroundColorHex", "");
                String highlightColorHex = obj.optString("highlightColorHex", "");
                int rotation = obj.optInt("rotation", 0);
                boolean isMirrored = obj.optBoolean("isMirrored", false);
                boolean showFocusGuide = obj.optBoolean("showFocusGuide", true);
                int focusGuidePercent = obj.optInt("focusGuidePercent", 12);
                int countdownSec = obj.optInt("countdownSec", 3);
                int windowWidth = obj.optInt("windowWidth", 660);
                int windowHeight = obj.optInt("windowHeight", 740);
                String readingWidth = normalizeReadingWidth(obj.optString("readingWidth", "medium"));
                boolean textGlowEnabled = obj.optBoolean("textGlowEnabled", false);
                boolean oledBlack = obj.optBoolean("oledBlack", false);
                boolean zenAutoHide = obj.optBoolean("zenAutoHide", true);
                boolean compactHeader = obj.optBoolean("compactHeader", true);
                boolean wpmCalibrated = obj.optBoolean("wpmCalibrated", true);

                Intent intent = new Intent(MainActivity.this, FloatingPrompterService.class);
                attachScriptPayloadToIntent(intent, scriptText, conceptsJson);
                intent.putExtra("speed", (int) Math.round(speed));
                intent.putExtra("speedFloat", (float) speed);
                intent.putExtra("fontSize", fontSize);
                intent.putExtra("lineHeight", (float) lineHeight);
                intent.putExtra("opacity", opacity);
                intent.putExtra("textColorHex", textColorHex);
                intent.putExtra("presetId", presetId);
                intent.putExtra("textFormat", textFormat);
                intent.putExtra("showVisualCues", showVisualCues);
                intent.putExtra("themeId", themeId);
                intent.putExtra("backgroundColorHex", backgroundColorHex);
                intent.putExtra("highlightColorHex", highlightColorHex);
                intent.putExtra("rotation", rotation);
                intent.putExtra("isMirrored", isMirrored);
                intent.putExtra("showFocusGuide", showFocusGuide);
                intent.putExtra("focusGuidePercent", focusGuidePercent);
                intent.putExtra("countdownSec", countdownSec);
                intent.putExtra("windowWidth", windowWidth);
                intent.putExtra("windowHeight", windowHeight);
                intent.putExtra("readingWidth", readingWidth);
                intent.putExtra("textGlowEnabled", textGlowEnabled);
                intent.putExtra("oledBlack", oledBlack);
                intent.putExtra("zenAutoHide", zenAutoHide);
                intent.putExtra("compactHeader", compactHeader);
                intent.putExtra("wpmCalibrated", wpmCalibrated);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(intent);
                } else {
                    startService(intent);
                }

                try {
                    runOnUiThread(() -> moveTaskToBack(true));
                } catch (Exception ignored) {}
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void stopFloatingService() {
            Intent intent = new Intent(MainActivity.this, FloatingPrompterService.class);
            stopService(intent);
        }

        @JavascriptInterface
        public boolean isDndPermissionGranted() {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    return nm != null && nm.isNotificationPolicyAccessGranted();
                }
                return false;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean isFocusDndActive() {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm == null) return false;
                    int filter = nm.getCurrentInterruptionFilter();
                    return filter != NotificationManager.INTERRUPTION_FILTER_ALL;
                }
                return false;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void openDndPermissionSettings() {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    Intent intent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public boolean setFocusDndActive(boolean active) {
            try {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false;
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm == null || !nm.isNotificationPolicyAccessGranted()) return false;

                if (active) {
                    if (!focusDndActivatedByApp) {
                        savedInterruptionFilter = nm.getCurrentInterruptionFilter();
                    }
                    // Priority only keeps alarms & priority calls safe while muting social media notifications
                    nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY);
                    focusDndActivatedByApp = true;
                    return true;
                } else {
                    restoreFocusDndIfNeeded();
                    return true;
                }
            } catch (Exception e) {
                e.printStackTrace();
                return false;
            }
        }

        @JavascriptInterface
        public void startFloatingFocusService(String payloadJson) {
            try {
                Intent intent = new Intent(MainActivity.this, FloatingFocusService.class);
                intent.setAction(FloatingFocusService.ACTION_UPDATE);
                intent.putExtra(FloatingFocusService.EXTRA_PAYLOAD, payloadJson);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(intent);
                } else {
                    startService(intent);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void stopFloatingFocusService() {
            try {
                Intent intent = new Intent(MainActivity.this, FloatingFocusService.class);
                stopService(intent);
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void minimizeApp() {
            try {
                runOnUiThread(() -> moveTaskToBack(true));
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public String getSavedFloatingPrompterSettings() {
            try {
                android.content.SharedPreferences prefs = getSharedPreferences("gagaswara_prompter_prefs", android.content.Context.MODE_PRIVATE);
                org.json.JSONObject obj = new org.json.JSONObject();
                if (prefs.contains("speed_f")) {
                    obj.put("speed", normalizeSpeed(prefs.getFloat("speed_f", 3.0f)));
                } else if (prefs.contains("speed")) {
                    obj.put("speed", normalizeSpeed(prefs.getInt("speed", 3)));
                }
                if (prefs.contains("font_size")) obj.put("fontSize", prefs.getInt("font_size", 18));
                if (prefs.contains("line_height")) obj.put("lineHeight", normalizeLineHeight(prefs.getFloat("line_height", 1.55f)));
                if (prefs.contains("opacity")) obj.put("opacity", prefs.getInt("opacity", 85));
                if (prefs.contains("theme_id")) obj.put("themeId", normalizeThemeId(prefs.getString("theme_id", "dark_pro")));
                if (prefs.contains("preset_id")) obj.put("presetId", normalizePresetId(prefs.getString("preset_id", "classic_clean")));
                if (prefs.contains("text_format")) obj.put("textFormat", normalizeTextFormat(prefs.getString("text_format", "intonation")));
                if (prefs.contains("show_visual_cues")) obj.put("showVisualCues", prefs.getBoolean("show_visual_cues", true));
                if (prefs.contains("rotation")) obj.put("rotation", prefs.getInt("rotation", 0));
                if (prefs.contains("is_mirrored")) obj.put("isMirrored", prefs.getBoolean("is_mirrored", false));
                if (prefs.contains("show_focus_guide")) obj.put("showFocusGuide", prefs.getBoolean("show_focus_guide", true));
                if (prefs.contains("focus_percent")) obj.put("focusGuidePercent", prefs.getInt("focus_percent", 12));
                if (prefs.contains("countdown_sec")) obj.put("countdownSec", prefs.getInt("countdown_sec", 3));
                if (prefs.contains("window_width")) obj.put("windowWidth", prefs.getInt("window_width", 660));
                if (prefs.contains("window_height")) obj.put("windowHeight", prefs.getInt("window_height", 740));
                if (prefs.contains("reading_width")) obj.put("readingWidth", normalizeReadingWidth(prefs.getString("reading_width", "medium")));
                if (prefs.contains("text_glow_enabled")) obj.put("textGlowEnabled", prefs.getBoolean("text_glow_enabled", false));
                if (prefs.contains("oled_black")) obj.put("oledBlack", prefs.getBoolean("oled_black", false));
                if (prefs.contains("zen_auto_hide")) obj.put("zenAutoHide", prefs.getBoolean("zen_auto_hide", true));
                if (prefs.contains("compact_header")) obj.put("compactHeader", prefs.getBoolean("compact_header", true));
                if (prefs.contains("wpm_calibrated")) obj.put("wpmCalibrated", prefs.getBoolean("wpm_calibrated", true));
                return obj.toString();
            } catch (Exception e) {
                e.printStackTrace();
                return "";
            }
        }

        @JavascriptInterface
        public void saveFloatingPrompterSettings(String configJson) {
            try {
                org.json.JSONObject obj = new org.json.JSONObject(configJson);
                android.content.SharedPreferences.Editor editor = getSharedPreferences("gagaswara_prompter_prefs", android.content.Context.MODE_PRIVATE).edit();
                if (obj.has("speed")) {
                    double s = normalizeSpeed(obj.optDouble("speed", 3.0));
                    editor.putFloat("speed_f", (float) s);
                    editor.putInt("speed", (int) Math.round(s));
                }
                if (obj.has("fontSize")) editor.putInt("font_size", obj.getInt("fontSize"));
                if (obj.has("lineHeight")) editor.putFloat("line_height", (float) normalizeLineHeight(obj.optDouble("lineHeight", 1.55)));
                if (obj.has("opacity")) editor.putInt("opacity", obj.getInt("opacity"));
                if (obj.has("themeId")) editor.putString("theme_id", normalizeThemeId(obj.getString("themeId")));
                if (obj.has("presetId")) editor.putString("preset_id", normalizePresetId(obj.getString("presetId")));
                if (obj.has("textFormat")) editor.putString("text_format", normalizeTextFormat(obj.getString("textFormat")));
                if (obj.has("showVisualCues")) editor.putBoolean("show_visual_cues", obj.optBoolean("showVisualCues", true));
                if (obj.has("rotation")) editor.putInt("rotation", obj.getInt("rotation"));
                if (obj.has("isMirrored")) editor.putBoolean("is_mirrored", obj.getBoolean("isMirrored"));
                if (obj.has("showFocusGuide")) editor.putBoolean("show_focus_guide", obj.getBoolean("showFocusGuide"));
                if (obj.has("focusGuidePercent")) editor.putInt("focus_percent", obj.getInt("focusGuidePercent"));
                if (obj.has("countdownSec")) editor.putInt("countdown_sec", obj.getInt("countdownSec"));
                if (obj.has("windowWidth")) editor.putInt("window_width", obj.getInt("windowWidth"));
                if (obj.has("windowHeight")) editor.putInt("window_height", obj.getInt("windowHeight"));
                if (obj.has("readingWidth")) editor.putString("reading_width", normalizeReadingWidth(obj.optString("readingWidth", "medium")));
                if (obj.has("textGlowEnabled")) editor.putBoolean("text_glow_enabled", obj.optBoolean("textGlowEnabled", false));
                if (obj.has("oledBlack")) editor.putBoolean("oled_black", obj.optBoolean("oledBlack", false));
                if (obj.has("zenAutoHide")) editor.putBoolean("zen_auto_hide", obj.optBoolean("zenAutoHide", true));
                if (obj.has("compactHeader")) editor.putBoolean("compact_header", obj.optBoolean("compactHeader", true));
                if (obj.has("wpmCalibrated")) editor.putBoolean("wpm_calibrated", obj.optBoolean("wpmCalibrated", true));
                editor.apply();
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void openAppDetailsSettings() {
            openMicrophoneSettings();
        }

        private void writeDownloadStatus(
            String jobId,
            String status,
            int progress,
            long bytes,
            String filename,
            String error
        ) {
            try {
                org.json.JSONObject json = new org.json.JSONObject();
                json.put("status", status);
                json.put("progress", progress);
                json.put("bytes", bytes);
                json.put("filename", filename != null ? filename : "");
                json.put("error", error != null ? error : "");
                downloadStatusJson.put(jobId, json.toString());
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String startNativeMediaDownload(
            final String urlStr,
            final String filename,
            final String mimeType,
            final String extraHeadersJson
        ) {
            if (urlStr == null || (!urlStr.startsWith("http://") && !urlStr.startsWith("https://"))) {
                return "";
            }
            final String jobId = UUID.randomUUID().toString();
            final String safeFilename = (filename != null && !filename.trim().isEmpty())
                ? filename.trim()
                : "gagaswara_media_" + System.currentTimeMillis() + ".mp4";
            writeDownloadStatus(jobId, "running", 0, 0L, safeFilename, "");

            downloadExecutor.submit(() -> {
                HttpURLConnection conn = null;
                File tmpFile = null;
                try {
                    URL url = new URL(urlStr);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(true);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(60000);
                    conn.setRequestMethod("GET");

                    if (extraHeadersJson != null && extraHeadersJson.trim().startsWith("{")) {
                        try {
                            org.json.JSONObject hdrObj = new org.json.JSONObject(extraHeadersJson);
                            Iterator<String> keys = hdrObj.keys();
                            while (keys.hasNext()) {
                                String k = keys.next();
                                String v = hdrObj.optString(k, "");
                                if (k != null && !k.isEmpty() && v != null && !v.isEmpty()) {
                                    conn.setRequestProperty(k, v);
                                }
                            }
                        } catch (Exception ignored) {}
                    }

                    int code = conn.getResponseCode();
                    if (code < 200 || code >= 300) {
                        writeDownloadStatus(
                            jobId,
                            "failed",
                            0,
                            0L,
                            safeFilename,
                            "Server mengembalikan status HTTP " + code
                        );
                        return;
                    }

                    String respCt = conn.getContentType();
                    String ctLower = respCt != null ? respCt.toLowerCase() : "";
                    if (ctLower.contains("text/html") || ctLower.contains("application/json")) {
                        ByteArrayOutputStream errBuf = new ByteArrayOutputStream();
                        InputStream errIn = conn.getInputStream();
                        byte[] eb = new byte[4096];
                        int er = errIn.read(eb);
                        if (er > 0) errBuf.write(eb, 0, er);
                        String snippet = errBuf.toString("UTF-8");
                        String msg = ctLower.contains("text/html")
                            ? "Unduhan dicegat halaman HTML (sesi/proxy)."
                            : "Server mengembalikan JSON alih-alih file media.";
                        if (ctLower.contains("application/json") && snippet.contains("error")) {
                            try {
                                org.json.JSONObject errJson = new org.json.JSONObject(snippet);
                                if (errJson.has("error")) msg = errJson.getString("error");
                            } catch (Exception ignored) {}
                        }
                        writeDownloadStatus(jobId, "failed", 0, 0L, safeFilename, msg);
                        return;
                    }

                    long totalLen = conn.getContentLengthLong();
                    tmpFile = File.createTempFile("dl_media_", ".tmp", getCacheDir());
                    long totalRead = 0L;
                    int lastPct = 0;

                    try (InputStream is = new BufferedInputStream(conn.getInputStream(), 65536);
                         FileOutputStream fos = new FileOutputStream(tmpFile)) {
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = is.read(buf)) != -1) {
                            fos.write(buf, 0, n);
                            totalRead += n;
                            if (totalLen > 0) {
                                int pct = (int) Math.min(96L, (totalRead * 96L) / totalLen);
                                if (pct > lastPct) {
                                    lastPct = pct;
                                    writeDownloadStatus(jobId, "running", pct, totalRead, safeFilename, "");
                                }
                            }
                        }
                        fos.flush();
                    }

                    if (totalRead < 64L) {
                        writeDownloadStatus(jobId, "failed", 0, totalRead, safeFilename, "File unduhan kosong.");
                        return;
                    }

                    String resolvedMime = normalizeMimeType(mimeType, safeFilename);
                    long durMs = resolvedMime.startsWith("video/") ? probeVideoFileDurationMs(tmpFile) : 0L;
                    String savedName = saveFileStreamToMediaStore(tmpFile, safeFilename, resolvedMime, durMs);
                    if (savedName == null || savedName.isEmpty()) {
                        writeDownloadStatus(
                            jobId,
                            "failed",
                            0,
                            totalRead,
                            safeFilename,
                            "Gagal menyimpan file ke penyimpanan Android."
                        );
                        return;
                    }

                    writeDownloadStatus(jobId, "completed", 100, totalRead, savedName, "");
                } catch (Throwable t) {
                    t.printStackTrace();
                    writeDownloadStatus(
                        jobId,
                        "failed",
                        0,
                        0L,
                        safeFilename,
                        t.getMessage() != null ? t.getMessage() : "Gagal mengunduh media."
                    );
                } finally {
                    if (conn != null) {
                        try { conn.disconnect(); } catch (Exception ignored) {}
                    }
                    if (tmpFile != null && tmpFile.exists()) {
                        try { tmpFile.delete(); } catch (Exception ignored) {}
                    }
                }
            });

            return jobId;
        }

        @JavascriptInterface
        public String pollNativeMediaDownload(String jobId) {
            if (jobId == null || jobId.isEmpty()) return "{}";
            String val = downloadStatusJson.get(jobId);
            if (val == null) return "{}";
            if (val.contains("\"completed\"") || val.contains("\"failed\"")) {
                downloadStatusJson.remove(jobId);
            }
            return val;
        }

        @JavascriptInterface
        public boolean shareText(final String title, final String text) {
            if (text == null || text.isEmpty()) return false;
            runOnUiThread(() -> {
                try {
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType("text/plain");
                    if (title != null && !title.isEmpty()) {
                        sendIntent.putExtra(Intent.EXTRA_SUBJECT, title);
                    }
                    sendIntent.putExtra(Intent.EXTRA_TEXT, text);
                    Intent chooser = Intent.createChooser(sendIntent, title != null && !title.isEmpty() ? title : "Bagikan Skrip");
                    startActivity(chooser);
                } catch (Exception e) {
                    e.printStackTrace();
                }
            });
            return true;
        }

        @JavascriptInterface
        public String getAppRuntimeInfo() {
            try {
                org.json.JSONObject obj = new org.json.JSONObject();
                obj.put("isNative", true);
                obj.put("sdkInt", Build.VERSION.SDK_INT);
                obj.put("packageName", getPackageName());
                return obj.toString();
            } catch (Exception ignored) {
                return "{\"isNative\":true}";
            }
        }

        @JavascriptInterface
        public boolean isBackgroundWorkSupported() {
            return true;
        }

        @JavascriptInterface
        public boolean startBackgroundWork(String title, String detail, int progress) {
            return dispatchBackgroundWorkIntent(BackgroundWorkService.ACTION_START, title, detail, progress);
        }

        @JavascriptInterface
        public boolean updateBackgroundWork(String title, String detail, int progress) {
            return dispatchBackgroundWorkIntent(BackgroundWorkService.ACTION_UPDATE, title, detail, progress);
        }

        @JavascriptInterface
        public boolean stopBackgroundWork() {
            try {
                stopService(new Intent(MainActivity.this, BackgroundWorkService.class));
                return true;
            } catch (Exception e) {
                e.printStackTrace();
                return false;
            }
        }

        @JavascriptInterface
        public boolean supportsNativeMediaAnalysis() {
            return true;
        }

        @JavascriptInterface
        public String beginNativeMediaAnalysis(String extHint) {
            try {
                String token = UUID.randomUUID().toString();
                String cleanExt = (extHint != null && !extHint.trim().isEmpty())
                    ? "." + extHint.replaceAll("[^a-zA-Z0-9]", "").toLowerCase()
                    : ".tmp";
                if (cleanExt.length() <= 1 || cleanExt.length() > 8) cleanExt = ".tmp";
                File tempFile = File.createTempFile("kk_an_" + token.substring(0, 8) + "_", cleanExt, getCacheDir());
                pendingAnalysisFiles.put(token, new PendingChunkedFile(tempFile));
                return token;
            } catch (Exception e) {
                e.printStackTrace();
                return "";
            }
        }

        @JavascriptInterface
        public boolean appendNativeMediaAnalysisChunk(String token, String base64Chunk) {
            if (token == null || base64Chunk == null) return false;
            PendingChunkedFile pf = pendingAnalysisFiles.get(token);
            if (pf == null) return false;
            try {
                String clean = base64Chunk;
                if (!pf.strippedHeader) {
                    int commaIdx = clean.indexOf(",");
                    if (commaIdx >= 0) {
                        clean = clean.substring(commaIdx + 1);
                    }
                    pf.strippedHeader = true;
                }
                clean = clean.replaceAll("\\s+", "");
                if (clean.isEmpty()) return true;

                pf.carry.append(clean);
                int alignedLen = (pf.carry.length() / 4) * 4;
                if (alignedLen > 0) {
                    String block = pf.carry.substring(0, alignedLen);
                    pf.carry.delete(0, alignedLen);
                    byte[] decoded = Base64.decode(block, Base64.DEFAULT);
                    if (decoded.length > 0) {
                        pf.out.write(decoded);
                    }
                }
                return true;
            } catch (Throwable e) {
                e.printStackTrace();
                pendingAnalysisFiles.remove(token);
                pf.disposeQuietly();
                return false;
            }
        }

        @JavascriptInterface
        public void cancelNativeMediaAnalysis(String token) {
            if (token != null) {
                PendingChunkedFile pf = pendingAnalysisFiles.remove(token);
                if (pf != null) pf.disposeQuietly();
            }
        }

        @JavascriptInterface
        public String pollNativeMediaAnalysis(String jobId) {
            if (jobId == null || jobId.isEmpty()) return "";
            String res = analysisStatusJson.get(jobId);
            if (res == null) return "";
            if (res.contains("\"completed\"") || res.contains("\"failed\"")) {
                analysisStatusJson.remove(jobId);
            }
            return res;
        }

        @JavascriptInterface
        public String startNativeAudioAnalysis(final String token) {
            final PendingChunkedFile pf = token != null ? pendingAnalysisFiles.remove(token) : null;
            if (pf == null) return "";
            final String jobId = UUID.randomUUID().toString();
            analysisStatusJson.put(jobId, "{\"status\":\"running\"}");
            downloadExecutor.submit(() -> {
                try {
                    if (pf.carry.length() > 0) {
                        byte[] tail = Base64.decode(pf.carry.toString(), Base64.DEFAULT);
                        if (tail.length > 0) pf.out.write(tail);
                        pf.carry.setLength(0);
                    }
                    pf.closeQuietly();
                    org.json.JSONObject result = runNativeAudioProsodyAnalysis(pf.tempFile);
                    org.json.JSONObject wrap = new org.json.JSONObject();
                    wrap.put("status", "completed");
                    wrap.put("ok", true);
                    wrap.put("result", result);
                    analysisStatusJson.put(jobId, wrap.toString());
                } catch (Throwable t) {
                    t.printStackTrace();
                    try {
                        org.json.JSONObject fail = new org.json.JSONObject();
                        fail.put("status", "failed");
                        fail.put("ok", false);
                        fail.put("error", t.getMessage() != null ? t.getMessage() : "Gagal analisis audio native");
                        analysisStatusJson.put(jobId, fail.toString());
                    } catch (Exception ignored) {}
                } finally {
                    pf.disposeQuietly();
                }
            });
            return jobId;
        }

        @JavascriptInterface
        public String startNativeVideoAnalysis(final String token) {
            final PendingChunkedFile pf = token != null ? pendingAnalysisFiles.remove(token) : null;
            if (pf == null) return "";
            final String jobId = UUID.randomUUID().toString();
            analysisStatusJson.put(jobId, "{\"status\":\"running\"}");
            downloadExecutor.submit(() -> {
                try {
                    if (pf.carry.length() > 0) {
                        byte[] tail = Base64.decode(pf.carry.toString(), Base64.DEFAULT);
                        if (tail.length > 0) pf.out.write(tail);
                        pf.carry.setLength(0);
                    }
                    pf.closeQuietly();
                    org.json.JSONObject result = runNativeVideoSubEventAnalysis(pf.tempFile);
                    org.json.JSONObject wrap = new org.json.JSONObject();
                    wrap.put("status", "completed");
                    wrap.put("ok", true);
                    wrap.put("result", result);
                    analysisStatusJson.put(jobId, wrap.toString());
                } catch (Throwable t) {
                    t.printStackTrace();
                    try {
                        org.json.JSONObject fail = new org.json.JSONObject();
                        fail.put("status", "failed");
                        fail.put("ok", false);
                        fail.put("error", t.getMessage() != null ? t.getMessage() : "Gagal analisis video native");
                        analysisStatusJson.put(jobId, fail.toString());
                    } catch (Exception ignored) {}
                } finally {
                    pf.disposeQuietly();
                }
            });
            return jobId;
        }

        private boolean dispatchBackgroundWorkIntent(String action, String title, String detail, int progress) {
            try {
                Intent intent = new Intent(MainActivity.this, BackgroundWorkService.class);
                intent.setAction(action);
                if (title != null) intent.putExtra(BackgroundWorkService.EXTRA_TITLE, title);
                if (detail != null) intent.putExtra(BackgroundWorkService.EXTRA_DETAIL, detail);
                intent.putExtra(BackgroundWorkService.EXTRA_PROGRESS, progress);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ContextCompat.startForegroundService(MainActivity.this, intent);
                } else {
                    startService(intent);
                }
                return true;
            } catch (Exception e) {
                e.printStackTrace();
                return false;
            }
        }
    }

    private org.json.JSONObject runNativeAudioProsodyAnalysis(File audioFile) throws Exception {
        List<Double> rmsFrames = new ArrayList<>();
        List<Double> zcrFrames = new ArrayList<>();
        double durationSec = 0.0;
        double frameSec = 0.020;

        byte[] head = new byte[12];
        boolean isWav = false;
        try (FileInputStream fis = new FileInputStream(audioFile)) {
            int n = fis.read(head);
            if (n >= 12) {
                String riff = new String(head, 0, 4, java.nio.charset.StandardCharsets.US_ASCII);
                String wave = new String(head, 8, 4, java.nio.charset.StandardCharsets.US_ASCII);
                isWav = "RIFF".equals(riff) && "WAVE".equals(wave);
            }
        }

        if (isWav) {
            byte[] allBytes = new byte[(int) Math.min(audioFile.length(), 48 * 1024 * 1024L)];
            try (FileInputStream fis = new FileInputStream(audioFile)) {
                int off = 0;
                while (off < allBytes.length) {
                    int r = fis.read(allBytes, off, allBytes.length - off);
                    if (r <= 0) break;
                    off += r;
                }
            }
            WavAudioSpec spec = parseWavAudioSpec(allBytes);
            durationSec = spec.durationSeconds;
            int winFrames = Math.max(1, (int) Math.floor(spec.sampleRate * frameSec));
            for (int f = 0; f < spec.totalFrames; f += winFrames) {
                int endF = Math.min(spec.totalFrames, f + winFrames);
                double sumSq = 0.0;
                int count = Math.max(1, endF - f);
                int crossings = 0;
                float prevS = 0.0f;
                for (int i = f; i < endF; i++) {
                    float s = readNormalizedWavSample(allBytes, spec, i, 0);
                    sumSq += s * s;
                    if (i > f && ((prevS >= 0.0f && s < 0.0f) || (prevS < 0.0f && s >= 0.0f))) {
                        crossings++;
                    }
                    prevS = s;
                }
                rmsFrames.add(Math.sqrt(sumSq / count));
                zcrFrames.add((double) crossings / (double) count);
            }
        } else {
            MediaExtractor extractor = new MediaExtractor();
            MediaCodec decoder = null;
            try {
                extractor.setDataSource(audioFile.getAbsolutePath());
                int trackIdx = -1;
                MediaFormat trackFmt = null;
                for (int i = 0; i < extractor.getTrackCount(); i++) {
                    MediaFormat fmt = extractor.getTrackFormat(i);
                    String mime = fmt.getString(MediaFormat.KEY_MIME);
                    if (mime != null && mime.startsWith("audio/")) {
                        trackIdx = i;
                        trackFmt = fmt;
                        break;
                    }
                }
                if (trackIdx < 0 || trackFmt == null) {
                    throw new IllegalStateException("Track audio tidak ditemukan di berkas.");
                }
                extractor.selectTrack(trackIdx);
                String mime = trackFmt.getString(MediaFormat.KEY_MIME);
                int sampleRate = trackFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)
                    ? trackFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                    : 44100;
                int channels = trackFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)
                    ? Math.max(1, trackFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
                    : 1;
                if (trackFmt.containsKey(MediaFormat.KEY_DURATION)) {
                    durationSec = trackFmt.getLong(MediaFormat.KEY_DURATION) / 1_000_000.0;
                }

                decoder = MediaCodec.createDecoderByType(mime);
                decoder.configure(trackFmt, null, null, 0);
                decoder.start();

                MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
                boolean inputDone = false;
                boolean outputDone = false;
                int outSampleRate = sampleRate;
                int outChannels = channels;
                int winSamples = Math.max(1, (int) Math.floor(outSampleRate * frameSec));
                double accSq = 0.0;
                int accCrossings = 0;
                int accCount = 0;
                float prevSample = 0.0f;
                boolean hasPrevSample = false;
                long totalDecodedFrames = 0L;

                while (!outputDone) {
                    if (!inputDone) {
                        int inIdx = decoder.dequeueInputBuffer(10_000);
                        if (inIdx >= 0) {
                            ByteBuffer inBuf = decoder.getInputBuffer(inIdx);
                            int sampleSize = inBuf != null ? extractor.readSampleData(inBuf, 0) : -1;
                            if (sampleSize < 0) {
                                decoder.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                inputDone = true;
                            } else {
                                long ptsUs = extractor.getSampleTime();
                                decoder.queueInputBuffer(inIdx, 0, sampleSize, ptsUs, 0);
                                extractor.advance();
                            }
                        }
                    }

                    int outIdx = decoder.dequeueOutputBuffer(info, 10_000);
                    if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        MediaFormat of = decoder.getOutputFormat();
                        if (of.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                            outSampleRate = Math.max(8000, of.getInteger(MediaFormat.KEY_SAMPLE_RATE));
                            winSamples = Math.max(1, (int) Math.floor(outSampleRate * frameSec));
                        }
                        if (of.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                            outChannels = Math.max(1, of.getInteger(MediaFormat.KEY_CHANNEL_COUNT));
                        }
                    } else if (outIdx >= 0) {
                        ByteBuffer outBuf = decoder.getOutputBuffer(outIdx);
                        if (outBuf != null && info.size > 0) {
                            outBuf.position(info.offset);
                            outBuf.limit(info.offset + info.size);
                            java.nio.ShortBuffer sb = outBuf.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer();
                            while (sb.remaining() >= outChannels) {
                                float v = sb.get() / 32768.0f;
                                for (int c = 1; c < outChannels; c++) sb.get();
                                accSq += v * v;
                                if (hasPrevSample && ((prevSample >= 0.0f && v < 0.0f) || (prevSample < 0.0f && v >= 0.0f))) {
                                    accCrossings++;
                                }
                                prevSample = v;
                                hasPrevSample = true;
                                accCount++;
                                totalDecodedFrames++;
                                if (accCount >= winSamples) {
                                    rmsFrames.add(Math.sqrt(accSq / accCount));
                                    zcrFrames.add((double) accCrossings / (double) accCount);
                                    accSq = 0.0;
                                    accCrossings = 0;
                                    accCount = 0;
                                    hasPrevSample = false;
                                }
                            }
                        }
                        decoder.releaseOutputBuffer(outIdx, false);
                        if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                            outputDone = true;
                        }
                    }
                }
                if (accCount > 0) {
                    rmsFrames.add(Math.sqrt(accSq / accCount));
                    zcrFrames.add((double) accCrossings / (double) accCount);
                }
                if (durationSec <= 0.1 && outSampleRate > 0) {
                    durationSec = (double) totalDecodedFrames / (double) outSampleRate;
                }
            } finally {
                if (decoder != null) {
                    try { decoder.stop(); } catch (Exception ignored) {}
                    try { decoder.release(); } catch (Exception ignored) {}
                }
                try { extractor.release(); } catch (Exception ignored) {}
            }
        }

        double safeDur = Math.max(0.2, durationSec);
        double peak = 0.0;
        List<Double> nonZero = new ArrayList<>();
        for (double r : rmsFrames) {
            if (r > peak) peak = r;
            if (r > 0.0005) nonZero.add(r);
        }
        java.util.Collections.sort(nonZero);
        double median = nonZero.isEmpty() ? peak * 0.25 : nonZero.get(nonZero.size() / 2);
        double valleyThresh = Math.max(0.003, median * 0.17);
        double speechThresh = Math.max(0.004, peak * 0.065);

        org.json.JSONArray silencesArr = new org.json.JSONArray();
        double valStart = -1.0;
        for (int i = 0; i < rmsFrames.size(); i++) {
            double t = i * frameSec;
            boolean quiet = rmsFrames.get(i) <= valleyThresh;
            if (quiet && valStart < 0) {
                valStart = t;
            } else if (!quiet && valStart >= 0) {
                double len = Math.min(safeDur, t) - valStart;
                if (len >= 0.075) {
                    org.json.JSONObject sObj = new org.json.JSONObject();
                    sObj.put("start", Math.round(valStart * 1000.0) / 1000.0);
                    sObj.put("end", Math.round(Math.min(safeDur, t) * 1000.0) / 1000.0);
                    sObj.put("strength", Math.round(Math.min(1.0, len / 0.32) * 100.0) / 100.0);
                    silencesArr.put(sObj);
                }
                valStart = -1.0;
            }
        }
        if (valStart >= 0 && safeDur - valStart >= 0.075) {
            double len = safeDur - valStart;
            org.json.JSONObject sObj = new org.json.JSONObject();
            sObj.put("start", Math.round(valStart * 1000.0) / 1000.0);
            sObj.put("end", Math.round(safeDur * 1000.0) / 1000.0);
            sObj.put("strength", Math.round(Math.min(1.0, len / 0.32) * 100.0) / 100.0);
            silencesArr.put(sObj);
        }

        List<double[]> rawIvs = new ArrayList<>();
        double actStart = -1.0;
        for (int i = 0; i < rmsFrames.size(); i++) {
            double t = i * frameSec;
            boolean active = rmsFrames.get(i) >= speechThresh;
            if (active && actStart < 0) {
                actStart = t;
            } else if (!active && actStart >= 0) {
                rawIvs.add(new double[]{ actStart, Math.min(safeDur, t) });
                actStart = -1.0;
            }
        }
        if (actStart >= 0) {
            rawIvs.add(new double[]{ actStart, safeDur });
        }
        List<double[]> merged = new ArrayList<>();
        for (double[] iv : rawIvs) {
            if (!merged.isEmpty() && iv[0] - merged.get(merged.size() - 1)[1] < 0.2) {
                merged.get(merged.size() - 1)[1] = iv[1];
            } else if (iv[1] - iv[0] >= 0.08) {
                merged.add(new double[]{ iv[0], iv[1] });
            }
        }
        if (merged.isEmpty()) {
            merged.add(new double[]{ 0.0, safeDur });
        }

        org.json.JSONArray ivArr = new org.json.JSONArray();
        for (double[] iv : merged) {
            org.json.JSONObject o = new org.json.JSONObject();
            o.put("start", Math.round(Math.max(0.0, iv[0] - 0.03) * 1000.0) / 1000.0);
            o.put("end", Math.round(Math.min(safeDur, iv[1] + 0.04) * 1000.0) / 1000.0);
            ivArr.put(o);
        }

        org.json.JSONArray energyArr = new org.json.JSONArray();
        int stepOut = rmsFrames.size() > 1600 ? 2 : 1;
        for (int i = 0; i < rmsFrames.size(); i += stepOut) {
            org.json.JSONObject eObj = new org.json.JSONObject();
            eObj.put("t", Math.round(i * frameSec * 1000.0) / 1000.0);
            eObj.put("rms", Math.round(rmsFrames.get(i) * 100000.0) / 100000.0);
            eObj.put("zcr", Math.round((i < zcrFrames.size() ? zcrFrames.get(i) : 0.0) * 10000.0) / 10000.0);
            energyArr.put(eObj);
        }

        org.json.JSONArray prosody200Arr = new org.json.JSONArray();
        int bucketFrames = Math.max(1, (int) Math.round(0.20 / frameSec));
        for (int startIdx = 0; startIdx < rmsFrames.size(); startIdx += bucketFrames) {
            int endIdx = Math.min(rmsFrames.size(), startIdx + bucketFrames);
            double rSum = 0.0;
            double zSum = 0.0;
            int cnt = Math.max(1, endIdx - startIdx);
            for (int j = startIdx; j < endIdx; j++) {
                rSum += rmsFrames.get(j);
                zSum += j < zcrFrames.size() ? zcrFrames.get(j) : 0.0;
            }
            org.json.JSONObject pObj = new org.json.JSONObject();
            pObj.put("t", Math.round(startIdx * frameSec * 1000.0) / 1000.0);
            pObj.put("rms", Math.round((rSum / cnt) * 100000.0) / 100000.0);
            pObj.put("zcr", Math.round((zSum / cnt) * 10000.0) / 10000.0);
            prosody200Arr.put(pObj);
        }

        org.json.JSONObject out = new org.json.JSONObject();
        out.put("duration", Math.round(safeDur * 1000.0) / 1000.0);
        out.put("speechStart", Math.round(Math.max(0.0, merged.get(0)[0] - 0.04) * 1000.0) / 1000.0);
        out.put("speechEnd", Math.round(Math.min(safeDur, merged.get(merged.size() - 1)[1] + 0.05) * 1000.0) / 1000.0);
        out.put("intervals", ivArr);
        out.put("silences", silencesArr);
        out.put("energyProfile", energyArr);
        out.put("prosody200ms", prosody200Arr);
        return out;
    }

    private org.json.JSONObject runNativeVideoSubEventAnalysis(File videoFile) throws Exception {
        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        TextRecognizer textRecognizer = null;
        try {
            try {
                textRecognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
            } catch (Throwable ignored) {
                textRecognizer = null;
            }

            mmr.setDataSource(videoFile.getAbsolutePath());
            String durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            double durSec = durStr != null && !durStr.isEmpty() ? Math.max(0.8, Long.parseLong(durStr) / 1000.0) : 4.0;
            int nSamples = Math.max(2, Math.min(8, (int) Math.round(durSec / 1.3)));
            double[] fracs = new double[nSamples];
            for (int k = 0; k < nSamples; k++) {
                double p = nSamples == 1 ? 0.5 : (double) k / (double) (nSamples - 1);
                fracs[k] = Math.round((0.12 + p * 0.78) * 1000.0) / 1000.0;
            }

            org.json.JSONArray subEvents = new org.json.JSONArray();
            org.json.JSONArray motionCurveArr = new org.json.JSONArray();
            Set<String> videoOcrSet = new LinkedHashSet<>();
            double maxBrandVisibilityScore = 0.0;
            boolean anyPackagingHero = false;
            boolean anyScrollStopper = false;
            org.json.JSONObject topBrandBox = null;
            double prevMotion = -1.0;
            double prevAvgLuma = -1.0;
            double totalLumaSum = 0.0;
            double totalWarmthSum = 0.0;
            int totalSampleCount = 0;
            int[] totalLumaHist = new int[16];
            int totalHistPx = 0;

            for (int idx = 0; idx < fracs.length; idx++) {
                double frac = fracs[idx];
                long tAUs = Math.round(Math.max(0.04, Math.min(durSec - 0.14, durSec * frac)) * 1_000_000.0);
                long tBUs = Math.round(Math.min(durSec - 0.04, (tAUs / 1_000_000.0) + 0.24) * 1_000_000.0);

                Bitmap bmpA = mmr.getFrameAtTime(tAUs, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                if (bmpA == null) continue;

                Bitmap mlBmp = null;
                try {
                    int bw = bmpA.getWidth();
                    int bh = bmpA.getHeight();
                    if (bw >= 32 && bh >= 32) {
                        int minSide = Math.min(bw, bh);
                        int maxSide = Math.max(bw, bh);
                        double scale = 1.0;
                        if (minSide < 360) scale = 360.0 / minSide;
                        else if (maxSide > 720) scale = 720.0 / maxSide;
                        int targetW = Math.max(32, (int) Math.round(bw * scale));
                        int targetH = Math.max(32, (int) Math.round(bh * scale));
                        mlBmp = (targetW == bw && targetH == bh)
                            ? bmpA.copy(Bitmap.Config.ARGB_8888, false)
                            : Bitmap.createScaledBitmap(bmpA, targetW, targetH, true);
                    }
                } catch (Throwable ignored) {
                    mlBmp = null;
                }

                Bitmap scaledA = Bitmap.createScaledBitmap(bmpA, 96, 160, true);
                if (scaledA != bmpA && bmpA != mlBmp && !bmpA.isRecycled()) bmpA.recycle();

                double edgeSum = 0.0;
                int edgeCnt = 0;
                double lumaSum = 0.0;
                double rSum = 0.0;
                double bSum = 0.0;
                int w = 96;
                int h = 160;
                double[] grayA = new double[w * h];
                int[] frameHist = new int[16];
                for (int y = 0; y < h; y++) {
                    for (int x = 0; x < w; x++) {
                        int px = scaledA.getPixel(x, y);
                        int r = (px >> 16) & 0xff;
                        int g = (px >> 8) & 0xff;
                        int b = px & 0xff;
                        double luma = (r * 0.299 + g * 0.587 + b * 0.114) / 255.0;
                        grayA[y * w + x] = luma;
                        lumaSum += luma;
                        rSum += r;
                        bSum += b;
                        int bin = Math.min(15, Math.max(0, (int) (luma * 16.0)));
                        frameHist[bin]++;
                        totalLumaHist[bin]++;
                    }
                }
                int framePx = Math.max(1, w * h);
                double avgLuma = lumaSum / framePx;
                double warmthScore = Math.max(-0.45, Math.min(0.45, ((rSum - bSum) / framePx) / 255.0));
                totalLumaSum += avgLuma;
                totalWarmthSum += warmthScore;
                totalSampleCount++;
                totalHistPx += framePx;

                org.json.JSONArray evHistArr = new org.json.JSONArray();
                for (int hb = 0; hb < 16; hb++) {
                    double binFrac = (double) frameHist[hb] / framePx;
                    evHistArr.put(Math.round(binFrac * 10000.0) / 10000.0);
                }

                for (int y = 1; y < h - 1; y += 2) {
                    for (int x = 1; x < w - 1; x += 2) {
                        double c = grayA[y * w + x];
                        edgeSum += Math.abs(c - grayA[y * w + x + 1]) + Math.abs(c - grayA[(y + 1) * w + x]);
                        edgeCnt += 2;
                    }
                }
                double sharpness = Math.min(1.0, (edgeSum / Math.max(1, edgeCnt)) * 5.2);

                // Compute 64-bit dHash
                Bitmap tiny = Bitmap.createScaledBitmap(scaledA, 9, 8, true);
                StringBuilder dhashHex = new StringBuilder();
                for (int y = 0; y < 8; y++) {
                    int rowByte = 0;
                    for (int x = 0; x < 8; x++) {
                        int pL = tiny.getPixel(x, y);
                        int pR = tiny.getPixel(x + 1, y);
                        double gL = ((pL >> 16) & 0xff) * 0.299 + ((pL >> 8) & 0xff) * 0.587 + (pL & 0xff) * 0.114;
                        double gR = ((pR >> 16) & 0xff) * 0.299 + ((pR >> 8) & 0xff) * 0.587 + (pR & 0xff) * 0.114;
                        if (gL > gR) rowByte |= (1 << (7 - x));
                    }
                    dhashHex.append(String.format(Locale.US, "%02x", rowByte));
                }
                tiny.recycle();

                double motionScore = 0.25;
                Bitmap bmpB = mmr.getFrameAtTime(tBUs, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                if (bmpB != null) {
                    Bitmap scaledB = Bitmap.createScaledBitmap(bmpB, 96, 160, true);
                    if (scaledB != bmpB && !bmpB.isRecycled()) bmpB.recycle();
                    double diff = 0.0;
                    for (int y = 0; y < h; y++) {
                        for (int x = 0; x < w; x++) {
                            int px = scaledB.getPixel(x, y);
                            int r = (px >> 16) & 0xff;
                            int g = (px >> 8) & 0xff;
                            int b = px & 0xff;
                            double gb = (r * 0.299 + g * 0.587 + b * 0.114) / 255.0;
                            diff += Math.abs(grayA[y * w + x] - gb);
                        }
                    }
                    scaledB.recycle();
                    motionScore = Math.min(1.0, (diff / (w * h)) * 6.5);
                }
                scaledA.recycle();

                org.json.JSONObject mcPt = new org.json.JSONObject();
                mcPt.put("t", Math.round((tAUs / 1_000_000.0) * 100.0) / 100.0);
                mcPt.put("motion", Math.round(motionScore * 1000.0) / 1000.0);
                motionCurveArr.put(mcPt);

                // On-device Play Services OCR Text Recognition + bounding box focus + motion/contrast heuristics
                Set<String> frameOcrSet = new LinkedHashSet<>();
                List<String> visualTags = new ArrayList<>();
                org.json.JSONObject frameBrandBox = null;

                if (mlBmp != null && !mlBmp.isRecycled()) {
                    try {
                        if (textRecognizer != null) {
                            int mlW = Math.max(1, mlBmp.getWidth());
                            int mlH = Math.max(1, mlBmp.getHeight());
                            InputImage mlInput = InputImage.fromBitmap(mlBmp, 0);
                            try {
                                Text ocrResult = Tasks.await(textRecognizer.process(mlInput), 1500, TimeUnit.MILLISECONDS);
                                if (ocrResult != null && ocrResult.getText() != null) {
                                    int minX = mlW, minY = mlH, maxX = 0, maxY = 0;
                                    boolean hasBox = false;
                                    for (Text.TextBlock blk : ocrResult.getTextBlocks()) {
                                        android.graphics.Rect box = blk.getBoundingBox();
                                        String bTxt = blk.getText();
                                        if (box != null && bTxt != null && bTxt.trim().length() >= 3) {
                                            minX = Math.min(minX, Math.max(0, box.left));
                                            minY = Math.min(minY, Math.max(0, box.top));
                                            maxX = Math.max(maxX, Math.min(mlW, box.right));
                                            maxY = Math.max(maxY, Math.min(mlH, box.bottom));
                                            hasBox = true;
                                        }
                                    }
                                    String[] tokens = ocrResult.getText().split("[\\s\\n,;:|/]+");
                                    for (String rawTok : tokens) {
                                        String cleaned = rawTok.replaceAll("^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$", "");
                                        if (cleaned.length() >= 3 && cleaned.length() <= 24 && cleaned.matches(".*[a-zA-Z].*")) {
                                            frameOcrSet.add(cleaned);
                                            videoOcrSet.add(cleaned);
                                            if (frameOcrSet.size() >= 6) break;
                                        }
                                    }
                                    if (hasBox && !frameOcrSet.isEmpty() && maxX > minX && maxY > minY) {
                                        double bx = Math.max(0.0, Math.min(0.88, (double) minX / mlW));
                                        double by = Math.max(0.0, Math.min(0.88, (double) minY / mlH));
                                        double bwNorm = Math.max(0.12, Math.min(1.0 - bx, (double) (maxX - minX) / mlW));
                                        double bhNorm = Math.max(0.10, Math.min(1.0 - by, (double) (maxY - minY) / mlH));
                                        frameBrandBox = new org.json.JSONObject();
                                        frameBrandBox.put("x", Math.round(bx * 1000.0) / 1000.0);
                                        frameBrandBox.put("y", Math.round(by * 1000.0) / 1000.0);
                                        frameBrandBox.put("w", Math.round(bwNorm * 1000.0) / 1000.0);
                                        frameBrandBox.put("h", Math.round(bhNorm * 1000.0) / 1000.0);
                                    }
                                }
                            } catch (Throwable ignored) {}
                        }
                    } finally {
                        if (!mlBmp.isRecycled()) mlBmp.recycle();
                    }
                }

                if (sharpness >= 0.48) visualTags.add("tajam");
                if (motionScore >= 0.45) visualTags.add("aksi");
                if (!frameOcrSet.isEmpty()) visualTags.add("label_merek");

                boolean isPackagingHero = frameOcrSet.size() >= 2 && sharpness >= 0.36;
                double brandVisibility = Math.min(
                    1.0,
                    (frameOcrSet.size() >= 3 ? 0.62 : frameOcrSet.size() * 0.22)
                        + (sharpness >= 0.45 ? 0.14 : 0.0)
                );
                if (isPackagingHero) anyPackagingHero = true;
                if (brandVisibility > maxBrandVisibilityScore) {
                    maxBrandVisibilityScore = brandVisibility;
                    if (frameBrandBox != null) topBrandBox = frameBrandBox;
                } else if (topBrandBox == null && frameBrandBox != null) {
                    topBrandBox = frameBrandBox;
                }

                double motionJump = prevMotion >= 0 ? Math.abs(motionScore - prevMotion) : 0.0;
                double lumaJump = prevAvgLuma >= 0 ? Math.abs(avgLuma - prevAvgLuma) : 0.0;
                boolean isScrollStopper =
                    (motionScore >= 0.54 && sharpness >= 0.34)
                    || (motionJump >= 0.25 && sharpness >= 0.38)
                    || (lumaJump >= 0.18 && motionScore >= 0.38);
                if (isScrollStopper) anyScrollStopper = true;

                prevMotion = motionScore;
                prevAvgLuma = avgLuma;

                double startFrac = idx == 0 ? 0.0 : (fracs[idx - 1] + frac) * 0.5;
                double endFrac = idx == fracs.length - 1 ? 1.0 : (frac + fracs[idx + 1]) * 0.5;
                double apexStartFrac = Math.max(startFrac, Math.min(endFrac - 0.05, frac - 0.06));
                double apexEndFrac = Math.min(endFrac, Math.max(apexStartFrac + 0.08, frac + 0.14));

                String shotType = isPackagingHero && motionScore < 0.45
                    ? "close_up"
                    : (motionScore >= 0.45 ? "action" : (sharpness >= 0.46 ? "close_up" : "medium"));

                String eventLabel;
                if (!frameOcrSet.isEmpty() && isPackagingHero) {
                    eventLabel = "Kemasan & label terbaca (" + android.text.TextUtils.join(" ", new ArrayList<>(frameOcrSet).subList(0, Math.min(2, frameOcrSet.size()))) + ")";
                } else if (isScrollStopper && avgLuma < 0.43) {
                    eventLabel = "Aksi / kondisi masalah cepat di kamera";
                } else if (motionScore >= 0.48) {
                    eventLabel = "Gerak aksi aktif";
                } else if (sharpness >= 0.48) {
                    eventLabel = "Detail produk / label tajam";
                } else if (avgLuma >= 0.46) {
                    eventLabel = "Tampilan adegan cerah";
                } else {
                    eventLabel = "Tampilan adegan stabil";
                }

                boolean looksProblem =
                    (!isPackagingHero && avgLuma < 0.43 && motionScore >= 0.44)
                    || (isScrollStopper && idx == 0 && !isPackagingHero && avgLuma < 0.48);
                String polarity = looksProblem
                    ? "problem"
                    : ((motionScore >= 0.42)
                        ? "process"
                        : (isPackagingHero || (avgLuma >= 0.48 && sharpness >= 0.46 && motionScore < 0.32) ? "payoff" : "neutral"));

                org.json.JSONObject evObj = new org.json.JSONObject();
                evObj.put("start_frac", Math.round(startFrac * 100.0) / 100.0);
                evObj.put("end_frac", Math.round(endFrac * 100.0) / 100.0);
                evObj.put("apex_start_frac", Math.round(apexStartFrac * 100.0) / 100.0);
                evObj.put("apex_end_frac", Math.round(apexEndFrac * 100.0) / 100.0);
                evObj.put("event_label", eventLabel);
                evObj.put("shot_type", shotType);
                evObj.put("polarity", polarity);
                evObj.put("motion_score", Math.round(motionScore * 100.0) / 100.0);
                evObj.put("sharpness_score", Math.round(sharpness * 100.0) / 100.0);
                evObj.put("avg_luma", Math.round(avgLuma * 1000.0) / 1000.0);
                evObj.put("warmth_score", Math.round(warmthScore * 1000.0) / 1000.0);
                evObj.put("luma_histogram", evHistArr);
                evObj.put("dhash", dhashHex.toString());
                evObj.put("is_scroll_stopper", isScrollStopper);
                if (isScrollStopper) {
                    evObj.put("scroll_stop_reason", looksProblem ? "Gerakan cepat & kontras pembuka" : "Lonjakan gerak aksi tajam");
                }
                evObj.put("is_packaging_hero", isPackagingHero);
                evObj.put("brand_visibility_score", Math.round(brandVisibility * 100.0) / 100.0);
                if (frameBrandBox != null) {
                    evObj.put("brand_focus_box", frameBrandBox);
                }
                if (!frameOcrSet.isEmpty()) {
                    org.json.JSONArray ocrArr = new org.json.JSONArray();
                    for (String tok : frameOcrSet) ocrArr.put(tok);
                    evObj.put("visible_text_ocr", ocrArr);
                }
                if (!visualTags.isEmpty()) {
                    org.json.JSONArray tagsArr = new org.json.JSONArray();
                    for (String tg : visualTags) tagsArr.put(tg);
                    evObj.put("visual_tags", tagsArr);
                }
                subEvents.put(evObj);
            }

            org.json.JSONObject out = new org.json.JSONObject();
            out.put("duration", Math.round(durSec * 1000.0) / 1000.0);
            out.put("subEvents", subEvents);
            if (totalSampleCount > 0) {
                out.put("avg_luma", Math.round((totalLumaSum / totalSampleCount) * 1000.0) / 1000.0);
                out.put("warmth_score", Math.round((totalWarmthSum / totalSampleCount) * 1000.0) / 1000.0);
            }
            if (totalHistPx > 0) {
                org.json.JSONArray topHistArr = new org.json.JSONArray();
                for (int hb = 0; hb < 16; hb++) {
                    double binFrac = (double) totalLumaHist[hb] / totalHistPx;
                    topHistArr.put(Math.round(binFrac * 10000.0) / 10000.0);
                }
                out.put("luma_histogram", topHistArr);
            }
            if (motionCurveArr.length() > 0) {
                out.put("motion_curve", motionCurveArr);
            }
            out.put("is_packaging_hero", anyPackagingHero);
            out.put("is_scroll_stopper", anyScrollStopper);
            out.put("brand_visibility_score", Math.round(maxBrandVisibilityScore * 100.0) / 100.0);
            if (topBrandBox != null) {
                out.put("brand_focus_box", topBrandBox);
            }
            if (!videoOcrSet.isEmpty()) {
                org.json.JSONArray allOcrArr = new org.json.JSONArray();
                int count = 0;
                for (String tok : videoOcrSet) {
                    allOcrArr.put(tok);
                    if (++count >= 12) break;
                }
                out.put("visible_text_ocr", allOcrArr);
            }
            return out;
        } finally {
            if (textRecognizer != null) {
                try { textRecognizer.close(); } catch (Exception ignored) {}
            }
            try { mmr.release(); } catch (Exception ignored) {}
        }
    }

    private long probeVideoFileDurationMs(File videoFile) {
        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try {
            mmr.setDataSource(videoFile.getAbsolutePath());
            String durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (durStr != null && !durStr.isEmpty()) {
                return Long.parseLong(durStr);
            }
        } catch (Exception ignored) {
        } finally {
            try { mmr.release(); } catch (Exception ignored) {}
        }
        return 0L;
    }

    private void publishNativeVideoResult(
        String requestId,
        boolean success,
        long durationMs,
        boolean savedToGallery,
        String savedFilename,
        String errorMessage
    ) {
        try {
            org.json.JSONObject json = new org.json.JSONObject();
            json.put("success", success);
            json.put("durationMs", durationMs);
            json.put("savedToGallery", savedToGallery);
            json.put("savedFilename", savedFilename != null ? savedFilename : "");
            json.put("error", errorMessage != null ? errorMessage : "");
            final String payload = json.toString();
            if (requestId != null) {
                renderStatusJson.put(requestId, payload);
            }
            if (this.bridge != null && this.bridge.getWebView() != null) {
                final String reqQuoted = org.json.JSONObject.quote(requestId != null ? requestId : "");
                final String payloadQuoted = org.json.JSONObject.quote(payload);
                this.bridge.getWebView().post(() -> {
                    if (this.bridge != null && this.bridge.getWebView() != null) {
                        this.bridge.getWebView().evaluateJavascript(
                            "if (window.__onAndroidNativeVideoRenderResult) { window.__onAndroidNativeVideoRenderResult("
                            + reqQuoted + ", " + payloadQuoted + "); }",
                            null
                        );
                    }
                });
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private static final class WavAudioSpec {
        final int audioFormat;
        final int channels;
        final int sampleRate;
        final int bitsPerSample;
        final int dataOffset;
        final int dataLength;
        final int totalFrames;
        final double durationSeconds;

        WavAudioSpec(
            int audioFormat,
            int channels,
            int sampleRate,
            int bitsPerSample,
            int dataOffset,
            int dataLength,
            int totalFrames,
            double durationSeconds
        ) {
            this.audioFormat = audioFormat;
            this.channels = channels;
            this.sampleRate = sampleRate;
            this.bitsPerSample = bitsPerSample;
            this.dataOffset = dataOffset;
            this.dataLength = dataLength;
            this.totalFrames = totalFrames;
            this.durationSeconds = durationSeconds;
        }
    }

    private static int readUInt16LE(byte[] buf, int offset) {
        return (buf[offset] & 0xff) | ((buf[offset + 1] & 0xff) << 8);
    }

    private static long readUInt32LE(byte[] buf, int offset) {
        return (buf[offset] & 0xffL)
            | ((buf[offset + 1] & 0xffL) << 8)
            | ((buf[offset + 2] & 0xffL) << 16)
            | ((buf[offset + 3] & 0xffL) << 24);
    }

    private static int readInt16LE(byte[] buf, int offset) {
        int v = (buf[offset] & 0xff) | ((buf[offset + 1] & 0xff) << 8);
        return (v >= 0x8000) ? (v - 0x10000) : v;
    }

    private static WavAudioSpec parseWavAudioSpec(byte[] wavBytes) {
        if (wavBytes == null || wavBytes.length < 44) {
            throw new IllegalArgumentException("Data audio WAV tidak valid atau terlalu pendek.");
        }
        String riff = new String(wavBytes, 0, 4, java.nio.charset.StandardCharsets.US_ASCII);
        String wave = new String(wavBytes, 8, 4, java.nio.charset.StandardCharsets.US_ASCII);
        if (!"RIFF".equals(riff) || !"WAVE".equals(wave)) {
            // Treat as raw 24kHz 16-bit mono PCM if no RIFF header
            int totalFrames = wavBytes.length / 2;
            return new WavAudioSpec(1, 1, 24000, 16, 0, wavBytes.length, totalFrames, totalFrames / 24000.0);
        }

        int offset = 12;
        int audioFormat = 1;
        int channels = 1;
        int sampleRate = 24000;
        int bitsPerSample = 16;
        int dataOffset = 0;
        int dataLength = 0;

        while (offset + 8 <= wavBytes.length) {
            String chunkId = new String(wavBytes, offset, 4, java.nio.charset.StandardCharsets.US_ASCII);
            long chunkSize = readUInt32LE(wavBytes, offset + 4);
            if ("fmt ".equals(chunkId) && offset + 24 <= wavBytes.length) {
                audioFormat = readUInt16LE(wavBytes, offset + 8);
                channels = Math.max(1, readUInt16LE(wavBytes, offset + 10));
                sampleRate = Math.max(8000, (int) readUInt32LE(wavBytes, offset + 12));
                bitsPerSample = Math.max(8, readUInt16LE(wavBytes, offset + 22));
            } else if ("data".equals(chunkId)) {
                dataOffset = offset + 8;
                int available = Math.max(0, wavBytes.length - dataOffset);
                dataLength = (chunkSize > 0 && chunkSize <= available) ? (int) chunkSize : available;
                break;
            }
            long padded = chunkSize + (chunkSize % 2);
            if (padded < 0 || offset + 8 + padded <= offset) break;
            offset += 8 + (int) padded;
        }

        if (dataOffset <= 0 || dataLength <= 0) {
            throw new IllegalArgumentException("Chunk data pada WAV tidak ditemukan.");
        }

        int bytesPerSample = Math.max(1, bitsPerSample / 8);
        int blockAlign = Math.max(1, channels * bytesPerSample);
        int totalFrames = dataLength / blockAlign;
        double durationSec = (double) totalFrames / (double) sampleRate;
        return new WavAudioSpec(
            audioFormat,
            channels,
            sampleRate,
            bitsPerSample,
            dataOffset,
            dataLength,
            totalFrames,
            durationSec
        );
    }

    private static float readNormalizedWavSample(byte[] wavBytes, WavAudioSpec spec, int frameIndex, int channelIdx) {
        if (frameIndex < 0 || frameIndex >= spec.totalFrames) return 0f;
        int ch = Math.min(channelIdx, spec.channels - 1);
        int bytesPerSample = Math.max(1, spec.bitsPerSample / 8);
        int blockAlign = spec.channels * bytesPerSample;
        int pos = spec.dataOffset + frameIndex * blockAlign + ch * bytesPerSample;
        if (pos + bytesPerSample > wavBytes.length) return 0f;

        if (spec.audioFormat == 3 && spec.bitsPerSample == 32) {
            int bits = (wavBytes[pos] & 0xff)
                | ((wavBytes[pos + 1] & 0xff) << 8)
                | ((wavBytes[pos + 2] & 0xff) << 16)
                | ((wavBytes[pos + 3] & 0xff) << 24);
            float val = Float.intBitsToFloat(bits);
            return Math.max(-1f, Math.min(1f, val));
        }
        if (spec.bitsPerSample == 8) {
            return ((wavBytes[pos] & 0xff) - 128) / 128.0f;
        }
        int s = readInt16LE(wavBytes, pos);
        return s / (s < 0 ? 32768.0f : 32767.0f);
    }

    private static final String VIDEO_VERTEX_SHADER =
        "attribute vec4 aPosition;\n"
        + "attribute vec2 aTexCoord;\n"
        + "varying vec2 vTexCoord;\n"
        + "void main() {\n"
        + "  gl_Position = aPosition;\n"
        + "  vTexCoord = aTexCoord;\n"
        + "}\n";

    private static final String VIDEO_FRAGMENT_SHADER =
        "precision mediump float;\n"
        + "uniform sampler2D uTexture;\n"
        + "varying vec2 vTexCoord;\n"
        + "void main() {\n"
        + "  gl_FragColor = texture2D(uTexture, vTexCoord);\n"
        + "}\n";

    private static int loadShader(int type, String source) {
        int shader = GLES20.glCreateShader(type);
        GLES20.glShaderSource(shader, source);
        GLES20.glCompileShader(shader);
        int[] compiled = new int[1];
        GLES20.glGetShaderiv(shader, GLES20.GL_COMPILE_STATUS, compiled, 0);
        if (compiled[0] == 0) {
            String log = GLES20.glGetShaderInfoLog(shader);
            GLES20.glDeleteShader(shader);
            throw new IllegalStateException("Shader compile error: " + log);
        }
        return shader;
    }

    /**
     * Merender video MP4 H.264 + AAC langsung di perangkat Android menggunakan MediaCodec, EGL14,
     * dan MediaMuxer dengan durasi presisi penuh sesuai panjang audio Voice Over tanpa pemotongan.
     */
    private long synthesizeExactMp4OnDevice(byte[] imageBytes, byte[] audioBytes, File outputFile) throws Exception {
        final WavAudioSpec wavSpec = parseWavAudioSpec(audioBytes);
        if (wavSpec.totalFrames <= 0 || wavSpec.durationSeconds <= 0) {
            throw new IllegalArgumentException("Durasi audio Voice Over tidak valid.");
        }

        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inScaled = false;
        opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap decodedBitmap = BitmapFactory.decodeByteArray(imageBytes, 0, imageBytes.length, opts);
        if (decodedBitmap == null) {
            throw new IllegalArgumentException("Gagal membaca gambar frame video.");
        }

        final int outSampleRate = 44100;
        final int outChannels = 2;
        final int fps = 30;
        final long exactDurationUs = Math.max(100_000L, Math.round(wavSpec.durationSeconds * 1_000_000.0));
        final int totalVideoFrames = Math.max(2, (int) Math.ceil(wavSpec.durationSeconds * fps));
        final int totalOutAudioFrames = Math.max(1, (int) Math.round(wavSpec.durationSeconds * outSampleRate));

        MediaCodec videoEncoder = null;
        MediaCodec audioEncoder = null;
        MediaMuxer muxer = null;
        Bitmap renderBitmap = decodedBitmap;

        int videoWidth = Math.max(2, decodedBitmap.getWidth() & ~1);
        int videoHeight = Math.max(2, decodedBitmap.getHeight() & ~1);

        try {
            try {
                MediaFormat vFmt = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, videoWidth, videoHeight);
                vFmt.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
                vFmt.setInteger(MediaFormat.KEY_BIT_RATE, 2_400_000);
                vFmt.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
                vFmt.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    vFmt.setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0);
                }
                vFmt.setInteger(MediaFormat.KEY_PROFILE, MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline);
                videoEncoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
                videoEncoder.configure(vFmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            } catch (Exception highResOrProfileErr) {
                if (videoEncoder != null) {
                    try { videoEncoder.release(); } catch (Exception ignored) {}
                    videoEncoder = null;
                }
                try {
                    // Retry 1080p without explicit KEY_PROFILE before downscaling to 720p
                    MediaFormat retryFmt = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, videoWidth, videoHeight);
                    retryFmt.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
                    retryFmt.setInteger(MediaFormat.KEY_BIT_RATE, 2_400_000);
                    retryFmt.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
                    retryFmt.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        retryFmt.setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0);
                    }
                    videoEncoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
                    videoEncoder.configure(retryFmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
                } catch (Exception highResErr) {
                    if (videoEncoder != null) {
                        try { videoEncoder.release(); } catch (Exception ignored) {}
                    }
                    videoWidth = 720;
                    videoHeight = 1280;
                    Bitmap scaled = Bitmap.createScaledBitmap(decodedBitmap, videoWidth, videoHeight, true);
                    if (scaled != decodedBitmap) {
                        decodedBitmap.recycle();
                    }
                    renderBitmap = scaled;
                    MediaFormat fallbackFmt = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, videoWidth, videoHeight);
                    fallbackFmt.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
                    fallbackFmt.setInteger(MediaFormat.KEY_BIT_RATE, 1_600_000);
                    fallbackFmt.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
                    fallbackFmt.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        fallbackFmt.setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0);
                    }
                    videoEncoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
                    videoEncoder.configure(fallbackFmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
                }
            }

            MediaFormat aFmt = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, outSampleRate, outChannels);
            aFmt.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
            aFmt.setInteger(MediaFormat.KEY_BIT_RATE, 192_000);
            aFmt.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384);
            audioEncoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC);
            audioEncoder.configure(aFmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);

            final Surface inputSurface = videoEncoder.createInputSurface();
            videoEncoder.start();
            audioEncoder.start();

            muxer = new MediaMuxer(outputFile.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);

            final Object muxerLock = new Object();
            final boolean[] videoFmtReady = { false };
            final boolean[] audioFmtReady = { false };
            final boolean[] muxerStarted = { false };
            final int[] videoTrackIdx = { -1 };
            final int[] audioTrackIdx = { -1 };
            final AtomicBoolean aborted = new AtomicBoolean(false);
            final AtomicReference<Throwable> threadError = new AtomicReference<>(null);

            final MediaCodec vEncRef = videoEncoder;
            final MediaCodec aEncRef = audioEncoder;
            final MediaMuxer muxerRef = muxer;
            final Bitmap finalBitmap = renderBitmap;
            final int finalW = videoWidth;
            final int finalH = videoHeight;

            Thread audioThread = new Thread(() -> {
                try {
                    MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
                    boolean inputDone = false;
                    boolean outputDone = false;
                    int outFrameCursor = 0;
                    long lastAudioPtsUs = -1L;
                    final int chunkFrames = 1024;
                    final byte[] pcmChunk = new byte[chunkFrames * outChannels * 2];

                    while (!outputDone && !aborted.get()) {
                        if (!inputDone) {
                            int inIdx = aEncRef.dequeueInputBuffer(10_000);
                            if (inIdx >= 0) {
                                if (outFrameCursor >= totalOutAudioFrames) {
                                    long endPtsUs = Math.round((double) totalOutAudioFrames * 1_000_000.0 / (double) outSampleRate);
                                    aEncRef.queueInputBuffer(inIdx, 0, 0, endPtsUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                    inputDone = true;
                                } else {
                                    ByteBuffer inBuf = aEncRef.getInputBuffer(inIdx);
                                    int maxCapFrames = (inBuf != null) ? (inBuf.remaining() / (outChannels * 2)) : chunkFrames;
                                    int framesToWrite = Math.max(0, Math.min(Math.min(chunkFrames, maxCapFrames), totalOutAudioFrames - outFrameCursor));
                                    int bytePos = 0;
                                    for (int i = 0; i < framesToWrite; i++) {
                                        int globalOutIdx = outFrameCursor + i;
                                        double srcPos = (double) globalOutIdx * (double) wavSpec.sampleRate / (double) outSampleRate;
                                        int i0 = Math.min(wavSpec.totalFrames - 1, Math.max(0, (int) Math.floor(srcPos)));
                                        int i1 = Math.min(wavSpec.totalFrames - 1, i0 + 1);
                                        float frac = (float) (srcPos - i0);

                                        float l0 = readNormalizedWavSample(audioBytes, wavSpec, i0, 0);
                                        float l1 = readNormalizedWavSample(audioBytes, wavSpec, i1, 0);
                                        float lVal = l0 + (l1 - l0) * frac;
                                        int rCh = wavSpec.channels > 1 ? 1 : 0;
                                        float rVal = lVal;
                                        if (rCh == 1) {
                                            float r0 = readNormalizedWavSample(audioBytes, wavSpec, i0, 1);
                                            float r1 = readNormalizedWavSample(audioBytes, wavSpec, i1, 1);
                                            rVal = r0 + (r1 - r0) * frac;
                                        }

                                        short sL = (short) Math.max(-32768, Math.min(32767, Math.round(lVal * 32767.0f)));
                                        short sR = (short) Math.max(-32768, Math.min(32767, Math.round(rVal * 32767.0f)));
                                        pcmChunk[bytePos++] = (byte) (sL & 0xff);
                                        pcmChunk[bytePos++] = (byte) ((sL >> 8) & 0xff);
                                        pcmChunk[bytePos++] = (byte) (sR & 0xff);
                                        pcmChunk[bytePos++] = (byte) ((sR >> 8) & 0xff);
                                    }

                                    if (inBuf != null && bytePos > 0) {
                                        inBuf.clear();
                                        inBuf.put(pcmChunk, 0, bytePos);
                                    }
                                    long ptsUs = Math.round((double) outFrameCursor * 1_000_000.0 / (double) outSampleRate);
                                    aEncRef.queueInputBuffer(inIdx, 0, bytePos, ptsUs, 0);
                                    outFrameCursor += framesToWrite;
                                }
                            }
                        }

                        int outIdx = aEncRef.dequeueOutputBuffer(info, 10_000);
                        if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                            MediaFormat outFmt = aEncRef.getOutputFormat();
                            synchronized (muxerLock) {
                                if (!audioFmtReady[0] && !aborted.get()) {
                                    audioTrackIdx[0] = muxerRef.addTrack(outFmt);
                                    audioFmtReady[0] = true;
                                    if (videoFmtReady[0] && !muxerStarted[0]) {
                                        muxerRef.start();
                                        muxerStarted[0] = true;
                                        muxerLock.notifyAll();
                                    }
                                }
                                while (!muxerStarted[0] && !aborted.get()) {
                                    muxerLock.wait(100);
                                }
                            }
                        } else if (outIdx >= 0) {
                            ByteBuffer outBuf = aEncRef.getOutputBuffer(outIdx);
                            if ((info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) {
                                info.size = 0;
                            }
                            if (outBuf != null && info.size > 0) {
                                synchronized (muxerLock) {
                                    while (!muxerStarted[0] && !aborted.get()) {
                                        muxerLock.wait(100);
                                    }
                                    if (muxerStarted[0] && !aborted.get() && audioTrackIdx[0] >= 0) {
                                        if (lastAudioPtsUs >= 0 && info.presentationTimeUs <= lastAudioPtsUs) {
                                            info.presentationTimeUs = lastAudioPtsUs + 1;
                                        }
                                        lastAudioPtsUs = info.presentationTimeUs;
                                        outBuf.position(info.offset);
                                        outBuf.limit(info.offset + info.size);
                                        muxerRef.writeSampleData(audioTrackIdx[0], outBuf, info);
                                    }
                                }
                            }
                            aEncRef.releaseOutputBuffer(outIdx, false);
                            if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                                outputDone = true;
                            }
                        }
                    }
                } catch (Throwable t) {
                    threadError.compareAndSet(null, t);
                    aborted.set(true);
                    synchronized (muxerLock) {
                        muxerLock.notifyAll();
                    }
                }
            }, "KataKlipAudioEncode");

            audioThread.start();

            // Video EGL14 + GLES20 encoding loop on current background thread
            EGLDisplay eglDisplay = EGL14.EGL_NO_DISPLAY;
            EGLContext eglContext = EGL14.EGL_NO_CONTEXT;
            EGLSurface eglSurface = EGL14.EGL_NO_SURFACE;
            try {
                eglDisplay = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
                if (eglDisplay == EGL14.EGL_NO_DISPLAY) {
                    throw new IllegalStateException("Tidak dapat menginisialisasi EGLDisplay.");
                }
                int[] version = new int[2];
                if (!EGL14.eglInitialize(eglDisplay, version, 0, version, 1)) {
                    throw new IllegalStateException("EGL14.eglInitialize gagal.");
                }

                int[] attribList = {
                    EGL14.EGL_RED_SIZE, 8,
                    EGL14.EGL_GREEN_SIZE, 8,
                    EGL14.EGL_BLUE_SIZE, 8,
                    EGL14.EGL_ALPHA_SIZE, 8,
                    EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
                    0x3142, 1, // EGL_RECORDABLE_ANDROID
                    EGL14.EGL_NONE
                };
                EGLConfig[] configs = new EGLConfig[1];
                int[] numConfigs = new int[1];
                if (!EGL14.eglChooseConfig(eglDisplay, attribList, 0, configs, 0, 1, numConfigs, 0) || numConfigs[0] <= 0) {
                    throw new IllegalStateException("EGL14.eglChooseConfig gagal.");
                }

                int[] ctxAttribs = { EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE };
                eglContext = EGL14.eglCreateContext(eglDisplay, configs[0], EGL14.EGL_NO_CONTEXT, ctxAttribs, 0);
                int[] surfaceAttribs = { EGL14.EGL_NONE };
                eglSurface = EGL14.eglCreateWindowSurface(eglDisplay, configs[0], inputSurface, surfaceAttribs, 0);
                if (!EGL14.eglMakeCurrent(eglDisplay, eglSurface, eglSurface, eglContext)) {
                    throw new IllegalStateException("EGL14.eglMakeCurrent gagal.");
                }

                int vs = loadShader(GLES20.GL_VERTEX_SHADER, VIDEO_VERTEX_SHADER);
                int fs = loadShader(GLES20.GL_FRAGMENT_SHADER, VIDEO_FRAGMENT_SHADER);
                int program = GLES20.glCreateProgram();
                GLES20.glAttachShader(program, vs);
                GLES20.glAttachShader(program, fs);
                GLES20.glLinkProgram(program);

                int aPos = GLES20.glGetAttribLocation(program, "aPosition");
                int aTex = GLES20.glGetAttribLocation(program, "aTexCoord");
                int uTex = GLES20.glGetUniformLocation(program, "uTexture");

                float[] quadPos = { -1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f };
                float[] quadTex = { 0f, 1f, 1f, 1f, 0f, 0f, 1f, 0f };
                FloatBuffer posBuf = ByteBuffer.allocateDirect(quadPos.length * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
                posBuf.put(quadPos).position(0);
                FloatBuffer texBuf = ByteBuffer.allocateDirect(quadTex.length * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
                texBuf.put(quadTex).position(0);

                int[] textures = new int[1];
                GLES20.glGenTextures(1, textures, 0);
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, textures[0]);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
                GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, finalBitmap, 0);

                GLES20.glViewport(0, 0, finalW, finalH);
                GLES20.glUseProgram(program);
                GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, textures[0]);
                GLES20.glUniform1i(uTex, 0);
                GLES20.glEnableVertexAttribArray(aPos);
                GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 0, posBuf);
                GLES20.glEnableVertexAttribArray(aTex);
                GLES20.glVertexAttribPointer(aTex, 2, GLES20.GL_FLOAT, false, 0, texBuf);

                MediaCodec.BufferInfo vInfo = new MediaCodec.BufferInfo();
                long lastVideoPtsUs = -1L;

                for (int frameIdx = 0; frameIdx <= totalVideoFrames && !aborted.get(); frameIdx++) {
                    long ptsUs = (frameIdx < totalVideoFrames)
                        ? Math.round((double) frameIdx * 1_000_000.0 / (double) fps)
                        : exactDurationUs;
                    if (frameIdx == totalVideoFrames && ptsUs <= Math.round((double) (totalVideoFrames - 1) * 1_000_000.0 / (double) fps)) {
                        break;
                    }
                    GLES20.glClearColor(0f, 0f, 0f, 1f);
                    GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
                    GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
                    EGLExt.eglPresentationTimeANDROID(eglDisplay, eglSurface, ptsUs * 1000L);
                    EGL14.eglSwapBuffers(eglDisplay, eglSurface);

                    // Drain available encoded video packets
                    while (!aborted.get()) {
                        int outIdx = vEncRef.dequeueOutputBuffer(vInfo, 0);
                        if (outIdx == MediaCodec.INFO_TRY_AGAIN_LATER) {
                            break;
                        } else if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                            MediaFormat outFmt = vEncRef.getOutputFormat();
                            synchronized (muxerLock) {
                                if (!videoFmtReady[0] && !aborted.get()) {
                                    videoTrackIdx[0] = muxerRef.addTrack(outFmt);
                                    videoFmtReady[0] = true;
                                    if (audioFmtReady[0] && !muxerStarted[0]) {
                                        muxerRef.start();
                                        muxerStarted[0] = true;
                                        muxerLock.notifyAll();
                                    }
                                }
                                while (!muxerStarted[0] && !aborted.get()) {
                                    muxerLock.wait(100);
                                }
                            }
                        } else if (outIdx >= 0) {
                            ByteBuffer outBuf = vEncRef.getOutputBuffer(outIdx);
                            if ((vInfo.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) {
                                vInfo.size = 0;
                            }
                            if (outBuf != null && vInfo.size > 0) {
                                synchronized (muxerLock) {
                                    while (!muxerStarted[0] && !aborted.get()) {
                                        muxerLock.wait(100);
                                    }
                                    if (muxerStarted[0] && !aborted.get() && videoTrackIdx[0] >= 0) {
                                        if (lastVideoPtsUs >= 0 && vInfo.presentationTimeUs <= lastVideoPtsUs) {
                                            vInfo.presentationTimeUs = lastVideoPtsUs + 1;
                                        }
                                        lastVideoPtsUs = vInfo.presentationTimeUs;
                                        outBuf.position(vInfo.offset);
                                        outBuf.limit(vInfo.offset + vInfo.size);
                                        muxerRef.writeSampleData(videoTrackIdx[0], outBuf, vInfo);
                                    }
                                }
                            }
                            vEncRef.releaseOutputBuffer(outIdx, false);
                        }
                    }
                }

                if (!aborted.get()) {
                    vEncRef.signalEndOfInputStream();
                    boolean vDone = false;
                    while (!vDone && !aborted.get()) {
                        int outIdx = vEncRef.dequeueOutputBuffer(vInfo, 10_000);
                        if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                            MediaFormat outFmt = vEncRef.getOutputFormat();
                            synchronized (muxerLock) {
                                if (!videoFmtReady[0] && !aborted.get()) {
                                    videoTrackIdx[0] = muxerRef.addTrack(outFmt);
                                    videoFmtReady[0] = true;
                                    if (audioFmtReady[0] && !muxerStarted[0]) {
                                        muxerRef.start();
                                        muxerStarted[0] = true;
                                        muxerLock.notifyAll();
                                    }
                                }
                                while (!muxerStarted[0] && !aborted.get()) {
                                    muxerLock.wait(100);
                                }
                            }
                        } else if (outIdx >= 0) {
                            ByteBuffer outBuf = vEncRef.getOutputBuffer(outIdx);
                            if ((vInfo.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) {
                                vInfo.size = 0;
                            }
                            if (outBuf != null && vInfo.size > 0) {
                                synchronized (muxerLock) {
                                    while (!muxerStarted[0] && !aborted.get()) {
                                        muxerLock.wait(100);
                                    }
                                    if (muxerStarted[0] && !aborted.get() && videoTrackIdx[0] >= 0) {
                                        if (lastVideoPtsUs >= 0 && vInfo.presentationTimeUs <= lastVideoPtsUs) {
                                            vInfo.presentationTimeUs = lastVideoPtsUs + 1;
                                        }
                                        lastVideoPtsUs = vInfo.presentationTimeUs;
                                        outBuf.position(vInfo.offset);
                                        outBuf.limit(vInfo.offset + vInfo.size);
                                        muxerRef.writeSampleData(videoTrackIdx[0], outBuf, vInfo);
                                    }
                                }
                            }
                            vEncRef.releaseOutputBuffer(outIdx, false);
                            if ((vInfo.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                                vDone = true;
                            }
                        }
                    }
                }
            } catch (Throwable videoErr) {
                aborted.set(true);
                synchronized (muxerLock) {
                    muxerLock.notifyAll();
                }
                if (videoErr instanceof Exception) throw (Exception) videoErr;
                throw new RuntimeException(videoErr);
            } finally {
                if (eglDisplay != EGL14.EGL_NO_DISPLAY) {
                    EGL14.eglMakeCurrent(eglDisplay, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
                    if (eglSurface != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(eglDisplay, eglSurface);
                    if (eglContext != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(eglDisplay, eglContext);
                    EGL14.eglReleaseThread();
                    EGL14.eglTerminate(eglDisplay);
                }
                try { inputSurface.release(); } catch (Exception ignored) {}
                if (aborted.get()) {
                    try { audioThread.join(5000); } catch (InterruptedException ignored) {}
                }
            }

            audioThread.join();
            if (threadError.get() != null) {
                Throwable t = threadError.get();
                if (t instanceof Exception) throw (Exception) t;
                throw new RuntimeException(t);
            }
            if (muxerStarted[0] && !aborted.get()) {
                muxer.stop();
            }

            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(outputFile.getAbsolutePath());
                String durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                if (durStr != null && !durStr.isEmpty()) {
                    return Long.parseLong(durStr);
                }
            } catch (Exception ignored) {
            } finally {
                try { mmr.release(); } catch (Exception ignored) {}
            }
            return Math.round(wavSpec.durationSeconds * 1000.0);
        } finally {
            try {
                if (renderBitmap != null && !renderBitmap.isRecycled()) {
                    renderBitmap.recycle();
                }
            } catch (Exception ignored) {}
            if (videoEncoder != null) {
                try { videoEncoder.stop(); } catch (Exception ignored) {}
                try { videoEncoder.release(); } catch (Exception ignored) {}
            }
            if (audioEncoder != null) {
                try { audioEncoder.stop(); } catch (Exception ignored) {}
                try { audioEncoder.release(); } catch (Exception ignored) {}
            }
            if (muxer != null) {
                try { muxer.release(); } catch (Exception ignored) {}
            }
        }
    }

    private void notifyMicPermissionResult(boolean granted, String status) {
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                final String safeStatus = status != null ? status : (granted ? "granted" : "denied");
                this.bridge.getWebView().post(() -> {
                    this.bridge.getWebView().evaluateJavascript(
                        "if (window.__onAndroidMicPermissionStatus) { window.__onAndroidMicPermissionStatus('" + safeStatus + "'); }"
                        + "if (window.__onAndroidMicPermissionResult) { window.__onAndroidMicPermissionResult(" + (granted ? "true" : "false") + "); }",
                        null
                    );
                });
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private void notifyCameraPermissionResult(boolean granted) {
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().post(() -> {
                    this.bridge.getWebView().evaluateJavascript(
                        "if (window.__onAndroidCameraPermissionResult) { window.__onAndroidCameraPermissionResult(" + (granted ? "true" : "false") + "); }",
                        null
                    );
                });
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == MICROPHONE_PERMISSION_REQUEST_CODE || requestCode == WEBVIEW_AUDIO_PERMISSION_REQUEST_CODE) {
            boolean granted = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            if (!granted && grantResults.length > 0) {
                markMicPermissionAsked();
            }
            String status = computeMicPermissionStatus();
            if (requestCode == WEBVIEW_AUDIO_PERMISSION_REQUEST_CODE && pendingWebViewPermissionRequest != null) {
                final PermissionRequest req = pendingWebViewPermissionRequest;
                pendingWebViewPermissionRequest = null;
                try {
                    if (granted) {
                        req.grant(req.getResources());
                    } else {
                        req.deny();
                    }
                } catch (Exception ignored) {}
            }
            notifyMicPermissionResult(granted, status);
        } else if (requestCode == CAMERA_PERMISSION_REQUEST_CODE) {
            boolean granted = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
            notifyCameraPermissionResult(granted);
        } else if (requestCode == WEBVIEW_MEDIA_PERMISSION_REQUEST_CODE) {
            boolean hasAudio = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            boolean hasCamera = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
            if (pendingWebViewPermissionRequest != null) {
                final PermissionRequest req = pendingWebViewPermissionRequest;
                pendingWebViewPermissionRequest = null;
                try {
                    String[] requested = req.getResources();
                    List<String> grantList = new ArrayList<>();
                    if (requested != null) {
                        for (String r : requested) {
                            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && hasAudio) {
                                grantList.add(r);
                            } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && hasCamera) {
                                grantList.add(r);
                            }
                        }
                    }
                    if (!grantList.isEmpty()) {
                        req.grant(grantList.toArray(new String[0]));
                    } else {
                        req.deny();
                    }
                } catch (Exception ignored) {}
            }
            notifyMicPermissionResult(hasAudio, computeMicPermissionStatus());
            notifyCameraPermissionResult(hasCamera);
        }
    }

    private void collectTreeVideoUris(
        ContentResolver resolver,
        Uri treeUri,
        String parentDocId,
        int depth,
        List<Uri> out
    ) {
        if (depth > 5 || out.size() >= 250 || parentDocId == null) return;
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] projection = new String[]{
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE
        };
        try (Cursor cursor = resolver.query(childrenUri, projection, null, null, null)) {
            if (cursor == null) return;
            while (cursor.moveToNext() && out.size() < 250) {
                String docId = cursor.getString(0);
                String name = cursor.getString(1);
                String mime = cursor.getString(2);
                if (docId == null) continue;
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    collectTreeVideoUris(resolver, treeUri, docId, depth + 1, out);
                    continue;
                }
                String lowerName = name != null ? name.toLowerCase(Locale.ROOT) : "";
                String lowerMime = mime != null ? mime.toLowerCase(Locale.ROOT) : "";
                boolean isVideo = lowerMime.startsWith("video/")
                    || lowerName.endsWith(".mp4")
                    || lowerName.endsWith(".mov")
                    || lowerName.endsWith(".m4v");
                if (isVideo) {
                    out.add(DocumentsContract.buildDocumentUriUsingTree(treeUri, docId));
                }
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FOLDER_CHOOSER_REQUEST_CODE) {
            final ValueCallback<Uri[]> cb = pendingFileChooserCallback;
            pendingFileChooserCallback = null;
            if (cb != null) {
                final Uri treeUri = (resultCode == Activity.RESULT_OK && data != null) ? data.getData() : null;
                if (treeUri != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    try {
                        getContentResolver().takePersistableUriPermission(
                            treeUri,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION
                        );
                    } catch (Exception ignored) {}
                    downloadExecutor.execute(() -> {
                        List<Uri> found = new ArrayList<>();
                        try {
                            String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
                            collectTreeVideoUris(getContentResolver(), treeUri, rootDocId, 0, found);
                        } catch (Exception e) {
                            e.printStackTrace();
                        }
                        final Uri[] resultArr = found.isEmpty() ? null : found.toArray(new Uri[0]);
                        runOnUiThread(() -> {
                            try {
                                if (resultArr == null) {
                                    Toast.makeText(
                                        MainActivity.this,
                                        "Tidak ditemukan file video (.mp4 / .mov) di folder tersebut.",
                                        Toast.LENGTH_SHORT
                                    ).show();
                                }
                                cb.onReceiveValue(resultArr);
                            } catch (Exception ignored) {}
                        });
                    });
                } else {
                    try {
                        cb.onReceiveValue(null);
                    } catch (Exception ignored) {}
                }
            }
            return;
        }
        if (requestCode == FILE_CHOOSER_REQUEST_CODE) {
            ValueCallback<Uri[]> cb = pendingFileChooserCallback;
            pendingFileChooserCallback = null;
            if (cb != null) {
                Uri[] results = null;
                if (resultCode == Activity.RESULT_OK && data != null) {
                    ClipData clipData = data.getClipData();
                    if (clipData != null && clipData.getItemCount() > 0) {
                        int count = clipData.getItemCount();
                        List<Uri> uriList = new ArrayList<>(count);
                        for (int i = 0; i < count; i++) {
                            Uri u = clipData.getItemAt(i).getUri();
                            if (u != null) uriList.add(u);
                        }
                        if (!uriList.isEmpty()) {
                            results = uriList.toArray(new Uri[0]);
                        }
                    } else if (data.getData() != null) {
                        results = new Uri[]{ data.getData() };
                    }
                }
                try {
                    cb.onReceiveValue(results);
                } catch (Exception ignored) {}
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == OVERLAY_PERMISSION_REQUEST_CODE) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                if (Settings.canDrawOverlays(this)) {
                    Toast.makeText(this, "Izin Melayang (SYSTEM_ALERT_WINDOW) berhasil diberikan!", Toast.LENGTH_LONG).show();
                } else {
                    Toast.makeText(this, "Izin diperlukan untuk menampilkan Teleprompter di atas aplikasi lain.", Toast.LENGTH_LONG).show();
                }
            }
        }
    }
}
