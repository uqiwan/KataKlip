package com.manuskrip.affiliatescript;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.ContextThemeWrapper;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.Toast;
import androidx.core.app.NotificationCompat;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;

/**
 * Foreground Service untuk Teleprompter Melayang (Always-on-Top Floating Window).
 * Beroperasi di atas kamera, TikTok, CapCut, dan aplikasi lain dengan UI minimalis,
 * sub-pixel scroll 60fps, WPM font calibration, Zen auto-hide, OLED black mode, dan
 * perlindungan Binder/WakeLock/WebView leak.
 */
public class FloatingPrompterService extends Service {
    public static final String ACTION_STOP_PROMPTER = "com.manuskrip.affiliatescript.STOP_PROMPTER";
    public static final String ACTION_OPEN_APP = "com.manuskrip.affiliatescript.OPEN_APP";
    private static final String CHANNEL_ID = "gagaswara_prompter_channel";
    private static final int NOTIFICATION_ID = 1001;
    private static final String PREFS_NAME = "gagaswara_prompter_prefs";
    private static final String PAYLOAD_CACHE_FILENAME = "floating_prompter_payload.json";

    private WindowManager windowManager;
    private View floatingView;
    private LinearLayout dragStrip;
    private FrameLayout moveHandle;
    private FrameLayout resizeHandle;
    private View resizeDotsIcon;
    private boolean resizeDotsIsLight = false;
    private WindowManager.LayoutParams params;
    private WebView webView;
    private PowerManager.WakeLock wakeLock;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private int minWindowWidth = 240;
    private int minWindowHeight = 260;
    private int lastExpandedWidth = 660;
    private int lastExpandedHeight = 740;
    private int currentPositionState = 0; // 0: Atas, 1: Tengah, 2: Bawah
    private boolean isMinimized = false;

    // Setelan tersimpan yang dipersistensikan
    private float currentSavedSpeed = 3.0f;
    private int currentSavedFontSize = 18;
    private float currentSavedLineHeight = 1.55f;
    private int currentSavedOpacity = 85;
    private String currentSavedThemeId = "dark_pro";
    private String currentSavedPresetId = "classic_clean";
    private String currentSavedTextFormat = "intonation";
    private boolean currentSavedShowVisualCues = true;
    private int currentSavedRotation = 0;
    private boolean currentSavedMirrored = false;
    private boolean currentSavedShowFocusGuide = true;
    private int currentSavedFocusPercent = 12;
    private int currentSavedCountdownSec = 3;
    private String currentSavedReadingWidth = "medium";
    private boolean currentSavedTextGlowEnabled = false;
    private boolean currentSavedOledBlack = false;
    private boolean currentSavedZenAutoHide = true;
    private boolean currentSavedCompactHeader = true;
    private boolean currentSavedWpmCalibrated = true;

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

    private float normalizeSpeed(double value) {
        if (Double.isNaN(value) || Double.isInfinite(value)) {
            return 3.0f;
        }
        double clamped = Math.min(10.0, Math.max(1.0, value));
        return (float) (Math.round(clamped * 2.0) / 2.0);
    }

    private float normalizeLineHeight(double value) {
        if (Double.isNaN(value) || Double.isInfinite(value) || value <= 0.0) {
            return 1.55f;
        }
        double clamped = Math.min(2.50, Math.max(0.90, value));
        return (float) (Math.round(clamped * 100.0) / 100.0);
    }

    private String readPayloadCacheFile(String filePath) {
        if (filePath == null || filePath.trim().isEmpty()) return null;
        File file = new File(filePath);
        if (!file.exists() || !file.isFile()) return null;
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = fis.read(buf)) != -1) {
                baos.write(buf, 0, n);
            }
            return new String(baos.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            e.printStackTrace();
            return null;
        }
    }

    private void cleanupPayloadCacheFile() {
        try {
            File file = new File(getCacheDir(), PAYLOAD_CACHE_FILENAME);
            if (file.exists()) {
                file.delete();
            }
        } catch (Exception ignored) {}
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void savePrompterState() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            SharedPreferences.Editor editor = prefs.edit();
            if (params != null && !isMinimized) {
                editor.putInt("pos_x", params.x);
                editor.putInt("pos_y", params.y);
                editor.putInt("window_width", params.width);
                editor.putInt("window_height", params.height);
            }
            float normalizedSpd = normalizeSpeed(currentSavedSpeed);
            editor.putFloat("speed_f", normalizedSpd);
            editor.putInt("speed", Math.round(normalizedSpd));
            editor.putInt("font_size", currentSavedFontSize);
            editor.putFloat("line_height", normalizeLineHeight(currentSavedLineHeight));
            editor.putInt("opacity", currentSavedOpacity);
            editor.putString("theme_id", normalizeThemeId(currentSavedThemeId));
            editor.putString("preset_id", normalizePresetId(currentSavedPresetId));
            editor.putString("text_format", normalizeTextFormat(currentSavedTextFormat));
            editor.putBoolean("show_visual_cues", currentSavedShowVisualCues);
            editor.putInt("rotation", currentSavedRotation);
            editor.putBoolean("is_mirrored", currentSavedMirrored);
            editor.putBoolean("show_focus_guide", currentSavedShowFocusGuide);
            editor.putInt("focus_percent", currentSavedFocusPercent);
            editor.putInt("countdown_sec", currentSavedCountdownSec);
            editor.putString("reading_width", normalizeReadingWidth(currentSavedReadingWidth));
            editor.putBoolean("text_glow_enabled", currentSavedTextGlowEnabled);
            editor.putBoolean("oled_black", currentSavedOledBlack);
            editor.putBoolean("zen_auto_hide", currentSavedZenAutoHide);
            editor.putBoolean("compact_header", currentSavedCompactHeader);
            editor.putBoolean("wpm_calibrated", currentSavedWpmCalibrated);
            editor.apply();
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP_PROMPTER.equals(intent.getAction())) {
            cleanupPayloadCacheFile();
            stopSelf();
            return START_NOT_STICKY;
        }

        acquireWakeLock();
        startForegroundServiceNotification();

        // 1. Muat setelan terakhir dari SharedPreferences sebagai default prioritas
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean hasSavedSettings = prefs.contains("window_width")
            || prefs.contains("speed")
            || prefs.contains("speed_f")
            || prefs.contains("theme_id")
            || prefs.contains("line_height")
            || prefs.contains("show_visual_cues");

        if (hasSavedSettings) {
            if (prefs.contains("speed_f")) {
                currentSavedSpeed = normalizeSpeed(prefs.getFloat("speed_f", currentSavedSpeed));
            } else {
                currentSavedSpeed = normalizeSpeed(prefs.getInt("speed", Math.round(currentSavedSpeed)));
            }
            currentSavedFontSize = prefs.getInt("font_size", currentSavedFontSize);
            currentSavedLineHeight = normalizeLineHeight(prefs.getFloat("line_height", currentSavedLineHeight));
            currentSavedOpacity = prefs.getInt("opacity", currentSavedOpacity);
            currentSavedThemeId = normalizeThemeId(prefs.getString("theme_id", currentSavedThemeId));
            currentSavedPresetId = normalizePresetId(prefs.getString("preset_id", currentSavedPresetId));
            currentSavedTextFormat = normalizeTextFormat(prefs.getString("text_format", currentSavedTextFormat));
            currentSavedShowVisualCues = prefs.getBoolean("show_visual_cues", currentSavedShowVisualCues);
            currentSavedRotation = prefs.getInt("rotation", currentSavedRotation);
            currentSavedMirrored = prefs.getBoolean("is_mirrored", currentSavedMirrored);
            currentSavedShowFocusGuide = prefs.getBoolean("show_focus_guide", currentSavedShowFocusGuide);
            currentSavedFocusPercent = prefs.getInt("focus_percent", currentSavedFocusPercent);
            currentSavedCountdownSec = prefs.getInt("countdown_sec", currentSavedCountdownSec);
            currentSavedReadingWidth = normalizeReadingWidth(prefs.getString("reading_width", currentSavedReadingWidth));
            currentSavedTextGlowEnabled = prefs.getBoolean("text_glow_enabled", currentSavedTextGlowEnabled);
            currentSavedOledBlack = prefs.getBoolean("oled_black", currentSavedOledBlack);
            currentSavedZenAutoHide = prefs.getBoolean("zen_auto_hide", currentSavedZenAutoHide);
            currentSavedCompactHeader = prefs.getBoolean("compact_header", currentSavedCompactHeader);
            currentSavedWpmCalibrated = prefs.getBoolean("wpm_calibrated", currentSavedWpmCalibrated);
        }

        String scriptText = "Halo kreator! Naskah teleprompter melayang KataKlip siap digunakan...";
        String conceptsJson = "";

        float speed = currentSavedSpeed;
        int fontSize = currentSavedFontSize;
        float lineHeight = currentSavedLineHeight;
        int opacity = currentSavedOpacity;
        String textColor = "#FAFAFA";
        String presetId = currentSavedPresetId;
        String textFormat = currentSavedTextFormat;
        boolean showVisualCues = currentSavedShowVisualCues;
        String themeId = currentSavedThemeId;
        String bgColor = "#09090B";
        String highlightColor = "#818CF8";
        int rotation = currentSavedRotation;
        boolean isMirrored = currentSavedMirrored;
        boolean showFocusGuide = currentSavedShowFocusGuide;
        int focusPercent = currentSavedFocusPercent;
        int countdownSec = currentSavedCountdownSec;
        String readingWidth = currentSavedReadingWidth;
        boolean textGlowEnabled = currentSavedTextGlowEnabled;
        boolean oledBlack = currentSavedOledBlack;
        boolean zenAutoHide = currentSavedZenAutoHide;
        boolean compactHeader = currentSavedCompactHeader;
        boolean wpmCalibrated = currentSavedWpmCalibrated;
        int windowWidth = prefs.getInt("window_width", -1);
        int windowHeight = prefs.getInt("window_height", -1);

        // 2. Terapkan parameter naskah, tema, dan opsi terbaru yang dikirim melalui intent
        if (intent != null) {
            String payloadFilePath = intent.getStringExtra("payloadFilePath");
            if (payloadFilePath != null && !payloadFilePath.trim().isEmpty()) {
                String cachedJson = readPayloadCacheFile(payloadFilePath);
                if (cachedJson != null && !cachedJson.isEmpty()) {
                    try {
                        org.json.JSONObject pObj = new org.json.JSONObject(cachedJson);
                        String pScript = pObj.optString("scriptText", "");
                        String pConcepts = pObj.optString("conceptsJson", "");
                        if (!pScript.isEmpty()) scriptText = pScript;
                        if (!pConcepts.isEmpty()) conceptsJson = pConcepts;
                    } catch (Exception e) {
                        e.printStackTrace();
                    }
                }
            }
            if (intent.hasExtra("scriptText")) {
                String extraScript = intent.getStringExtra("scriptText");
                if (extraScript != null && !extraScript.isEmpty()) {
                    scriptText = extraScript;
                }
            }
            if (intent.hasExtra("conceptsJson")) {
                String extraConcepts = intent.getStringExtra("conceptsJson");
                if (extraConcepts != null && !extraConcepts.isEmpty()) {
                    conceptsJson = extraConcepts;
                }
            }
            if (intent.hasExtra("speedFloat")) {
                speed = normalizeSpeed(intent.getFloatExtra("speedFloat", speed));
            } else if (intent.hasExtra("speed")) {
                speed = normalizeSpeed(intent.getIntExtra("speed", Math.round(speed)));
            }
            if (intent.hasExtra("fontSize")) fontSize = intent.getIntExtra("fontSize", fontSize);
            if (intent.hasExtra("lineHeight")) lineHeight = normalizeLineHeight(intent.getFloatExtra("lineHeight", lineHeight));
            if (intent.hasExtra("opacity")) opacity = intent.getIntExtra("opacity", opacity);
            if (intent.hasExtra("themeId") && intent.getStringExtra("themeId") != null) {
                themeId = normalizeThemeId(intent.getStringExtra("themeId"));
            }
            if (intent.hasExtra("presetId") && intent.getStringExtra("presetId") != null) {
                presetId = normalizePresetId(intent.getStringExtra("presetId"));
            }
            if (intent.hasExtra("textFormat") && intent.getStringExtra("textFormat") != null) {
                textFormat = normalizeTextFormat(intent.getStringExtra("textFormat"));
            }
            if (intent.hasExtra("showVisualCues")) showVisualCues = intent.getBooleanExtra("showVisualCues", showVisualCues);
            if (intent.hasExtra("rotation")) rotation = intent.getIntExtra("rotation", rotation);
            if (intent.hasExtra("isMirrored")) isMirrored = intent.getBooleanExtra("isMirrored", isMirrored);
            if (intent.hasExtra("showFocusGuide")) showFocusGuide = intent.getBooleanExtra("showFocusGuide", showFocusGuide);
            if (intent.hasExtra("focusGuidePercent")) focusPercent = intent.getIntExtra("focusGuidePercent", focusPercent);
            if (intent.hasExtra("countdownSec")) countdownSec = intent.getIntExtra("countdownSec", countdownSec);
            if (intent.hasExtra("readingWidth") && intent.getStringExtra("readingWidth") != null) {
                readingWidth = normalizeReadingWidth(intent.getStringExtra("readingWidth"));
            }
            if (intent.hasExtra("textGlowEnabled")) textGlowEnabled = intent.getBooleanExtra("textGlowEnabled", textGlowEnabled);
            if (intent.hasExtra("oledBlack")) oledBlack = intent.getBooleanExtra("oledBlack", oledBlack);
            if (intent.hasExtra("zenAutoHide")) zenAutoHide = intent.getBooleanExtra("zenAutoHide", zenAutoHide);
            if (intent.hasExtra("compactHeader")) compactHeader = intent.getBooleanExtra("compactHeader", compactHeader);
            if (intent.hasExtra("wpmCalibrated")) wpmCalibrated = intent.getBooleanExtra("wpmCalibrated", wpmCalibrated);

            if (!prefs.contains("window_width") && intent.hasExtra("windowWidth")) {
                windowWidth = intent.getIntExtra("windowWidth", -1);
            }
            if (!prefs.contains("window_height") && intent.hasExtra("windowHeight")) {
                windowHeight = intent.getIntExtra("windowHeight", -1);
            }

            String extraBg = intent.getStringExtra("backgroundColorHex");
            if (extraBg != null && !extraBg.trim().isEmpty()) {
                bgColor = extraBg.trim();
            }
            String extraHighlight = intent.getStringExtra("highlightColorHex");
            if (extraHighlight != null && !extraHighlight.trim().isEmpty()) {
                highlightColor = extraHighlight.trim();
            }
            String extraTextColor = intent.getStringExtra("textColorHex");
            if (extraTextColor != null && !extraTextColor.trim().isEmpty()) {
                textColor = extraTextColor.trim();
            }
        }

        themeId = normalizeThemeId(themeId);
        presetId = normalizePresetId(presetId);
        textFormat = normalizeTextFormat(textFormat);
        lineHeight = normalizeLineHeight(lineHeight);
        readingWidth = normalizeReadingWidth(readingWidth);
        speed = normalizeSpeed(speed);

        currentSavedSpeed = speed;
        currentSavedFontSize = fontSize;
        currentSavedLineHeight = lineHeight;
        currentSavedOpacity = opacity;
        currentSavedThemeId = themeId;
        currentSavedPresetId = presetId;
        currentSavedTextFormat = textFormat;
        currentSavedShowVisualCues = showVisualCues;
        currentSavedRotation = rotation;
        currentSavedMirrored = isMirrored;
        currentSavedShowFocusGuide = showFocusGuide;
        currentSavedFocusPercent = focusPercent;
        currentSavedCountdownSec = countdownSec;
        currentSavedReadingWidth = readingWidth;
        currentSavedTextGlowEnabled = textGlowEnabled;
        currentSavedOledBlack = oledBlack;
        currentSavedZenAutoHide = zenAutoHide;
        currentSavedCompactHeader = compactHeader;
        currentSavedWpmCalibrated = wpmCalibrated;
        savePrompterState();

        final String fScriptText = scriptText;
        final String fConceptsJson = conceptsJson;
        final float fSpeed = speed;
        final int fFontSize = fontSize;
        final float fLineHeight = lineHeight;
        final int fOpacity = opacity;
        final String fColor = textColor;
        final String fPresetId = presetId;
        final String fTextFormat = textFormat;
        final boolean fShowVisualCues = showVisualCues;
        final String fThemeId = themeId;
        final String fBgColor = bgColor;
        final String fHighlightColor = highlightColor;
        final int fRotation = rotation;
        final boolean fMirrored = isMirrored;
        final boolean fShowFocusGuide = showFocusGuide;
        final int fFocusPercent = focusPercent;
        final int fCountdownSec = countdownSec;
        final String fReadingWidth = readingWidth;
        final boolean fTextGlowEnabled = textGlowEnabled;
        final boolean fOledBlack = oledBlack;
        final boolean fZenAutoHide = zenAutoHide;
        final boolean fCompactHeader = compactHeader;
        final boolean fWpmCalibrated = wpmCalibrated;
        final int fW = windowWidth;
        final int fH = windowHeight;

        mainHandler.post(() -> initFloatingWindow(
            fScriptText,
            fConceptsJson,
            fSpeed,
            fFontSize,
            fLineHeight,
            fOpacity,
            fColor,
            fPresetId,
            fTextFormat,
            fShowVisualCues,
            fThemeId,
            fBgColor,
            fHighlightColor,
            fRotation,
            fMirrored,
            fShowFocusGuide,
            fFocusPercent,
            fCountdownSec,
            fReadingWidth,
            fTextGlowEnabled,
            fOledBlack,
            fZenAutoHide,
            fCompactHeader,
            fWpmCalibrated,
            fW,
            fH
        ));

        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        savePrompterState();
        startForegroundServiceNotification();
    }

    private void destroyFloatingOverlay() {
        if (webView != null) {
            try {
                webView.stopLoading();
                webView.removeJavascriptInterface("AndroidPrompterBridge");
                webView.loadUrl("about:blank");
                webView.destroy();
            } catch (Exception ignored) {}
            webView = null;
        }
        if (floatingView != null && windowManager != null) {
            try {
                windowManager.removeView(floatingView);
            } catch (Exception ignored) {}
        }
        floatingView = null;
        dragStrip = null;
        moveHandle = null;
        resizeHandle = null;
        resizeDotsIcon = null;
    }

    @Override
    public void onDestroy() {
        savePrompterState();
        mainHandler.removeCallbacksAndMessages(null);
        releaseWakeLock();
        destroyFloatingOverlay();
        super.onDestroy();
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "KataKlip:FloatingPrompterWakeLock");
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(15 * 60 * 1000L); // 15 menit
            }
        } catch (Exception ignored) {}
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
            wakeLock = null;
        } catch (Exception ignored) {}
    }

    private void startForegroundServiceNotification() {
        createNotificationChannel();

        Intent openAppIntent = new Intent(this, MainActivity.class);
        openAppIntent.setAction(ACTION_OPEN_APP);
        openAppIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pOpenIntent = PendingIntent.getActivity(
            this,
            0,
            openAppIntent,
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0
        );

        Intent stopIntent = new Intent(this, FloatingPrompterService.class);
        stopIntent.setAction(ACTION_STOP_PROMPTER);
        PendingIntent pStopIntent = PendingIntent.getService(
            this,
            1,
            stopIntent,
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Teleprompter Melayang Aktif")
            .setContentText("Menampilkan naskah video di atas kamera")
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setOngoing(true)
            .setContentIntent(pOpenIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Tutup Prompter", pStopIntent)
            .setPriority(NotificationCompat.PRIORITY_LOW);

        Notification notification = builder.build();

        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Layanan Teleprompter Melayang",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Menjaga Teleprompter Melayang tetap aktif di atas kamera");
            channel.setSound(null, null);
            channel.enableVibration(false);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void updateNativeThemeColors(String themeId) {
        updateNativeThemeColors(themeId, currentSavedOledBlack);
    }

    private void updateNativeThemeColors(String themeId, boolean oledBlack) {
        try {
            boolean isLight = "light_clean".equals(normalizeThemeId(themeId));
            if (dragStrip != null) {
                if (isLight) {
                    dragStrip.setBackgroundColor(Color.parseColor("#E6F4F4F5"));
                    if (dragStrip.getChildCount() > 0) {
                        dragStrip.getChildAt(0).setBackgroundColor(Color.parseColor("#4F46E5"));
                    }
                } else {
                    dragStrip.setBackgroundColor(Color.parseColor(oledBlack ? "#EB000000" : "#D918181B"));
                    if (dragStrip.getChildCount() > 0) {
                        dragStrip.getChildAt(0).setBackgroundColor(Color.parseColor("#6366F1"));
                    }
                }
            }
            resizeDotsIsLight = isLight;
            if (resizeDotsIcon != null) {
                resizeDotsIcon.invalidate();
            }
        } catch (Exception ignored) {}
    }

    private void updateOverlayHandlesForRotation(int degrees) {
        try {
            if (moveHandle == null || windowManager == null) return;
            DisplayMetrics dm = new DisplayMetrics();
            windowManager.getDefaultDisplay().getMetrics(dm);
            float d = dm.density > 0 ? dm.density : 2.0f;
            int rot = ((degrees % 360) + 360) % 360;
            int dragStripPx = (int) (14 * d);
            int resizeClearancePx = (int) (26 * d);
            int longEdge = (int) (44 * d);
            int shortEdge = (int) (38 * d);

            FrameLayout.LayoutParams mp;
            if (rot == 90) {
                mp = new FrameLayout.LayoutParams(shortEdge, longEdge);
                mp.gravity = Gravity.TOP | Gravity.START;
                mp.setMargins(0, dragStripPx, 0, 0);
            } else if (rot == 180) {
                mp = new FrameLayout.LayoutParams(longEdge, shortEdge);
                mp.gravity = Gravity.TOP | Gravity.END;
                mp.setMargins(0, dragStripPx, 0, 0);
            } else if (rot == 270) {
                mp = new FrameLayout.LayoutParams(shortEdge, longEdge);
                mp.gravity = Gravity.BOTTOM | Gravity.END;
                mp.setMargins(0, 0, 0, resizeClearancePx);
            } else {
                mp = new FrameLayout.LayoutParams(longEdge, shortEdge);
                mp.gravity = Gravity.BOTTOM | Gravity.START;
                mp.setMargins(0, 0, 0, 0);
            }
            moveHandle.setLayoutParams(mp);
        } catch (Exception ignored) {}
    }

    private void cyclePositionInternal() {
        try {
            if (windowManager == null || floatingView == null || params == null) return;
            DisplayMetrics dm = new DisplayMetrics();
            windowManager.getDefaultDisplay().getMetrics(dm);
            int screenH = dm.heightPixels;
            int screenW = dm.widthPixels;

            currentPositionState = (currentPositionState + 1) % 3;
            if (currentPositionState == 0) { // Posisi Atas
                params.y = (int)(dm.density * 36);
                params.x = Math.max(0, (screenW - params.width) / 2);
            } else if (currentPositionState == 1) { // Posisi Tengah
                params.y = Math.max(0, (screenH - params.height) / 2);
                params.x = Math.max(0, (screenW - params.width) / 2);
            } else { // Posisi Bawah
                params.y = Math.max(0, screenH - params.height - (int)(dm.density * 50));
                params.x = Math.max(0, (screenW - params.width) / 2);
            }
            windowManager.updateViewLayout(floatingView, params);
            savePrompterState();
        } catch (Exception ignored) {}
    }

    private void initFloatingWindow(
        String scriptText,
        String conceptsJson,
        float speed,
        int fontSize,
        float lineHeight,
        int opacity,
        String textColor,
        String presetId,
        String textFormat,
        boolean showVisualCues,
        String themeId,
        String backgroundColorHex,
        String highlightColorHex,
        int rotation,
        boolean isMirrored,
        boolean showFocusGuide,
        int focusPercent,
        int countdownSec,
        String readingWidth,
        boolean textGlowEnabled,
        boolean oledBlack,
        boolean zenAutoHide,
        boolean compactHeader,
        boolean wpmCalibrated,
        int wWidth,
        int wHeight
    ) {
        destroyFloatingOverlay();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            stopSelf();
            return;
        }

        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (windowManager == null) return;

        DisplayMetrics dm = new DisplayMetrics();
        windowManager.getDefaultDisplay().getMetrics(dm);
        int maxW = Math.max(minWindowWidth, dm.widthPixels - 16);
        int maxH = Math.max(minWindowHeight, (int) (dm.heightPixels * 0.90f));

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        int savedW = prefs.getInt("window_width", -1);
        int savedH = prefs.getInt("window_height", -1);
        int savedX = prefs.getInt("pos_x", -1);
        int savedY = prefs.getInt("pos_y", -1);

        int defaultSpaciousW = Math.min(maxW, Math.max((int) (340 * dm.density), (int) (dm.widthPixels * 0.92f)));
        int defaultSpaciousH = Math.min(maxH, Math.max((int) (360 * dm.density), (int) (dm.heightPixels * 0.44f)));
        int resolvedWWidth = (wWidth > 660) ? wWidth : defaultSpaciousW;
        int resolvedWHeight = (wHeight > 720) ? wHeight : defaultSpaciousH;

        int width = (savedW > 0) ? savedW : Math.min(Math.max(minWindowWidth, resolvedWWidth), maxW);
        int height = (savedH > 0) ? savedH : Math.min(Math.max(minWindowHeight, resolvedWHeight), maxH);
        width = Math.min(Math.max(minWindowWidth, width), maxW);
        height = Math.min(Math.max(minWindowHeight, height), maxH);

        lastExpandedWidth = width;
        lastExpandedHeight = height;

        int layoutType;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            layoutType = WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY;
        } else {
            layoutType = WindowManager.LayoutParams.TYPE_PHONE;
        }

        params = new WindowManager.LayoutParams(
            width,
            height,
            layoutType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        );

        params.gravity = Gravity.TOP | Gravity.START;
        int maxX = Math.max(0, dm.widthPixels - width);
        int maxY = Math.max(0, dm.heightPixels - height);
        params.x = (savedX >= 0) ? Math.max(0, Math.min(savedX, maxX)) : maxX / 2;
        params.y = (savedY >= 0) ? Math.max(0, Math.min(savedY, maxY)) : 80;

        // Root Container
        FrameLayout rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.TRANSPARENT);

        // Kontainer Kolom (Drag Strip + WebView)
        LinearLayout columnContainer = new LinearLayout(this);
        columnContainer.setOrientation(LinearLayout.VERTICAL);
        columnContainer.setLayoutParams(new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));
        columnContainer.setBackgroundColor(Color.TRANSPARENT);

        // Native Top Drag Handle Strip (Dapat digeser dengan sentuhan)
        dragStrip = new LinearLayout(this);
        dragStrip.setOrientation(LinearLayout.HORIZONTAL);
        dragStrip.setGravity(Gravity.CENTER);
        dragStrip.setLayoutParams(new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            (int) (14 * dm.density)
        ));
        dragStrip.setBackgroundColor(Color.parseColor("#D918181B"));

        View handlePill = new View(this);
        LinearLayout.LayoutParams pillParams = new LinearLayout.LayoutParams((int) (48 * dm.density), (int) (4 * dm.density));
        handlePill.setLayoutParams(pillParams);
        handlePill.setBackgroundColor(Color.parseColor("#6366F1"));
        dragStrip.addView(handlePill);

        updateNativeThemeColors(themeId, oledBlack);

        // Drag listener pada strip atas
        dragStrip.setOnTouchListener(new View.OnTouchListener() {
            private int initialX;
            private int initialY;
            private float initialTouchX;
            private float initialTouchY;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        initialX = params.x;
                        initialY = params.y;
                        initialTouchX = event.getRawX();
                        initialTouchY = event.getRawY();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        DisplayMetrics curDm = new DisplayMetrics();
                        windowManager.getDefaultDisplay().getMetrics(curDm);
                        params.x = Math.max(0, Math.min(curDm.widthPixels - 40, initialX + (int) (event.getRawX() - initialTouchX)));
                        params.y = Math.max(0, Math.min(curDm.heightPixels - 40, initialY + (int) (event.getRawY() - initialTouchY)));
                        try {
                            windowManager.updateViewLayout(floatingView, params);
                        } catch (Exception ignored) {}
                        return true;
                    case MotionEvent.ACTION_UP:
                        savePrompterState();
                        return true;
                }
                return false;
            }
        });

        // WebView dengan styling presisi web
        try {
            webView = new WebView(new ContextThemeWrapper(this, R.style.AppTheme));
        } catch (Exception e) {
            try {
                webView = new WebView(getApplicationContext());
            } catch (Exception e2) {
                webView = new WebView(this);
            }
        }

        LinearLayout.LayoutParams webParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            0,
            1.0f
        );
        webView.setLayoutParams(webParams);
        webView.setBackgroundColor(Color.TRANSPARENT);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setSupportZoom(false);
        ws.setDefaultTextEncodingName("UTF-8");

        webView.addJavascriptInterface(new PrompterBridge(), "AndroidPrompterBridge");

        String fullHtml = buildFloatingHtml(
            scriptText,
            conceptsJson,
            speed,
            fontSize,
            lineHeight,
            opacity,
            textColor,
            presetId,
            textFormat,
            showVisualCues,
            themeId,
            backgroundColorHex,
            highlightColorHex,
            rotation,
            isMirrored,
            showFocusGuide,
            focusPercent,
            countdownSec,
            readingWidth,
            textGlowEnabled,
            oledBlack,
            zenAutoHide,
            compactHeader,
            wpmCalibrated
        );

        webView.loadDataWithBaseURL("https://gagaswara.local", fullHtml, "text/html", "UTF-8", null);

        columnContainer.addView(dragStrip);
        columnContainer.addView(webView);
        rootLayout.addView(columnContainer);

        // Native Move Handle mengikuti posisi tombol Geser pada rotasi 0°, 90°, 180°, 270°
        moveHandle = new FrameLayout(this);
        moveHandle.setBackgroundColor(Color.TRANSPARENT);
        updateOverlayHandlesForRotation(rotation);

        moveHandle.setOnTouchListener(new View.OnTouchListener() {
            private int initialX;
            private int initialY;
            private float initialTouchX;
            private float initialTouchY;
            private float maxMove;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        initialX = params.x;
                        initialY = params.y;
                        initialTouchX = event.getRawX();
                        initialTouchY = event.getRawY();
                        maxMove = 0;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = event.getRawX() - initialTouchX;
                        float dy = event.getRawY() - initialTouchY;
                        float dist = (float) Math.hypot(dx, dy);
                        if (dist > maxMove) maxMove = dist;

                        DisplayMetrics curDm = new DisplayMetrics();
                        windowManager.getDefaultDisplay().getMetrics(curDm);
                        int maxScrW = curDm.widthPixels;
                        int maxScrH = curDm.heightPixels;

                        params.x = Math.max(0, Math.min(maxScrW - 40, initialX + (int) dx));
                        params.y = Math.max(0, Math.min(maxScrH - 40, initialY + (int) dy));
                        try {
                            windowManager.updateViewLayout(floatingView, params);
                        } catch (Exception ignored) {}
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (maxMove < (10 * dm.density)) {
                            // Ketukan singkat: siklus posisi (Atas -> Tengah -> Bawah)
                            cyclePositionInternal();
                        } else {
                            savePrompterState();
                        }
                        return true;
                }
                return false;
            }
        });
        rootLayout.addView(moveHandle);

        // Native Resize Handle di Sudut Kanan Bawah (Area sentuh presisi 24dp)
        resizeHandle = new FrameLayout(this);
        int resizePx = (int) (24 * dm.density);
        FrameLayout.LayoutParams resizeParams = new FrameLayout.LayoutParams(resizePx, resizePx);
        resizeParams.gravity = Gravity.BOTTOM | Gravity.END;
        resizeHandle.setLayoutParams(resizeParams);
        resizeHandle.setBackgroundColor(Color.TRANSPARENT);

        View dotsIcon = new View(this) {
            private final Paint dotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

            @Override
            protected void onDraw(Canvas canvas) {
                super.onDraw(canvas);
                float w = getWidth();
                float h = getHeight();
                if (w <= 0 || h <= 0) return;
                dotPaint.setStyle(Paint.Style.FILL);
                dotPaint.setColor(resizeDotsIsLight
                    ? Color.argb(150, 113, 113, 122)
                    : Color.argb(155, 161, 161, 170));
                float r = Math.min(w, h) * (0.8f / 6.0f);
                float[][] pts = {
                    {5f, 5f}, {3f, 5f}, {5f, 3f},
                    {1f, 5f}, {3f, 3f}, {5f, 1f}
                };
                for (float[] pt : pts) {
                    canvas.drawCircle(w * (pt[0] / 6.0f), h * (pt[1] / 6.0f), r, dotPaint);
                }
            }
        };
        int iconPx = (int) (14 * dm.density);
        FrameLayout.LayoutParams iconParams = new FrameLayout.LayoutParams(iconPx, iconPx);
        iconParams.gravity = Gravity.BOTTOM | Gravity.END;
        iconParams.setMargins(0, 0, (int) (4 * dm.density), (int) (4 * dm.density));
        dotsIcon.setLayoutParams(iconParams);
        resizeDotsIcon = dotsIcon;
        resizeHandle.addView(dotsIcon);
        updateNativeThemeColors(themeId, oledBlack);

        resizeHandle.setOnTouchListener(new View.OnTouchListener() {
            private int initialW;
            private int initialH;
            private float touchStartX;
            private float touchStartY;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        initialW = params.width;
                        initialH = params.height;
                        touchStartX = event.getRawX();
                        touchStartY = event.getRawY();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        int deltaW = (int) (event.getRawX() - touchStartX);
                        int deltaH = (int) (event.getRawY() - touchStartY);

                        DisplayMetrics currentMetrics = new DisplayMetrics();
                        windowManager.getDefaultDisplay().getMetrics(currentMetrics);
                        int screenMaxW = Math.max(minWindowWidth, currentMetrics.widthPixels - 16);
                        int screenMaxH = Math.max(minWindowHeight, (int) (currentMetrics.heightPixels * 0.92f));

                        params.width = Math.min(Math.max(minWindowWidth, initialW + deltaW), screenMaxW);
                        params.height = Math.min(Math.max(minWindowHeight, initialH + deltaH), screenMaxH);
                        lastExpandedWidth = params.width;
                        lastExpandedHeight = params.height;
                        try {
                            windowManager.updateViewLayout(floatingView, params);
                        } catch (Exception ignored) {}
                        return true;
                    case MotionEvent.ACTION_UP:
                        savePrompterState();
                        return true;
                }
                return false;
            }
        });

        rootLayout.addView(resizeHandle);

        floatingView = rootLayout;
        try {
            windowManager.addView(floatingView, params);
        } catch (Throwable e) {
            e.printStackTrace();
            destroyFloatingOverlay();
        }
    }

    /**
     * JavaScript Bridge yang dipanggil dari tampilan HTML prompter.
     */
    public class PrompterBridge {
        @JavascriptInterface
        public void closePrompter() {
            mainHandler.post(() -> {
                savePrompterState();
                cleanupPayloadCacheFile();
                stopSelf();
            });
        }

        @JavascriptInterface
        public void setMinimized(boolean minimized) {
            mainHandler.post(() -> {
                try {
                    if (windowManager == null || floatingView == null || params == null) return;
                    isMinimized = minimized;
                    DisplayMetrics dm = new DisplayMetrics();
                    windowManager.getDefaultDisplay().getMetrics(dm);

                    if (minimized) {
                        lastExpandedWidth = params.width;
                        lastExpandedHeight = params.height;
                        int pillW = Math.min((int)(dm.density * 290), dm.widthPixels - 24);
                        int pillH = (int)(dm.density * 48);
                        params.width = pillW;
                        params.height = pillH;
                        if (dragStrip != null) dragStrip.setVisibility(View.GONE);
                        if (moveHandle != null) moveHandle.setVisibility(View.GONE);
                        if (resizeHandle != null) resizeHandle.setVisibility(View.GONE);
                    } else {
                        params.width = lastExpandedWidth > 0 ? lastExpandedWidth : 660;
                        params.height = lastExpandedHeight > 0 ? lastExpandedHeight : 740;
                        if (dragStrip != null) dragStrip.setVisibility(View.VISIBLE);
                        if (moveHandle != null) moveHandle.setVisibility(View.VISIBLE);
                        if (resizeHandle != null) resizeHandle.setVisibility(View.VISIBLE);
                    }
                    windowManager.updateViewLayout(floatingView, params);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void cyclePosition() {
            mainHandler.post(() -> cyclePositionInternal());
        }

        @JavascriptInterface
        public void moveDelta(int dx, int dy) {
            mainHandler.post(() -> {
                try {
                    if (windowManager == null || floatingView == null || params == null) return;
                    DisplayMetrics dm = new DisplayMetrics();
                    windowManager.getDefaultDisplay().getMetrics(dm);
                    int screenW = dm.widthPixels;
                    int screenH = dm.heightPixels;

                    params.x = Math.max(0, Math.min(screenW - 50, params.x + dx));
                    params.y = Math.max(0, Math.min(screenH - 50, params.y + dy));
                    windowManager.updateViewLayout(floatingView, params);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void saveCurrentPosition() {
            mainHandler.post(() -> savePrompterState());
        }

        @JavascriptInterface
        public void setPrompterRotation(int degrees) {
            mainHandler.post(() -> {
                try {
                    if (windowManager == null || floatingView == null || params == null) return;
                    currentSavedRotation = ((degrees % 360) + 360) % 360;
                    DisplayMetrics dm = new DisplayMetrics();
                    windowManager.getDefaultDisplay().getMetrics(dm);
                    int screenW = dm.widthPixels;
                    int screenH = dm.heightPixels;

                    params.width = Math.min(Math.max(minWindowWidth, params.width), screenW - 16);
                    params.height = Math.min(Math.max(minWindowHeight, params.height), (int)(screenH * 0.90f));
                    lastExpandedWidth = params.width;
                    lastExpandedHeight = params.height;

                    if (params.x + params.width > screenW) {
                        params.x = Math.max(0, screenW - params.width - 8);
                    }
                    if (params.y + params.height > screenH) {
                        params.y = Math.max(0, screenH - params.height - 8);
                    }

                    updateOverlayHandlesForRotation(currentSavedRotation);
                    windowManager.updateViewLayout(floatingView, params);
                    savePrompterState();
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void saveTheme(String themeId, String bgRgb, String highlightColor) {
            mainHandler.post(() -> {
                try {
                    currentSavedThemeId = normalizeThemeId(themeId);
                    updateNativeThemeColors(currentSavedThemeId, currentSavedOledBlack);
                    savePrompterState();
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void savePrompterSettingsJson(String configJson) {
            if (configJson == null || configJson.trim().isEmpty()) return;
            mainHandler.post(() -> {
                try {
                    org.json.JSONObject obj = new org.json.JSONObject(configJson);
                    if (obj.has("speed")) currentSavedSpeed = normalizeSpeed(obj.optDouble("speed", currentSavedSpeed));
                    if (obj.has("fontSize")) currentSavedFontSize = Math.max(7, Math.min(48, obj.optInt("fontSize", currentSavedFontSize)));
                    if (obj.has("lineHeight")) currentSavedLineHeight = normalizeLineHeight(obj.optDouble("lineHeight", currentSavedLineHeight));
                    if (obj.has("opacity")) currentSavedOpacity = Math.max(10, Math.min(100, obj.optInt("opacity", currentSavedOpacity)));
                    if (obj.has("themeId")) currentSavedThemeId = normalizeThemeId(obj.optString("themeId", currentSavedThemeId));
                    if (obj.has("presetId")) currentSavedPresetId = normalizePresetId(obj.optString("presetId", currentSavedPresetId));
                    if (obj.has("textFormat")) currentSavedTextFormat = normalizeTextFormat(obj.optString("textFormat", currentSavedTextFormat));
                    if (obj.has("showVisualCues")) currentSavedShowVisualCues = obj.optBoolean("showVisualCues", currentSavedShowVisualCues);
                    if (obj.has("rotation")) currentSavedRotation = ((obj.optInt("rotation", currentSavedRotation) % 360) + 360) % 360;
                    if (obj.has("isMirrored")) currentSavedMirrored = obj.optBoolean("isMirrored", currentSavedMirrored);
                    if (obj.has("showFocusGuide")) currentSavedShowFocusGuide = obj.optBoolean("showFocusGuide", currentSavedShowFocusGuide);
                    if (obj.has("focusPercent")) currentSavedFocusPercent = Math.max(5, Math.min(75, obj.optInt("focusPercent", currentSavedFocusPercent)));
                    if (obj.has("countdownSec")) currentSavedCountdownSec = Math.max(0, Math.min(10, obj.optInt("countdownSec", currentSavedCountdownSec)));
                    if (obj.has("readingWidth")) currentSavedReadingWidth = normalizeReadingWidth(obj.optString("readingWidth", currentSavedReadingWidth));
                    if (obj.has("textGlowEnabled")) currentSavedTextGlowEnabled = obj.optBoolean("textGlowEnabled", currentSavedTextGlowEnabled);
                    if (obj.has("oledBlack")) currentSavedOledBlack = obj.optBoolean("oledBlack", currentSavedOledBlack);
                    if (obj.has("zenAutoHide")) currentSavedZenAutoHide = obj.optBoolean("zenAutoHide", currentSavedZenAutoHide);
                    if (obj.has("compactHeader")) currentSavedCompactHeader = obj.optBoolean("compactHeader", currentSavedCompactHeader);
                    if (obj.has("wpmCalibrated")) currentSavedWpmCalibrated = obj.optBoolean("wpmCalibrated", currentSavedWpmCalibrated);

                    updateNativeThemeColors(currentSavedThemeId, currentSavedOledBlack);
                    updateOverlayHandlesForRotation(currentSavedRotation);
                    savePrompterState();
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void savePrompterSettings(
            int speed,
            int fontSize,
            int opacity,
            String themeId,
            String presetId,
            String textFormat,
            int rotation,
            boolean isMirrored,
            boolean showFocusGuide,
            int focusPercent,
            int countdownSec
        ) {
            savePrompterSettings(
                speed,
                fontSize,
                opacity,
                themeId,
                presetId,
                textFormat,
                rotation,
                isMirrored,
                showFocusGuide,
                focusPercent,
                countdownSec,
                currentSavedLineHeight,
                currentSavedShowVisualCues
            );
        }

        @JavascriptInterface
        public void savePrompterSettings(
            int speed,
            int fontSize,
            int opacity,
            String themeId,
            String presetId,
            String textFormat,
            int rotation,
            boolean isMirrored,
            boolean showFocusGuide,
            int focusPercent,
            int countdownSec,
            double lineHeight,
            boolean showVisualCues
        ) {
            mainHandler.post(() -> {
                try {
                    currentSavedSpeed = normalizeSpeed(speed);
                    currentSavedFontSize = fontSize;
                    currentSavedLineHeight = normalizeLineHeight(lineHeight);
                    currentSavedOpacity = opacity;
                    currentSavedThemeId = normalizeThemeId(themeId);
                    currentSavedPresetId = normalizePresetId(presetId);
                    currentSavedTextFormat = normalizeTextFormat(textFormat);
                    currentSavedShowVisualCues = showVisualCues;
                    currentSavedRotation = ((rotation % 360) + 360) % 360;
                    currentSavedMirrored = isMirrored;
                    currentSavedShowFocusGuide = showFocusGuide;
                    currentSavedFocusPercent = focusPercent;
                    currentSavedCountdownSec = countdownSec;
                    updateNativeThemeColors(currentSavedThemeId, currentSavedOledBlack);
                    updateOverlayHandlesForRotation(currentSavedRotation);
                    savePrompterState();
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void openFullApp() {
            mainHandler.post(() -> {
                try {
                    savePrompterState();
                    cleanupPayloadCacheFile();
                    Intent launchIntent = new Intent(FloatingPrompterService.this, MainActivity.class);
                    launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    launchIntent.putExtra("open_full_prompter", true);
                    startActivity(launchIntent);
                    stopSelf();
                } catch (Exception e) {
                    e.printStackTrace();
                }
            });
        }

        @JavascriptInterface
        public boolean copyToClipboard(String text, String toastMsg) {
            if (text == null || text.trim().isEmpty()) return false;
            try {
                ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (clipboard != null) {
                    ClipData clip = ClipData.newPlainText("Petunjuk Visual Teleprompter", text.trim());
                    clipboard.setPrimaryClip(clip);
                    if (toastMsg != null && !toastMsg.trim().isEmpty()) {
                        final String notice = toastMsg.trim();
                        mainHandler.post(() -> Toast.makeText(getApplicationContext(), notice, Toast.LENGTH_SHORT).show());
                    }
                    return true;
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
            return false;
        }

        @JavascriptInterface
        public boolean copyToClipboard(String text) {
            return copyToClipboard(text, "Teks berhasil disalin!");
        }

        @JavascriptInterface
        public void showToast(String msg) {
            mainHandler.post(() -> Toast.makeText(getApplicationContext(), msg, Toast.LENGTH_SHORT).show());
        }
    }

    private String escapeJson(String text) {
        if (text == null) return "";
        return text.replace("\\", "\\\\")
                   .replace("\"", "\\\"")
                   .replace("\n", "\\n")
                   .replace("\r", "\\r")
                   .replace("\t", "\\t");
    }

    /**
     * Membangun HTML Teleprompter Melayang dengan desain identik dengan komponen React (FloatingTeleprompter.tsx).
     */
    private String buildFloatingHtml(
        String scriptText,
        String conceptsJson,
        float speed,
        int fontSize,
        float lineHeight,
        int opacity,
        String textColor,
        String presetId,
        String textFormat,
        boolean showVisualCues,
        String themeId,
        String backgroundColorHex,
        String highlightColorHex,
        int rotation,
        boolean isMirrored,
        boolean showFocusGuide,
        int focusPercent,
        int countdownSec,
        String readingWidth,
        boolean textGlowEnabled,
        boolean oledBlack,
        boolean zenAutoHide,
        boolean compactHeader,
        boolean wpmCalibrated
    ) {
        String scriptJson = escapeJson(scriptText);
        String safePresetId = normalizePresetId(presetId);
        String safeTextFormat = normalizeTextFormat(textFormat);
        float safeSpeed = normalizeSpeed(speed);
        String formattedSpeed = String.format(java.util.Locale.US, "%.1f", safeSpeed);
        float safeLineHeight = normalizeLineHeight(lineHeight);
        String formattedLineHeight = String.format(java.util.Locale.US, "%.2f", safeLineHeight);
        String safeReadingWidth = normalizeReadingWidth(readingWidth);
        String conceptsJsonEscaped = (conceptsJson != null && !conceptsJson.isEmpty()) ? escapeJson(conceptsJson) : "";

        String safeThemeId = normalizeThemeId(themeId);
        boolean isLightInitial = "light_clean".equals(safeThemeId);
        String resolvedBgRgb = (!isLightInitial && oledBlack) ? "0, 0, 0" : "9, 9, 11";
        String resolvedText = (!isLightInitial && oledBlack) ? "#FFFFFF" : "#FAFAFA";
        String resolvedHighlight = "#818CF8";
        String resolvedFocusColor = "#6366F1";

        String resolvedCardBg = (!isLightInitial && oledBlack) ? "rgba(24, 24, 27, 0.72)" : "rgba(63, 63, 70, 0.36)";
        String resolvedCardBorder = "rgba(255, 255, 255, 0.10)";
        String resolvedCardText = "#FAFAFA";
        String resolvedCardKicker = "#818CF8";
        String resolvedBadgeBg = "#27272A";
        String resolvedBadgeText = "#E4E4E7";
        String resolvedBadgeBorder = "rgba(255, 255, 255, 0.12)";
        String resolvedDockBg = (!isLightInitial && oledBlack) ? "rgba(0, 0, 0, 0.94)" : "rgba(9, 9, 11, 0.96)";
        String resolvedDockBorder = "rgba(255, 255, 255, 0.08)";
        String resolvedBtnBg = "#18181B";
        String resolvedBtnText = "#E4E4E7";

        if (isLightInitial) {
            resolvedBgRgb = "255, 255, 255";
            resolvedText = "#18181B";
            resolvedHighlight = "#4F46E5";
            resolvedFocusColor = "#4F46E5";
            resolvedCardBg = "rgba(228, 228, 231, 0.45)";
            resolvedCardBorder = "rgba(24, 24, 27, 0.09)";
            resolvedCardText = "#18181B";
            resolvedCardKicker = "#4F46E5";
            resolvedBadgeBg = "#FFFFFF";
            resolvedBadgeText = "#3F3F46";
            resolvedBadgeBorder = "rgba(24, 24, 27, 0.11)";
            resolvedDockBg = "rgba(244, 244, 245, 0.96)";
            resolvedDockBorder = "rgba(24, 24, 27, 0.08)";
            resolvedBtnBg = "#FFFFFF";
            resolvedBtnText = "#27272A";
        }

        if (highlightColorHex != null && !highlightColorHex.isEmpty() && !isLightInitial) {
            resolvedHighlight = highlightColorHex;
        }
        if (textColor != null && !textColor.isEmpty() && !"#FFFFFF".equals(textColor) && !"#FAFAFA".equals(textColor) && !isLightInitial) {
            resolvedText = textColor;
        }

        StringBuilder sb = new StringBuilder(180000);
        sb.append(
            "<!DOCTYPE html>\n" +
            "<html>\n" +
            "<head>\n" +
            "  <meta charset=\"UTF-8\" />\n" +
            "  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no\" />\n" +
            "  <style>\n" +
            "    :root {\n" +
            "      --dock-btn-size: 30px;\n" +
            "      --dock-icon-size: 14px;\n" +
            "      --dock-hero-width: 34px;\n" +
            "      --dock-inner-gap: 5px;\n" +
            "      --dock-group-gap: 28px;\n" +
            "      --dock-radius: 10px;\n" +
            "      --highlight-glow: none;\n" +
            "      --accent: #6366F1;\n" +
            "      --accent-hover: #4F46E5;\n" +
            "      --accent-text: #818CF8;\n" +
            "      --accent-soft: rgba(99, 102, 241, 0.16);\n" +
            "      --accent-border: rgba(129, 140, 248, 0.28);\n" +
            "      --app-border: rgba(255, 255, 255, 0.12);\n" +
            "      --focus-color: #6366F1;\n" +
            "      --divider-line: rgba(255, 255, 255, 0.14);\n" +
            "      --overlay-bg: rgba(9, 9, 11, 0.88);\n" +
            "      --overlay-sub: #D4D4D8;\n" +
            "      --dock-bg: " + resolvedDockBg + ";\n" +
            "      --dock-border: " + resolvedDockBorder + ";\n" +
            "      --dock-btn-bg: " + resolvedBtnBg + ";\n" +
            "      --dock-btn-border: rgba(255, 255, 255, 0.12);\n" +
            "      --dock-btn-text: " + resolvedBtnText + ";\n" +
            "      --panel-bg: rgba(24, 24, 27, 0.96);\n" +
            "      --panel-border: rgba(255, 255, 255, 0.14);\n" +
            "      --panel-text: #F4F4F5;\n" +
            "      --panel-muted: #A1A1AA;\n" +
            "      --section-bg: rgba(9, 9, 11, 0.72);\n" +
            "      --section-border: rgba(255, 255, 255, 0.08);\n" +
            "      --control-bg: #18181B;\n" +
            "      --control-border: rgba(255, 255, 255, 0.10);\n" +
            "      --control-text: #D4D4D8;\n" +
            "      --pill-bg: rgba(9, 9, 11, 0.95);\n" +
            "      --pill-border: rgba(255, 255, 255, 0.12);\n" +
            "      --pill-title: #FAFAFA;\n" +
            "      --pill-btn-bg: #27272A;\n" +
            "      --pill-btn-text: #E4E4E7;\n" +
            "    }\n" +
            "    body.theme-light {\n" +
            "      --highlight-glow: none;\n" +
            "      --accent: #4F46E5;\n" +
            "      --accent-hover: #4338CA;\n" +
            "      --accent-text: #4F46E5;\n" +
            "      --accent-soft: rgba(79, 70, 229, 0.12);\n" +
            "      --accent-border: rgba(79, 70, 229, 0.25);\n" +
            "      --app-border: rgba(24, 24, 27, 0.12);\n" +
            "      --focus-color: #4F46E5;\n" +
            "      --divider-line: rgba(24, 24, 27, 0.12);\n" +
            "      --overlay-bg: rgba(255, 255, 255, 0.92);\n" +
            "      --overlay-sub: #52525B;\n" +
            "      --dock-bg: rgba(244, 244, 245, 0.96);\n" +
            "      --dock-border: rgba(24, 24, 27, 0.08);\n" +
            "      --dock-btn-bg: #FFFFFF;\n" +
            "      --dock-btn-border: rgba(24, 24, 27, 0.12);\n" +
            "      --dock-btn-text: #27272A;\n" +
            "      --panel-bg: rgba(255, 255, 255, 0.96);\n" +
            "      --panel-border: rgba(24, 24, 27, 0.12);\n" +
            "      --panel-text: #18181B;\n" +
            "      --panel-muted: #71717A;\n" +
            "      --section-bg: #F4F4F5;\n" +
            "      --section-border: rgba(24, 24, 27, 0.08);\n" +
            "      --control-bg: #FFFFFF;\n" +
            "      --control-border: rgba(24, 24, 27, 0.10);\n" +
            "      --control-text: #3F3F46;\n" +
            "      --pill-bg: rgba(255, 255, 255, 0.96);\n" +
            "      --pill-border: rgba(24, 24, 27, 0.10);\n" +
            "      --pill-title: #18181B;\n" +
            "      --pill-btn-bg: #F4F4F5;\n" +
            "      --pill-btn-text: #27272A;\n" +
            "    }\n" +
            "    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; user-select: none; margin: 0; padding: 0; }\n" +
            "    html, body {\n" +
            "      width: 100%; height: 100%; background: transparent; overflow: hidden;\n" +
            "      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;\n"
        );
        sb.append(
            "    }\n" +
            "    #app-container {\n" +
            "      position: absolute; left: 50%; top: 50%;\n" +
            "      width: 100%; height: 100%; display: flex; flex-direction: column;\n" +
            "      border-radius: 18px; border: 1px solid var(--app-border);\n" +
            "      box-shadow: 0 20px 45px rgba(0,0,0,0.45);\n" +
            "      overflow: hidden;\n" +
            "      background-color: rgba(" + resolvedBgRgb + ", " + (opacity / 100.0) + ");\n" +
            "      transition: background-color 0.15s ease, border-color 0.15s ease;\n" +
            "      transform: translate(-50%, -50%); transform-origin: center center;\n" +
            "    }\n" +
            "    #content-area {\n" +
            "      flex: 1; position: relative; overflow: hidden; cursor: pointer; touch-action: pan-y;\n" +
            "    }\n" +
            "    #focus-guide {\n" +
            "      position: absolute; left: 0; right: 0; z-index: 20; transform: translateY(-50%);\n" +
            "      display: flex; align-items: center; justify-content: space-between;\n" +
            "      padding: 0 10px; pointer-events: none;\n" +
            "    }\n" +
            "    #focus-line {\n" +
            "      flex: 1; height: 2px;\n" +
            "      background: var(--focus-color);\n" +
            "      opacity: 0.72;\n" +
            "    }\n" +
            "    #focus-badge {\n" +
            "      display: none; font-size: 10px; font-weight: bold; color: var(--accent-text); font-family: monospace;\n" +
            "      padding-left: 8px;\n" +
            "    }\n" +
            "    #scroll-container {\n" +
            "      width: 100%; height: 100%; overflow-y: scroll; padding: 14px 12px 24px 12px;\n" +
            "      position: relative; scrollbar-width: none; overscroll-behavior: contain;\n" +
            "      -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 7%, #000 90%, transparent 100%);\n" +
            "      mask-image: linear-gradient(to bottom, transparent 0%, #000 7%, #000 90%, transparent 100%);\n" +
            "    }\n" +
            "    #scroll-container::-webkit-scrollbar { display: none; }\n" +
            "    #script-content {\n" +
            "      transition: transform 0.2s ease; width: 100%;\n" +
            "    }\n" +
            "    #script-gpu-layer {\n" +
            "      width: 100%; will-change: transform;\n" +
            "    }\n" +
            "    #script-inner {\n" +
            "      width: 100%; margin: 0 auto;\n" +
            "    }\n" +
            "    .concept-header {\n" +
            "      display: flex; flex-direction: column; gap: 5px;\n" +
            "      padding: 10px 12px; border-radius: 12px; margin: 12px 0 10px 0;\n" +
            "      background: " + resolvedCardBg + "; border: 1px solid " + resolvedCardBorder + ";\n" +
            "    }\n" +
            "    .concept-header.compact {\n" +
            "      flex-direction: row; align-items: center; justify-content: space-between;\n" +
            "      padding: 6px 10px; margin: 8px 0 10px 0; border-radius: 10px; gap: 8px;\n" +
            "    }\n" +
            "    .concept-compact-left {\n" +
            "      display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1;\n" +
            "    }\n" +
            "    .concept-compact-title {\n" +
            "      font-size: 11px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;\n" +
            "    }\n" +
            "    .concept-top-row {\n" +
            "      display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%;\n" +
            "    }\n" +
            "    .concept-line-1 {\n" +
            "      font-size: 11px; font-weight: 900; letter-spacing: 0.04em; flex-shrink: 0;\n" +
            "      line-height: 1.25; color: " + resolvedCardKicker + ";\n" +
            "    }\n" +
            "    .concept-line-2 {\n" +
            "      width: 100%; font-size: 13px; font-weight: 900; letter-spacing: -0.01em;\n" +
            "      line-height: 1.35; word-break: break-word; text-transform: uppercase;\n" +
            "    }\n" +
            "    .duration-badge {\n" +
            "      font-size: 10px; font-weight: 600; color: var(--panel-muted);\n" +
            "      flex-shrink: 0; white-space: nowrap; font-family: monospace;\n" +
            "    }\n" +
            "    .concept-divider-line {\n" +
            "      width: 100%; border-top: 1.5px dashed var(--divider-line);\n" +
            "    }\n" +
            "    .concept-scroll-pause-gap {\n" +
            "      width: 100%; height: 140px; pointer-events: none;\n" +
            "    }\n"
        );
        sb.append(
            "    .prompter-line {\n" +
            "      margin-bottom: 16px; transition: opacity 0.2s ease, background-color 0.2s ease, border-color 0.2s ease; color: " + resolvedText + ";\n" +
            "    }\n" +
            "    .prompter-line.script-card-item {\n" +
            "      padding: 11px 13px; border-radius: 12px; margin-bottom: 14px;\n" +
            "      border: 1px solid var(--section-border); background: var(--section-bg);\n" +
            "    }\n" +
            "    .script-card-idx {\n" +
            "      font-size: 9px; font-weight: 800; font-family: monospace; letter-spacing: 0.08em;\n" +
            "      text-transform: uppercase; margin-bottom: 4px; opacity: 0.85;\n" +
            "    }\n" +
            "    .focus-track-item {\n" +
            "      padding: 9px 12px; border-radius: 11px; border: 1px solid transparent;\n" +
            "      margin-bottom: 10px; opacity: 0.38;\n" +
            "      transition: opacity 0.2s ease, background-color 0.2s ease, border-color 0.2s ease;\n" +
            "    }\n" +
            "    .focus-track-item.focus-active {\n" +
            "      opacity: 1 !important; border-color: var(--accent-border) !important;\n" +
            "      background: var(--accent-soft) !important;\n" +
            "    }\n" +
            "    .highlight-word {\n" +
            "      font-weight: 900; letter-spacing: 0.015em; color: " + resolvedHighlight + ";\n" +
            "    }\n" +
            "    .pause-short {\n" +
            "      color: " + resolvedHighlight + "; font-weight: bold; margin: 0 3px; opacity: 0.85; user-select: none;\n" +
            "    }\n" +
            "    .pause-long {\n" +
            "      color: " + resolvedHighlight + "; font-weight: 900; margin: 0 4px; opacity: 0.92; user-select: none;\n" +
            "    }\n" +
            "    .kw-section {\n" +
            "      margin-bottom: 14px; padding: 10px 12px; border-radius: 12px;\n" +
            "      border: 1px solid var(--section-border);\n" +
            "      background: var(--section-bg);\n" +
            "    }\n" +
            "    .kw-section-open {\n" +
            "      margin-bottom: 14px; padding: 8px 2px;\n" +
            "      border-top: 1px solid var(--section-border);\n" +
            "    }\n" +
            "    .kw-section-studio {\n" +
            "      margin-bottom: 16px; padding: 6px 2px 12px 2px;\n" +
            "      border-bottom: 1px solid var(--section-border);\n" +
            "    }\n" +
            "    .kw-heading {\n" +
            "      font-size: 11px; font-weight: 900; letter-spacing: 0.06em; text-transform: uppercase;\n" +
            "      margin-bottom: 6px; color: " + resolvedHighlight + ";\n" +
            "    }\n" +
            "    .kw-trigger {\n" +
            "      display: flex; align-items: flex-start; gap: 6px; margin-bottom: 4px;\n" +
            "      color: " + resolvedText + ";\n" +
            "    }\n" +
            "    .visual-copy-btn {\n" +
            "      display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px;\n" +
            "      border-radius: 7px; font-size: 9.5px; font-weight: 800; cursor: pointer;\n" +
            "      border: 1px solid var(--control-border); background: var(--control-bg); color: var(--control-text);\n" +
            "    }\n" +
            "    .visual-copy-btn.primary {\n" +
            "      border-color: var(--accent-border); background: var(--accent-soft); color: var(--accent-text);\n" +
            "    }\n" +
            "    .visual-copy-btn.copied {\n" +
            "      border-color: var(--accent) !important; background: var(--accent) !important; color: #FFFFFF !important;\n" +
            "    }\n" +
            "    .kw-visual-box {\n" +
            "      margin-top: 8px; padding: 7px 8px; border-radius: 8px;\n" +
            "      border: 1px dashed var(--control-border);\n" +
            "      background: var(--control-bg);\n" +
            "    }\n" +
            "    .kw-visual-header {\n" +
            "      display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px;\n" +
            "    }\n" +
            "    .kw-visual-title {\n" +
            "      font-size: 9.5px; font-weight: 900; letter-spacing: 0.06em; text-transform: uppercase;\n" +
            "      color: var(--accent-text);\n" +
            "    }\n" +
            "    .kw-visual-copy-btn {\n" +
            "      display: inline-flex; align-items: center; justify-content: center; gap: 3px; padding: 4px 6px; border-radius: 7px;\n" +
            "      cursor: pointer; flex-shrink: 0;\n" +
            "      border: 1px solid var(--control-border); background: var(--section-bg); color: var(--control-text);\n" +
            "    }\n" +
            "    .kw-visual-copy-btn.hook {\n" +
            "      border-color: var(--accent-border); background: var(--accent-soft); color: var(--accent-text);\n"
        );
        sb.append(
            "    }\n" +
            "    .kw-visual-copy-btn.copied {\n" +
            "      border-color: rgba(16, 185, 129, 0.7) !important; background: #10B981 !important; color: #FFFFFF !important;\n" +
            "    }\n" +
            "    .kw-visual-item {\n" +
            "      display: flex; align-items: flex-start; gap: 6px; margin-bottom: 3px;\n" +
            "      font-size: 0.86em; color: var(--control-text);\n" +
            "      user-select: text; -webkit-user-select: text;\n" +
            "    }\n" +
            "    .kw-visual-item span { user-select: text; -webkit-user-select: text; }\n" +
            "    #countdown-overlay {\n" +
            "      position: absolute; inset: 0; z-index: 40; background: var(--overlay-bg);\n" +
            "      display: none; flex-direction: column; align-items: center; justify-content: center;\n" +
            "      backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);\n" +
            "    }\n" +
            "    #countdown-num {\n" +
            "      font-size: 72px; font-weight: 900; color: var(--accent-text);\n" +
            "      animation: bounce 0.8s infinite;\n" +
            "    }\n" +
            "    #countdown-sub {\n" +
            "      font-size: 11px; color: var(--overlay-sub); margin-top: 6px;\n" +
            "    }\n" +
            "    @keyframes bounce {\n" +
            "      0%, 100% { transform: scale(1); }\n" +
            "      50% { transform: scale(1.18); }\n" +
            "    }\n" +
            "    #tap-feedback {\n" +
            "      position: absolute; inset: 0; z-index: 35; pointer-events: none;\n" +
            "      display: none; align-items: center; justify-content: center;\n" +
            "    }\n" +
            "    .pulse-badge {\n" +
            "      width: 52px; height: 52px; border-radius: 50%;\n" +
            "      background: var(--control-bg); border: 2px solid var(--accent);\n" +
            "      color: var(--accent-text); display: flex; align-items: center; justify-content: center;\n" +
            "      box-shadow: 0 8px 24px rgba(0,0,0,0.35); animation: pulseOut 0.4s ease forwards;\n" +
            "    }\n" +
            "    @keyframes pulseOut {\n" +
            "      0% { opacity: 1; transform: scale(0.85); }\n" +
            "      100% { opacity: 0; transform: scale(1.28); }\n" +
            "    }\n" +
            "\n" +
            "    #quick-speed-pill {\n" +
            "      position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%); z-index: 24;\n" +
            "      display: flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 999px;\n" +
            "      background: var(--panel-bg); border: 1px solid var(--panel-border); color: var(--panel-text);\n" +
            "      box-shadow: 0 6px 18px rgba(0,0,0,0.28); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);\n" +
            "      transition: opacity 0.25s ease; max-width: calc(100% - 16px); white-space: nowrap;\n" +
            "    }\n" +
            "    #quick-speed-pill.zen-hidden { opacity: 0; pointer-events: none; }\n" +
            "    .qsp-group { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }\n" +
            "    .qsp-divider { width: 1px; height: 12px; background: currentColor; opacity: 0.2; flex-shrink: 0; }\n" +
            "    .qsp-btn {\n" +
            "      width: 20px; height: 20px; border-radius: 50%; border: none; background: transparent;\n" +
            "      color: var(--panel-text); display: flex; align-items: center; justify-content: center; cursor: pointer;\n" +
            "    }\n" +
            "    .qsp-font-btn {\n" +
            "      height: 20px; padding: 0 4px; border-radius: 999px; border: none; background: transparent;\n" +
            "      color: var(--panel-text); font-size: 9.5px; font-weight: 800; display: flex; align-items: center; justify-content: center; cursor: pointer;\n" +
            "    }\n" +
            "    .qsp-btn:active, .qsp-font-btn:active { background: var(--accent-soft); color: var(--accent-text); }\n" +
            "    .qsp-val { font-size: 10px; font-weight: 800; font-family: monospace; min-width: 28px; text-align: center; }\n" +
            "    .qsp-font-val { font-size: 10px; font-weight: 700; font-family: monospace; min-width: 16px; text-align: center; opacity: 0.85; }\n" +
            "\n" +
            "    #bottom-dock {\n" +
            "      height: calc(var(--dock-btn-size) + 16px); background: var(--dock-bg);\n" +
            "      border-top: 1px solid var(--dock-border); padding: 0 24px 0 12px;\n" +
            "      display: flex; align-items: center; justify-content: space-between; gap: var(--dock-group-gap, 28px);\n" +
            "      z-index: 30; width: 100%; box-sizing: border-box; overflow: hidden;\n" +
            "      transition: opacity 0.28s ease, background 0.15s ease, border-color 0.15s ease;\n" +
            "    }\n" +
            "    #bottom-dock.zen-hidden { opacity: 0.16; }\n" +
            "    .dock-group {\n" +
            "      display: flex; align-items: center; gap: var(--dock-inner-gap, 5px); flex-shrink: 0;\n" +
            "    }\n" +
            "    /* Dock Monokrom Bersih dengan 1 Aksen Utama pada Tombol Play */\n" +
            "    .dock-btn {\n" +
            "      border: 1px solid var(--dock-btn-border); outline: none; border-radius: var(--dock-radius, 10px);\n" +
            "      display: flex; align-items: center; justify-content: center;\n" +
            "      background: var(--dock-btn-bg); color: var(--dock-btn-text); cursor: pointer;\n" +
            "      width: var(--dock-btn-size); height: var(--dock-btn-size); min-width: 0; flex-shrink: 0; position: relative;\n"
        );
        sb.append(
            "      transition: background 0.15s, border-color 0.15s, color 0.15s, transform 0.1s;\n" +
            "    }\n" +
            "    .dock-btn svg { width: var(--dock-icon-size); height: var(--dock-icon-size); }\n" +
            "    .dock-btn:active { transform: scale(0.92); opacity: 0.85; }\n" +
            "    .dock-btn.active { background: var(--accent-soft) !important; border-color: var(--accent-border) !important; color: var(--accent-text) !important; }\n" +
            "    #move-btn { cursor: grab; }\n" +
            "    #move-btn:active { cursor: grabbing; }\n" +
            "    #rot-badge {\n" +
            "      display: none; position: absolute; top: -3px; right: -3px;\n" +
            "      background: var(--accent); color: #FFFFFF; font-size: 7px; font-weight: bold;\n" +
            "      border-radius: 5px; padding: 0 2px;\n" +
            "    }\n" +
            "    .dock-btn-close:active {\n" +
            "      background: #EF4444 !important; border-color: #EF4444 !important; color: #FFFFFF !important;\n" +
            "    }\n" +
            "    #hero-play {\n" +
            "      background: var(--accent); color: #FFFFFF; font-weight: 800;\n" +
            "      width: var(--dock-hero-width, calc(var(--dock-btn-size) * 1.15)); height: var(--dock-btn-size);\n" +
            "      border-radius: var(--dock-radius, 10px); border: 1px solid rgba(165, 180, 252, 0.25);\n" +
            "      display: flex; align-items: center; justify-content: center; cursor: pointer;\n" +
            "      box-shadow: 0 4px 12px rgba(79, 70, 229, 0.30); flex-shrink: 0;\n" +
            "    }\n" +
            "    #hero-play svg { width: var(--dock-icon-size); height: var(--dock-icon-size); }\n" +
            "    #hero-play:active { transform: scale(0.92); background: var(--accent-hover); }\n" +
            "\n" +
            "    /* Panel Pengaturan Kompak 3 Tab */\n" +
            "    #settings-panel {\n" +
            "      position: absolute; bottom: calc(var(--dock-btn-size) + 12px); right: 8px; left: 8px;\n" +
            "      max-width: 340px; margin-left: auto; z-index: 50;\n" +
            "      background: var(--panel-bg); border: 1px solid var(--panel-border);\n" +
            "      border-radius: 16px; display: none; flex-direction: column;\n" +
            "      color: var(--panel-text); box-shadow: 0 16px 36px rgba(0,0,0,0.45);\n" +
            "      max-height: 74%; overflow: hidden;\n" +
            "      backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);\n" +
            "    }\n" +
            "    .settings-sticky-header {\n" +
            "      padding: 8px 10px; background: var(--section-bg); border-bottom: 1px solid var(--panel-border);\n" +
            "      display: flex; flex-direction: column; gap: 6px; flex-shrink: 0;\n" +
            "    }\n" +
            "    .settings-header-row {\n" +
            "      display: flex; justify-content: space-between; align-items: center;\n" +
            "    }\n" +
            "    .settings-header-title {\n" +
            "      font-weight: bold; font-size: 11px; color: var(--accent-text);\n" +
            "      display: flex; align-items: center; gap: 5px;\n" +
            "    }\n" +
            "    .settings-close-btn {\n" +
            "      background: transparent; border: none; color: var(--panel-muted); cursor: pointer; padding: 2px;\n" +
            "    }\n" +
            "    .settings-tabs {\n" +
            "      display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px;\n" +
            "      padding: 2px; border-radius: 9px; background: var(--control-bg); border: 1px solid var(--control-border);\n" +
            "    }\n" +
            "    .settings-tab-btn {\n" +
            "      padding: 5px 6px; border-radius: 7px; border: none; background: transparent;\n" +
            "      color: var(--panel-muted); font-size: 10px; font-weight: 800; cursor: pointer;\n" +
            "      display: flex; align-items: center; justify-content: center; gap: 4px;\n" +
            "    }\n" +
            "    .settings-tab-btn.active {\n" +
            "      background: var(--accent); color: #FFFFFF;\n" +
            "    }\n" +
            "    .settings-body {\n" +
            "      flex: 1; overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 8px;\n" +
            "    }\n" +
            "    .settings-tab-pane { display: none; flex-direction: column; gap: 8px; }\n" +
            "    .settings-tab-pane.active { display: flex; }\n" +
            "    .settings-section {\n" +
            "      display: flex; flex-direction: column; gap: 6px;\n" +
            "      background: var(--section-bg); border: 1px solid var(--section-border);\n" +
            "      border-radius: 12px; padding: 8px;\n" +
            "    }\n" +
            "    .section-header {\n" +
            "      display: flex; align-items: center; justify-content: space-between;\n" +
            "      border-bottom: 1px solid var(--section-border); padding-bottom: 4px;\n" +
            "    }\n" +
            "    .section-title {\n" +
            "      font-size: 9.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em;\n" +
            "      color: var(--accent-text);\n" +
            "    }\n" +
            "    .section-status { font-size: 9px; color: var(--panel-muted); font-weight: bold; }\n"
        );
        sb.append(
            "    .section-accent-val { color: var(--accent-text); font-weight: bold; font-family: monospace; font-size: 10px; }\n" +
            "    .setting-group { display: flex; flex-direction: column; gap: 5px; }\n" +
            "    .setting-label { font-size: 10px; color: var(--control-text); display: flex; justify-content: space-between; align-items: center; }\n" +
            "    .slider-input { width: 100%; accent-color: var(--accent); height: 5px; border-radius: 3px; }\n" +
            "    .choice-grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }\n" +
            "    .choice-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }\n" +
            "    .pill-btn {\n" +
            "      padding: 5px 8px; border-radius: 8px; font-size: 10px; font-weight: bold;\n" +
            "      border: 1px solid var(--control-border); background: var(--control-bg); color: var(--control-text); cursor: pointer;\n" +
            "    }\n" +
            "    .pill-btn.active {\n" +
            "      background: var(--accent); border-color: var(--accent); color: #FFFFFF;\n" +
            "    }\n" +
            "    .preset-card-btn {\n" +
            "      padding: 6px 8px; border-radius: 9px; border: 1px solid var(--control-border);\n" +
            "      background: var(--control-bg); color: var(--panel-text); text-align: left; cursor: pointer;\n" +
            "      display: flex; align-items: center; justify-content: space-between; gap: 4px;\n" +
            "    }\n" +
            "    .preset-card-btn.active {\n" +
            "      background: var(--accent-soft); border-color: var(--accent-border);\n" +
            "    }\n" +
            "    .speed-ctrl-row { display: flex; align-items: center; gap: 6px; }\n" +
            "    .speed-circle-btn {\n" +
            "      width: 26px; height: 26px; border-radius: 8px; border: 1px solid var(--control-border);\n" +
            "      background: var(--control-bg); color: var(--panel-text); font-weight: 800; font-size: 13px; cursor: pointer;\n" +
            "      display: flex; align-items: center; justify-content: center; flex-shrink: 0;\n" +
            "    }\n" +
            "    .speed-circle-btn:active { background: var(--accent-soft); color: var(--accent-text); }\n" +
            "    .choice-card {\n" +
            "      padding: 6px 8px; border-radius: 9px; border: 1px solid var(--control-border); background: var(--control-bg);\n" +
            "      color: var(--panel-text); text-align: left; cursor: pointer; display: flex; flex-direction: column; gap: 2px;\n" +
            "    }\n" +
            "    .choice-card-sub { font-size: 8.5px; color: var(--panel-muted); }\n" +
            "    .choice-card.active {\n" +
            "      background: var(--accent-soft); border-color: var(--accent-border);\n" +
            "    }\n" +
            "    .toggle-switch {\n" +
            "      position: relative; display: inline-block; width: 34px; height: 18px; flex-shrink: 0; cursor: pointer;\n" +
            "    }\n" +
            "    .toggle-switch input { opacity: 0; width: 0; height: 0; }\n" +
            "    .toggle-slider {\n" +
            "      position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0;\n" +
            "      background-color: var(--control-border); transition: .2s; border-radius: 18px;\n" +
            "    }\n" +
            "    .toggle-slider:before {\n" +
            "      position: absolute; content: \"\"; height: 14px; width: 14px; left: 2px; bottom: 2px;\n" +
            "      background-color: white; transition: .2s; border-radius: 50%; box-shadow: 0 1px 3px rgba(0,0,0,0.4);\n" +
            "    }\n" +
            "    input:checked + .toggle-slider { background-color: var(--accent); }\n" +
            "    input:checked + .toggle-slider:before { transform: translateX(16px); }\n" +
            "\n" +
            "    #minimized-pill {\n" +
            "      display: none; width: 100%; height: 100%;\n" +
            "      background: var(--pill-bg); border: 1px solid var(--pill-border); border-radius: 16px;\n" +
            "      align-items: center; justify-content: space-between; padding: 0 8px; gap: 4px;\n" +
            "      box-shadow: 0 8px 28px rgba(0,0,0,0.35); box-sizing: border-box; backdrop-filter: blur(20px);\n" +
            "    }\n" +
            "    .pill-icon-btn {\n" +
            "      width: 26px; height: 26px; border-radius: 10px;\n" +
            "      background: var(--pill-btn-bg); border: 1px solid var(--pill-border); color: var(--pill-btn-text);\n" +
            "      display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0;\n" +
            "    }\n" +
            "    .pill-play-btn {\n" +
            "      width: 26px; height: 26px; border-radius: 10px;\n" +
            "      background: var(--accent); border: none; color: #FFFFFF;\n" +
            "      display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0;\n" +
            "    }\n" +
            "    .pill-dot {\n" +
            "      width: 7px; height: 7px; border-radius: 50%;\n" +
            "      background: var(--accent); flex-shrink: 0;\n" +
            "    }\n" +
            "    .pill-title {\n" +
            "      font-size: 11px; font-weight: bold; color: var(--pill-title);\n" +
            "      letter-spacing: 0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;\n" +
            "    }\n" +
            "  </style>\n" +
            "</head>\n" +
            "<body class=\"" + (isLightInitial ? "theme-light" : "") + "\">\n" +
            "  <!-- Pill Mode Minimized -->\n" +
            "  <div id=\"minimized-pill\">\n"
        );
        sb.append(
            "    <button id=\"minimized-move-btn\" ontouchstart=\"handlePillTouchStart(event)\" ontouchmove=\"handlePillTouchMove(event)\" ontouchend=\"handlePillTouchEnd()\" class=\"pill-icon-btn\" style=\"width:28px; height:28px; cursor:grab;\" title=\"Tahan dan geser untuk memindahkan posisi\">\n" +
            "      <svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"5 9 2 12 5 15\"/><polyline points=\"9 5 12 2 15 5\"/><polyline points=\"15 19 12 22 9 19\"/><polyline points=\"19 9 22 12 19 15\"/><line x1=\"2\" y1=\"12\" x2=\"22\" y2=\"12\"/><line x1=\"12\" y1=\"2\" x2=\"12\" y2=\"22\"/></svg>\n" +
            "    </button>\n" +
            "    <div onclick=\"toggleMinimize()\" style=\"display:flex; align-items:center; gap:6px; cursor:pointer; flex:1; min-width:0; padding:0 2px;\">\n" +
            "      <span class=\"pill-dot\"></span>\n" +
            "      <span class=\"pill-title\">Teleprompter KataKlip</span>\n" +
            "    </div>\n" +
            "    <button onclick=\"toggleMinimize()\" class=\"pill-icon-btn\" title=\"Buka kembali ukuran semula\">\n" +
            "      <svg viewBox=\"0 0 24 24\" width=\"13\" height=\"13\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><polyline points=\"15 3 21 3 21 9\"/><polyline points=\"9 21 3 21 3 15\"/><line x1=\"21\" y1=\"3\" x2=\"14\" y2=\"10\"/><line x1=\"3\" y1=\"21\" x2=\"10\" y2=\"14\"/></svg>\n" +
            "    </button>\n" +
            "    <button onclick=\"togglePlay()\" class=\"pill-play-btn\" title=\"Mulai / Jeda\">\n" +
            "      <svg id=\"pill-icon-play\" viewBox=\"0 0 24 24\" width=\"12\" height=\"12\" fill=\"currentColor\"><polygon points=\"6 3 20 12 6 21 6 3\"/></svg>\n" +
            "      <svg id=\"pill-icon-pause\" style=\"display:none;\" viewBox=\"0 0 24 24\" width=\"12\" height=\"12\" fill=\"currentColor\"><rect x=\"6\" y=\"4\" width=\"3.5\" height=\"16\"/><rect x=\"14.5\" y=\"4\" width=\"3.5\" height=\"16\"/></svg>\n" +
            "    </button>\n" +
            "    <button onclick=\"closePrompter()\" style=\"width:26px; height:26px; border-radius:10px; background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.18); color:#EF4444; display:flex; align-items:center; justify-content:center; cursor:pointer; flex-shrink:0;\" title=\"Tutup Teleprompter\">\n" +
            "      <svg viewBox=\"0 0 24 24\" width=\"12\" height=\"12\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\"><line x1=\"18\" y1=\"6\" x2=\"6\" y2=\"18\"/><line x1=\"6\" y1=\"6\" x2=\"18\" y2=\"18\"/></svg>\n" +
            "    </button>\n" +
            "  </div>\n" +
            "\n" +
            "  <!-- Normal Window Container -->\n" +
            "  <div id=\"app-container\">\n" +
            "    <!-- Reading Area -->\n" +
            "    <div id=\"content-area\" onclick=\"handleScreenTap()\">\n" +
            "\n" +
            "      <!-- Focus Guide Line -->\n" +
            "      <div id=\"focus-guide\" style=\"top: " + focusPercent + "%; display: " + (showFocusGuide ? "flex" : "none") + ";\">\n" +
            "        <div id=\"focus-line\"></div>\n" +
            "        <span id=\"focus-badge\">" + focusPercent + "%</span>\n" +
            "      </div>\n" +
            "\n" +
            "      <!-- Countdown Overlay -->\n" +
            "      <div id=\"countdown-overlay\" onclick=\"skipCountdown(event)\">\n" +
            "        <div id=\"countdown-num\">3</div>\n" +
            "        <div id=\"countdown-sub\">Ketuk untuk langsung mulai</div>\n" +
            "      </div>\n" +
            "\n" +
            "      <!-- Tap Pulse Feedback -->\n" +
            "      <div id=\"tap-feedback\">\n" +
            "        <div id=\"pulse-badge\" class=\"pulse-badge\">\n" +
            "          <svg id=\"pulse-icon-play\" viewBox=\"0 0 24 24\" width=\"24\" height=\"24\" fill=\"currentColor\"><polygon points=\"6 3 20 12 6 21 6 3\"/></svg>\n" +
            "          <svg id=\"pulse-icon-pause\" style=\"display:none;\" viewBox=\"0 0 24 24\" width=\"24\" height=\"24\" fill=\"currentColor\"><rect x=\"6\" y=\"4\" width=\"4\" height=\"16\"/><rect x=\"14\" y=\"4\" width=\"4\" height=\"16\"/></svg>\n" +
            "        </div>\n" +
            "      </div>\n" +
            "\n" +
            "      <!-- Scrolling text container with GPU sub-pixel & measure wrapper -->\n" +
            "      <div id=\"scroll-container\">\n" +
            "        <div id=\"script-content\" style=\"transform: " + (isMirrored ? "scaleX(-1)" : "none") + ";\">\n" +
            "          <div id=\"script-gpu-layer\">\n" +
            "            <div id=\"script-inner\"></div>\n" +
            "          </div>\n" +
            "        </div>\n" +
            "      </div>\n" +
            "\n" +
            "      <!-- Quick Thumb Speed & Font Pill -->\n" +
            "      <div id=\"quick-speed-pill\" onclick=\"event.stopPropagation()\">\n" +
            "        <div class=\"qsp-group\">\n" +
            "          <button type=\"button\" class=\"qsp-btn\" onclick=\"changeSpeed(-0.5)\" title=\"Perlambat\">−</button>\n" +
            "          <span id=\"quick-speed-val\" class=\"qsp-val\">" + formattedSpeed + "x</span>\n" +
            "          <button type=\"button\" class=\"qsp-btn\" onclick=\"changeSpeed(0.5)\" title=\"Percepat\">+</button>\n" +
            "        </div>\n" +
            "        <span class=\"qsp-divider\"></span>\n" +
            "        <div class=\"qsp-group\">\n" +
            "          <button type=\"button\" class=\"qsp-font-btn\" onclick=\"stepQuickFontSize(-2)\" title=\"Perkecil Font\">A-</button>\n" +
            "          <span id=\"quick-font-val\" class=\"qsp-font-val\">" + Math.max(7, Math.min(48, fontSize)) + "</span>\n" +
            "          <button type=\"button\" class=\"qsp-font-btn\" onclick=\"stepQuickFontSize(2)\" title=\"Perbesar Font\">A+</button>\n" +
            "        </div>\n"
        );
        sb.append(
            "      </div>\n" +
            "    </div>\n" +
            "\n" +
            "    <!-- Compact 3-Tab Settings Panel -->\n" +
            "    <div id=\"settings-panel\" onclick=\"event.stopPropagation()\">\n" +
            "      <div class=\"settings-sticky-header\">\n" +
            "        <div class=\"settings-header-row\">\n" +
            "          <span class=\"settings-header-title\">\n" +
            "            <svg viewBox=\"0 0 24 24\" width=\"13\" height=\"13\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><line x1=\"21\" y1=\"4\" x2=\"14\" y2=\"4\"/><line x1=\"10\" y1=\"4\" x2=\"3\" y2=\"4\"/><line x1=\"21\" y1=\"12\" x2=\"12\" y2=\"12\"/><line x1=\"8\" y1=\"12\" x2=\"3\" y2=\"12\"/><line x1=\"21\" y1=\"20\" x2=\"16\" y2=\"20\"/><line x1=\"12\" y1=\"20\" x2=\"3\" y2=\"20\"/><line x1=\"14\" y1=\"2\" x2=\"14\" y2=\"6\"/><line x1=\"8\" y1=\"10\" x2=\"8\" y2=\"14\"/><line x1=\"16\" y1=\"18\" x2=\"16\" y2=\"22\"/></svg>\n" +
            "            <span>Pengaturan Teleprompter</span>\n" +
            "          </span>\n" +
            "          <button onclick=\"toggleSettings()\" class=\"settings-close-btn\">\n" +
            "            <svg viewBox=\"0 0 24 24\" width=\"15\" height=\"15\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><line x1=\"18\" y1=\"6\" x2=\"6\" y2=\"18\"/><line x1=\"6\" y1=\"6\" x2=\"18\" y2=\"18\"/></svg>\n" +
            "          </button>\n" +
            "        </div>\n" +
            "        <div class=\"settings-tabs\">\n" +
            "          <button id=\"tab-btn-text\" type=\"button\" class=\"settings-tab-btn active\" onclick=\"selectSettingsTab('text')\">Teks</button>\n" +
            "          <button id=\"tab-btn-scroll\" type=\"button\" class=\"settings-tab-btn\" onclick=\"selectSettingsTab('scroll')\">Gulir</button>\n" +
            "          <button id=\"tab-btn-display\" type=\"button\" class=\"settings-tab-btn\" onclick=\"selectSettingsTab('display')\">Tampilan</button>\n" +
            "        </div>\n" +
            "      </div>\n" +
            "\n" +
            "      <div class=\"settings-body\">\n" +
            "        <!-- TAB 1: TEKS -->\n" +
            "        <div id=\"tab-pane-text\" class=\"settings-tab-pane active\">\n" +
            "          <div id=\"settings-concept-section\" class=\"settings-section\" style=\"display:none;\">\n" +
            "            <div class=\"section-header\">\n" +
            "              <span class=\"section-title\">Pilih Skrip</span>\n" +
            "              <span id=\"concept-status-label\" class=\"section-status\">Semua</span>\n" +
            "            </div>\n" +
            "            <div id=\"concept-switcher-list\" style=\"display:flex; flex-wrap:wrap; gap:4px;\"></div>\n" +
            "          </div>\n" +
            "\n" +
            "          <div class=\"settings-section\">\n" +
            "            <div class=\"section-header\">\n" +
            "              <span class=\"section-title\">Format Penulisan</span>\n" +
            "              <span id=\"format-status-label\" class=\"section-status\">" + ("original".equals(safeTextFormat) ? "Teks Asli" : ("keywords".equals(safeTextFormat) ? "Kata Kunci" : "Kode Intonasi")) + "</span>\n" +
            "            </div>\n" +
            "            <div class=\"choice-grid-3\">\n" +
            "              <button id=\"format-btn-original\" class=\"pill-btn" + ("original".equals(safeTextFormat) ? " active" : "") + "\" onclick=\"selectTextFormat('original')\">Asli</button>\n" +
            "              <button id=\"format-btn-intonation\" class=\"pill-btn" + ("intonation".equals(safeTextFormat) ? " active" : "") + "\" onclick=\"selectTextFormat('intonation')\">Intonasi</button>\n" +
            "              <button id=\"format-btn-keywords\" class=\"pill-btn" + ("keywords".equals(safeTextFormat) ? " active" : "") + "\" onclick=\"selectTextFormat('keywords')\">Kata Kunci</button>\n" +
            "            </div>\n" +
            "            <div id=\"settings-visual-cues-panel\" style=\"display:" + ("keywords".equals(safeTextFormat) ? "flex" : "none") + "; flex-direction:column; gap:6px; padding-top:6px; border-top:1px solid var(--section-border);\">\n" +
            "              <div style=\"display:flex; align-items:center; justify-content:space-between; gap:8px;\">\n" +
            "                <div style=\"display:flex; align-items:center; gap:5px;\">\n" +
            "                  <span style=\"font-size:10px; font-weight:bold;\">Petunjuk Visual</span>\n" +
            "                  <span id=\"visual-cues-status-badge\" style=\"font-size:9px; font-weight:700; padding:1px 5px; border-radius:5px; background:" + (showVisualCues ? "var(--accent-soft)" : "var(--control-bg)") + "; color:" + (showVisualCues ? "var(--accent-text)" : "var(--panel-muted)") + ";\">" + (showVisualCues ? "Tampil" : "Sembunyi") + "</span>\n" +
            "                </div>\n" +
            "                <label class=\"toggle-switch\">\n" +
            "                  <input type=\"checkbox\" id=\"visual-cues-switch-input\" onchange=\"toggleVisualCuesSwitch(this.checked)\" " + (showVisualCues ? "checked" : "") + " />\n" +
            "                  <span class=\"toggle-slider\"></span>\n" +
            "                </label>\n" +
            "              </div>\n" +
            "              <div id=\"settings-visual-copy-row\" style=\"display:none; gap:5px; flex-wrap:wrap;\">\n" +
            "                <button id=\"settings-hook-copy-btn\" class=\"visual-copy-btn primary\" style=\"flex:1; justify-content:center;\" onclick=\"copyHookVisualCue(event, 'settings-hook')\">Salin Visual Hook</button>\n" +
            "                <button id=\"settings-all-copy-btn\" class=\"visual-copy-btn\" style=\"flex:1; justify-content:center;\" onclick=\"copyAllVisualCues(event, 'settings-all')\">Salin Semua</button>\n" +
            "              </div>\n" +
            "              <div id=\"settings-visual-empty-note\" style=\"display:none; font-size:9px; font-style:italic; color:var(--panel-muted);\">Belum ada arahan visual terpisah pada skrip ini.</div>\n"
        );
        sb.append(
            "            </div>\n" +
            "          </div>\n" +
            "\n" +
            "          <div class=\"settings-section\">\n" +
            "            <div class=\"setting-group\">\n" +
            "              <div class=\"setting-label\">\n" +
            "                <span>Ukuran Font (Cubit layar untuk zoom)</span>\n" +
            "                <span id=\"font-size-inline-label\" class=\"section-accent-val\">" + Math.max(7, Math.min(48, fontSize)) + "px</span>\n" +
            "              </div>\n" +
            "              <input type=\"range\" id=\"font-size-slider\" min=\"7\" max=\"48\" value=\"" + Math.max(7, Math.min(48, fontSize)) + "\" class=\"slider-input\" oninput=\"updateFontSize(this.value)\" />\n" +
            "            </div>\n" +
            "            <div class=\"setting-group\">\n" +
            "              <div class=\"setting-label\">\n" +
            "                <span>Jarak Antar Baris</span>\n" +
            "                <span id=\"line-height-label\" class=\"section-accent-val\">" + formattedLineHeight + "x</span>\n" +
            "              </div>\n" +
            "              <input type=\"range\" id=\"line-height-slider\" min=\"0.9\" max=\"2.5\" step=\"0.05\" value=\"" + formattedLineHeight + "\" class=\"slider-input\" oninput=\"updateLineHeight(this.value)\" />\n" +
            "            </div>\n" +
            "            <div class=\"setting-group\">\n" +
            "              <div class=\"setting-label\"><span>Lebar Kolom Baca</span></div>\n" +
            "              <div class=\"choice-grid-3\">\n" +
            "                <button id=\"width-btn-narrow\" type=\"button\" class=\"pill-btn" + ("narrow".equals(safeReadingWidth) ? " active" : "") + "\" onclick=\"selectReadingWidth('narrow')\">Sempit</button>\n" +
            "                <button id=\"width-btn-medium\" type=\"button\" class=\"pill-btn" + ("medium".equals(safeReadingWidth) ? " active" : "") + "\" onclick=\"selectReadingWidth('medium')\">Sedang</button>\n" +
            "                <button id=\"width-btn-wide\" type=\"button\" class=\"pill-btn" + ("wide".equals(safeReadingWidth) ? " active" : "") + "\" onclick=\"selectReadingWidth('wide')\">Lebar</button>\n" +
            "              </div>\n" +
            "            </div>\n" +
            "            <div class=\"setting-group\">\n" +
            "              <div class=\"setting-label\"><span>Gaya Tampilan Teks</span></div>\n" +
            "              <div id=\"presets-list\" class=\"choice-grid-2\"></div>\n" +
            "            </div>\n" +
            "          </div>\n" +
            "        </div>\n" +
            "\n" +
            "        <!-- TAB 2: GULIR -->\n" +
            "        <div id=\"tab-pane-scroll\" class=\"settings-tab-pane\">\n" +
            "          <div class=\"settings-section\">\n" +
            "            <div class=\"section-header\">\n" +
            "              <span class=\"section-title\">Kecepatan (Step 0.5x)</span>\n" +
            "              <span id=\"speed-val-label\" class=\"section-accent-val\">" + formattedSpeed + "x</span>\n" +
            "            </div>\n" +
            "            <div class=\"speed-ctrl-row\">\n" +
            "              <button type=\"button\" class=\"speed-circle-btn\" onclick=\"changeSpeed(-0.5)\">−</button>\n" +
            "              <input type=\"range\" id=\"speed-slider-input\" min=\"1\" max=\"10\" step=\"0.5\" value=\"" + formattedSpeed + "\" class=\"slider-input\" style=\"flex:1;\" oninput=\"setSpeedValue(this.value)\" />\n" +
            "              <button type=\"button\" class=\"speed-circle-btn\" onclick=\"changeSpeed(0.5)\">+</button>\n" +
            "            </div>\n" +
            "            <div class=\"setting-label\" style=\"padding-top:4px; border-top:1px solid var(--section-border);\">\n" +
            "              <span>Kalibrasi Font (WPM Konsisten)</span>\n" +
            "              <label class=\"toggle-switch\">\n" +
            "                <input type=\"checkbox\" id=\"wpm-switch-input\" onchange=\"toggleWpmCalibrated(this.checked)\" " + (wpmCalibrated ? "checked" : "") + " />\n" +
            "                <span class=\"toggle-slider\"></span>\n" +
            "              </label>\n" +
            "            </div>\n" +
            "          </div>\n" +
            "\n" +
            "          <div class=\"settings-section\">\n" +
            "            <div class=\"section-header\">\n" +
            "              <span class=\"section-title\">Hitung Mundur</span>\n" +
            "              <span id=\"cd-label\" class=\"section-accent-val\">" + (countdownSec > 0 ? (countdownSec + " Detik") : "Langsung") + "</span>\n" +
            "            </div>\n" +
            "            <div class=\"setting-label\">\n" +
            "              <span>Countdown Sebelum Mulai</span>\n" +
            "              <label class=\"toggle-switch\">\n" +
            "                <input type=\"checkbox\" id=\"cd-switch-input\" onchange=\"toggleCountdownSwitch(this.checked)\" " + (countdownSec > 0 ? "checked" : "") + " />\n" +
            "                <span class=\"toggle-slider\"></span>\n" +
            "              </label>\n" +
            "            </div>\n" +
            "            <div style=\"display:flex; gap:4px;\">\n" +
            "              <button id=\"cd-btn-0\" class=\"pill-btn" + (countdownSec == 0 ? " active" : "") + "\" style=\"flex:1;\" onclick=\"setCd(0)\">0s</button>\n" +
            "              <button id=\"cd-btn-3\" class=\"pill-btn" + (countdownSec == 3 ? " active" : "") + "\" style=\"flex:1;\" onclick=\"setCd(3)\">3s</button>\n" +
            "              <button id=\"cd-btn-5\" class=\"pill-btn" + (countdownSec == 5 ? " active" : "") + "\" style=\"flex:1;\" onclick=\"setCd(5)\">5s</button>\n" +
            "              <button id=\"cd-btn-10\" class=\"pill-btn" + (countdownSec == 10 ? " active" : "") + "\" style=\"flex:1;\" onclick=\"setCd(10)\">10s</button>\n"
        );
        sb.append(
            "            </div>\n" +
            "          </div>\n" +
            "\n" +
            "          <div class=\"settings-section\">\n" +
            "            <div class=\"setting-label\">\n" +
            "              <span>Garis Panduan Kamera (<span id=\"focus-pct-label\">" + focusPercent + "%</span>)</span>\n" +
            "              <label class=\"toggle-switch\">\n" +
            "                <input type=\"checkbox\" id=\"guide-switch-input\" onchange=\"toggleFocusGuideSwitch(this.checked)\" " + (showFocusGuide ? "checked" : "") + " />\n" +
            "                <span class=\"toggle-slider\"></span>\n" +
            "              </label>\n" +
            "            </div>\n" +
            "            <input type=\"range\" id=\"focus-slider-input\" min=\"5\" max=\"75\" value=\"" + focusPercent + "\" class=\"slider-input\" style=\"" + (showFocusGuide ? "" : "opacity:0.4;") + "\" " + (showFocusGuide ? "" : "disabled") + " oninput=\"updateFocusPercent(this.value)\" />\n" +
            "            <div style=\"display:flex; gap:5px; padding-top:4px; border-top:1px solid var(--section-border);\">\n" +
            "              <button id=\"mirror-btn\" class=\"pill-btn" + (isMirrored ? " active" : "") + "\" style=\"flex:1;\" onclick=\"toggleMirror()\">Mirror Kaca</button>\n" +
            "              <button class=\"pill-btn\" style=\"flex:1;\" onclick=\"rotatePrompter()\"><span id=\"panel-rot-label\">Rotasi: " + rotation + "°</span></button>\n" +
            "            </div>\n" +
            "          </div>\n" +
            "        </div>\n" +
            "\n" +
            "        <!-- TAB 3: TAMPILAN -->\n" +
            "        <div id=\"tab-pane-display\" class=\"settings-tab-pane\">\n" +
            "          <div class=\"settings-section\">\n" +
            "            <div class=\"section-header\">\n" +
            "              <span class=\"section-title\">Tema Layar</span>\n" +
            "              <span id=\"theme-current-name\" class=\"section-status\">" + (isLightInitial ? "Light Mode" : "Dark Mode") + "</span>\n" +
            "            </div>\n" +
            "            <div class=\"choice-grid-2\">\n" +
            "              <button id=\"theme-btn-dark_pro\" class=\"choice-card" + (isLightInitial ? "" : " active") + "\" onclick=\"selectTheme('dark_pro')\">\n" +
            "                <div style=\"display:flex; align-items:center; gap:5px;\">\n" +
            "                  <span style=\"width:11px; height:11px; border-radius:50%; background:#09090B; border:1px solid rgba(255,255,255,0.2); display:inline-block;\"></span>\n" +
            "                  <span style=\"font-size:10px; font-weight:bold;\">Dark Mode</span>\n" +
            "                </div>\n" +
            "                <span class=\"choice-card-sub\">Gelap pekat &amp; Indigo</span>\n" +
            "              </button>\n" +
            "              <button id=\"theme-btn-light_clean\" class=\"choice-card" + (isLightInitial ? " active" : "") + "\" onclick=\"selectTheme('light_clean')\">\n" +
            "                <div style=\"display:flex; align-items:center; gap:5px;\">\n" +
            "                  <span style=\"width:11px; height:11px; border-radius:50%; background:#FFFFFF; border:1px solid rgba(24,24,27,0.18); display:inline-block;\"></span>\n" +
            "                  <span style=\"font-size:10px; font-weight:bold;\">Light Mode</span>\n" +
            "                </div>\n" +
            "                <span class=\"choice-card-sub\">Putih bersih &amp; Indigo</span>\n" +
            "              </button>\n" +
            "            </div>\n" +
            "          </div>\n" +
            "\n" +
            "          <div class=\"settings-section\">\n" +
            "            <div class=\"setting-group\">\n" +
            "              <div class=\"setting-label\">\n" +
            "                <span>Transparansi Latar</span>\n" +
            "                <span id=\"op-label\" class=\"section-accent-val\">" + opacity + "%</span>\n" +
            "              </div>\n" +
            "              <input type=\"range\" id=\"opacity-slider-input\" min=\"10\" max=\"100\" value=\"" + opacity + "\" class=\"slider-input\" oninput=\"updateOpacity(this.value)\" />\n" +
            "            </div>\n" +
            "            <div id=\"dark-only-display-toggles\" style=\"display:" + (isLightInitial ? "none" : "flex") + "; flex-direction:column; gap:6px;\">\n" +
            "              <div class=\"setting-label\">\n" +
            "                <span>OLED Hitam Pekat (#000)</span>\n" +
            "                <label class=\"toggle-switch\">\n" +
            "                  <input type=\"checkbox\" id=\"oled-switch-input\" onchange=\"toggleOledBlack(this.checked)\" " + (oledBlack ? "checked" : "") + " />\n" +
            "                  <span class=\"toggle-slider\"></span>\n" +
            "                </label>\n" +
            "              </div>\n" +
            "              <div class=\"setting-label\">\n" +
            "                <span>Pijar Teks (Glow)</span>\n" +
            "                <label class=\"toggle-switch\">\n" +
            "                  <input type=\"checkbox\" id=\"glow-switch-input\" onchange=\"toggleTextGlow(this.checked)\" " + (textGlowEnabled ? "checked" : "") + " />\n" +
            "                  <span class=\"toggle-slider\"></span>\n" +
            "                </label>\n" +
            "              </div>\n" +
            "            </div>\n" +
            "            <div class=\"setting-label\">\n" +
            "              <span>Zen HUD (Auto-Hide)</span>\n" +
            "              <label class=\"toggle-switch\">\n" +
            "                <input type=\"checkbox\" id=\"zen-switch-input\" onchange=\"toggleZenAutoHide(this.checked)\" " + (zenAutoHide ? "checked" : "") + " />\n" +
            "                <span class=\"toggle-slider\"></span>\n"
        );
        sb.append(
            "              </label>\n" +
            "            </div>\n" +
            "            <div class=\"setting-label\">\n" +
            "              <span>Header Ringkas (1 Baris)</span>\n" +
            "              <label class=\"toggle-switch\">\n" +
            "                <input type=\"checkbox\" id=\"compact-header-switch-input\" onchange=\"toggleCompactHeader(this.checked)\" " + (compactHeader ? "checked" : "") + " />\n" +
            "                <span class=\"toggle-slider\"></span>\n" +
            "              </label>\n" +
            "            </div>\n" +
            "          </div>\n" +
            "\n" +
            "          <div class=\"settings-section\">\n" +
            "            <div class=\"section-header\">\n" +
            "              <span class=\"section-title\">Profil Cepat</span>\n" +
            "              <span class=\"section-status\">Sekali Ketuk</span>\n" +
            "            </div>\n" +
            "            <div class=\"choice-grid-3\">\n" +
            "              <button type=\"button\" class=\"pill-btn\" onclick=\"applyBuiltInProfile('selfie_hp')\">Selfie HP</button>\n" +
            "              <button type=\"button\" class=\"pill-btn\" onclick=\"applyBuiltInProfile('tripod_studio')\">Studio</button>\n" +
            "              <button type=\"button\" class=\"pill-btn\" onclick=\"applyBuiltInProfile('mirror_rig')\">Rig Kaca</button>\n" +
            "            </div>\n" +
            "          </div>\n" +
            "        </div>\n" +
            "      </div>\n" +
            "    </div>\n" +
            "\n" +
            "    <!-- Bottom Dock Monokrom Bersih (Kiri [Geser, Rotasi, Reset] | Tengah [Setting, Play, Full Mode] | Kanan [Minimize, Tutup]) -->\n" +
            "    <div id=\"bottom-dock\" onclick=\"event.stopPropagation()\">\n" +
            "      <div class=\"dock-group\">\n" +
            "        <button id=\"move-btn\" class=\"dock-btn\" title=\"Geser Posisi Teleprompter\">\n" +
            "          <svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"5 9 2 12 5 15\"/><polyline points=\"9 5 12 2 15 5\"/><polyline points=\"15 19 12 22 9 19\"/><polyline points=\"19 9 22 12 19 15\"/><line x1=\"2\" y1=\"12\" x2=\"22\" y2=\"12\"/><line x1=\"12\" y1=\"2\" x2=\"12\" y2=\"22\"/></svg>\n" +
            "        </button>\n" +
            "        <button id=\"rot-btn\" class=\"dock-btn" + (rotation != 0 ? " active" : "") + "\" onclick=\"rotatePrompter()\" title=\"Ubah Orientasi Rotasi Teleprompter\">\n" +
            "          <svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8\"/><path d=\"M21 3v5h-5\"/></svg>\n" +
            "          <span id=\"rot-badge\">0°</span>\n" +
            "        </button>\n" +
            "        <button id=\"reset-btn\" class=\"dock-btn\" onclick=\"resetScroll()\" title=\"Mulai dari Awal (Reset)\">\n" +
            "          <svg viewBox=\"0 0 24 24\" width=\"13\" height=\"13\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5\"/></svg>\n" +
            "        </button>\n" +
            "      </div>\n" +
            "\n" +
            "      <div class=\"dock-group\">\n" +
            "        <button id=\"settings-dock-btn\" class=\"dock-btn\" onclick=\"toggleSettings()\" title=\"Menu Pengaturan\">\n" +
            "          <svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"21\" y1=\"4\" x2=\"14\" y2=\"4\"/><line x1=\"10\" y1=\"4\" x2=\"3\" y2=\"4\"/><line x1=\"21\" y1=\"12\" x2=\"12\" y2=\"12\"/><line x1=\"8\" y1=\"12\" x2=\"3\" y2=\"12\"/><line x1=\"21\" y1=\"20\" x2=\"16\" y2=\"20\"/><line x1=\"12\" y1=\"20\" x2=\"3\" y2=\"20\"/><line x1=\"14\" y1=\"2\" x2=\"14\" y2=\"6\"/><line x1=\"8\" y1=\"10\" x2=\"8\" y2=\"14\"/><line x1=\"16\" y1=\"18\" x2=\"16\" y2=\"22\"/></svg>\n" +
            "        </button>\n" +
            "\n" +
            "        <button id=\"hero-play\" onclick=\"togglePlay()\" title=\"Mulai / Jeda\">\n" +
            "          <svg id=\"hero-icon-play\" viewBox=\"0 0 24 24\" width=\"15\" height=\"15\" fill=\"currentColor\"><polygon points=\"6 3 20 12 6 21 6 3\"/></svg>\n" +
            "          <svg id=\"hero-icon-pause\" style=\"display:none;\" viewBox=\"0 0 24 24\" width=\"15\" height=\"15\" fill=\"currentColor\"><rect x=\"6\" y=\"4\" width=\"4\" height=\"16\"/><rect x=\"14\" y=\"4\" width=\"4\" height=\"16\"/></svg>\n" +
            "        </button>\n" +
            "\n" +
            "        <button id=\"full-app-btn\" class=\"dock-btn\" onclick=\"openFullApp()\" title=\"Kembali ke Mode Teleprompter Layar Penuh (Full)\">\n" +
            "          <svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"15 3 21 3 21 9\"/><polyline points=\"9 21 3 21 3 15\"/><line x1=\"21\" y1=\"3\" x2=\"14\" y2=\"10\"/><line x1=\"3\" y1=\"21\" x2=\"10\" y2=\"14\"/></svg>\n" +
            "        </button>\n" +
            "      </div>\n" +
            "\n" +
            "      <div class=\"dock-group\">\n" +
            "        <button id=\"minimize-btn\" class=\"dock-btn\" onclick=\"toggleMinimize()\" title=\"Minimize Teleprompter (-)\">\n" +
            "          <svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"5\" y1=\"12\" x2=\"19\" y2=\"12\"/></svg>\n" +
            "        </button>\n"
        );
        sb.append(
            "\n" +
            "        <button id=\"close-btn\" class=\"dock-btn dock-btn-close\" onclick=\"closePrompter()\" title=\"Tutup Teleprompter\">\n" +
            "          <svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"18\" y1=\"6\" x2=\"6\" y2=\"18\"/><line x1=\"6\" y1=\"6\" x2=\"18\" y2=\"18\"/></svg>\n" +
            "        </button>\n" +
            "      </div>\n" +
            "    </div>\n" +
            "  </div>\n" +
            "\n" +
            "  <script>\n" +
            "    const RAW_SCRIPT = \"" + scriptJson + "\";\n" +
            "    const RAW_CONCEPTS_JSON = \"" + conceptsJsonEscaped + "\";\n" +
            "\n" +
            "    const SUBTITLE_PRESETS = [\n" +
            "      { id: 'classic_clean', name: '1. Klasik Bersih (Clean)', shortLabel: 'Klasik', fontFamily: \"system-ui, -apple-system, Roboto, sans-serif\", textColor: '#FFFFFF', lightTextColor: '#09090B', highlightColor: '#A5B4FC', lightHighlightColor: '#4338CA', pillBg: '', lightPillBg: '', fontSizeScale: 1.0, textShadow: '0 0 14px rgba(255,255,255,0.45), 0 2px 6px rgba(0,0,0,0.92)', fontWeight: '600', lineHeight: '1.75', letterSpacing: '0.005em', isFocusMode: false, isCardStyle: false },\n" +
            "      { id: 'studio_bold', name: '2. Studio Profesional (Studio)', shortLabel: 'Studio', fontFamily: \"system-ui, -apple-system, Roboto, sans-serif\", textColor: '#FFFFFF', lightTextColor: '#09090B', highlightColor: '#C7D2FE', lightHighlightColor: '#3730A3', pillBg: '', lightPillBg: '', fontSizeScale: 1.14, textShadow: '0 0 18px rgba(255,255,255,0.55), 0 2px 10px rgba(0,0,0,0.95)', fontWeight: '900', lineHeight: '1.35', letterSpacing: '-0.02em', isFocusMode: false, isCardStyle: false },\n" +
            "      { id: 'focus_line', name: '3. Fokus Baris (Focus Line)', shortLabel: 'Fokus', fontFamily: \"system-ui, -apple-system, Roboto, sans-serif\", textColor: '#FFFFFF', lightTextColor: '#09090B', highlightColor: '#C7D2FE', lightHighlightColor: '#4338CA', pillBg: 'rgba(99, 102, 241, 0.16)', lightPillBg: 'rgba(79, 70, 229, 0.09)', fontSizeScale: 1.04, textShadow: '0 0 16px rgba(255,255,255,0.48), 0 2px 8px rgba(0,0,0,0.92)', fontWeight: '700', lineHeight: '1.65', letterSpacing: '0em', isFocusMode: true, isCardStyle: false },\n" +
            "      { id: 'card_highlight', name: '4. Kartu Naskah (Script Cards)', shortLabel: 'Kartu', fontFamily: \"system-ui, -apple-system, Roboto, sans-serif\", textColor: '#FFFFFF', lightTextColor: '#09090B', highlightColor: '#A5B4FC', lightHighlightColor: '#4338CA', pillBg: 'rgba(24, 24, 27, 0.88)', lightPillBg: '#F4F4F5', fontSizeScale: 1.0, textShadow: '0 0 14px rgba(255,255,255,0.45), 0 2px 6px rgba(0,0,0,0.9)', fontWeight: '700', lineHeight: '1.6', letterSpacing: '0.005em', isFocusMode: false, isCardStyle: true }\n" +
            "    ];\n" +
            "\n" +
            "    const BENEFIT_WORDS = new Set([\n" +
            "      'GRATIS', 'HEMAT', 'ASLI', 'ORIGINAL', 'TERBUKTI', 'PRAKTIS', 'PREMIUM',\n" +
            "      'TERBAIK', 'REKOMENDASI', 'SOLUSI', 'AMPUH', 'WAJIB', 'JUARA', 'RAHASIA',\n" +
            "      'GAMPANG', 'VIRAL', 'FAVORIT', 'AWET', 'RINGAN', 'NYAMAN', 'CEPAT',\n" +
            "      'BERSIH', 'MUDAH', 'LANGSUNG', 'BEDA', 'KEREN', 'MANTAP', 'BAGUS',\n" +
            "      'OTENTIK', 'GARANSI', 'BERGARANSI', 'AMAN', 'BPOM', 'HALAL'\n" +
            "    ]);\n" +
            "    const PROMO_WORDS = new Set([\n" +
            "      'DISKON', 'PROMO', 'MURAH', 'CASHBACK', 'POTONGAN', 'ONGKIR',\n" +
            "      'VOUCHER', 'FLASH', 'SALE', 'CUMA', 'HANYA', 'RP', 'RIBU',\n" +
            "      'TERJANGKAU', 'SPESIAL', 'BONUS'\n" +
            "    ]);\n" +
            "    const CTA_WORDS = new Set(['CHECKOUT', 'KERANJANG', 'KUNING', 'BAWAH', 'BELI', 'PESAN', 'CO', 'ORDER']);\n" +
            "\n" +
            "    const BUILTIN_PROFILES = {\n" +
            "      selfie_hp: { fontSize: 22, lineHeight: 1.5, speed: 3.0, readingWidth: 'narrow', isMirrored: false, showFocusGuide: true, focusPercent: 14, oledBlack: false, wpmCalibrated: true, textGlowEnabled: false, opacity: 92, presetId: 'classic_clean' },\n" +
            "      tripod_studio: { fontSize: 34, lineHeight: 1.4, speed: 3.5, readingWidth: 'medium', isMirrored: false, showFocusGuide: true, focusPercent: 18, oledBlack: true, wpmCalibrated: true, textGlowEnabled: false, opacity: 98, presetId: 'studio_bold' },\n" +
            "      mirror_rig: { fontSize: 30, lineHeight: 1.45, speed: 3.5, readingWidth: 'medium', isMirrored: true, showFocusGuide: true, focusPercent: 22, oledBlack: true, wpmCalibrated: true, textGlowEnabled: false, opacity: 100, presetId: 'focus_line' }\n" +
            "    };\n" +
            "\n" +
            "    let isPlaying = false;\n" +
            "    let isCountingDown = false;\n" +
            "    let isMinimized = false;\n" +
            "    let currentSpeed = " + formattedSpeed + ";\n" +
            "    let currentFontSize = " + fontSize + ";\n" +
            "    let currentLineHeight = " + formattedLineHeight + ";\n" +
            "    let currentOpacity = " + opacity + ";\n" +
            "    let currentPresetId = '" + safePresetId + "';\n" +
            "    let currentTextFormat = '" + safeTextFormat + "';\n" +
            "    let showVisualCues = " + (showVisualCues ? "true" : "false") + ";\n" +
            "    let selectedConceptIdx = -1;\n" +
            "    let currentThemeId = '" + safeThemeId + "';\n" +
            "    let currentBgRgb = '" + resolvedBgRgb + "';\n" +
            "    let currentTextColor = '" + resolvedText + "';\n" +
            "    let currentHighlightColor = '" + resolvedHighlight + "';\n" +
            "    let currentFocusColor = '" + resolvedFocusColor + "';\n" +
            "    let currentCardBg = '" + resolvedCardBg + "';\n" +
            "    let currentCardBorder = '" + resolvedCardBorder + "';\n" +
            "    let currentCardText = '" + resolvedCardText + "';\n"
        );
        sb.append(
            "    let currentCardKicker = '" + resolvedCardKicker + "';\n" +
            "    let currentBadgeBg = '" + resolvedBadgeBg + "';\n" +
            "    let currentBadgeText = '" + resolvedBadgeText + "';\n" +
            "    let currentBadgeBorder = '" + resolvedBadgeBorder + "';\n" +
            "    let isMirrored = " + (isMirrored ? "true" : "false") + ";\n" +
            "    let showFocus = " + (showFocusGuide ? "true" : "false") + ";\n" +
            "    let focusPercent = " + focusPercent + ";\n" +
            "    let countdownSec = " + countdownSec + ";\n" +
            "    let currentRotation = " + rotation + ";\n" +
            "    let currentReadingWidth = '" + safeReadingWidth + "';\n" +
            "    let textGlowEnabled = " + (textGlowEnabled ? "true" : "false") + ";\n" +
            "    let oledBlack = " + (oledBlack ? "true" : "false") + ";\n" +
            "    let zenAutoHide = " + (zenAutoHide ? "true" : "false") + ";\n" +
            "    let compactHeader = " + (compactHeader ? "true" : "false") + ";\n" +
            "    let wpmCalibrated = " + (wpmCalibrated ? "true" : "false") + ";\n" +
            "    let activeSettingsTab = 'text';\n" +
            "\n" +
            "    const SPEED_PIXELS = [2.5, 4.5, 7.5, 11, 16, 23, 32, 43, 56, 72];\n" +
            "    let lastTimestamp = null;\n" +
            "    let playStartTime = null;\n" +
            "    let virtualScrollTop = 0;\n" +
            "    let maxScrollCached = 0;\n" +
            "    let isProgrammaticScroll = false;\n" +
            "    let scrollAnimId = null;\n" +
            "    let countdownTimerId = null;\n" +
            "    let hudHideTimerId = null;\n" +
            "    let saveSettingsTimerId = null;\n" +
            "    let tapPulseTimerId = null;\n" +
            "    let cachedFocusItems = [];\n" +
            "    let activeFocusEl = null;\n" +
            "    let preservedScrollRatio = null;\n" +
            "\n" +
            "    const contentArea = document.getElementById('content-area');\n" +
            "    const scrollContainer = document.getElementById('scroll-container');\n" +
            "    const scriptContent = document.getElementById('script-content');\n" +
            "    const scriptGpuLayer = document.getElementById('script-gpu-layer');\n" +
            "    const scriptInner = document.getElementById('script-inner');\n" +
            "    const focusGuide = document.getElementById('focus-guide');\n" +
            "    const focusBadge = document.getElementById('focus-badge');\n" +
            "    const quickSpeedPill = document.getElementById('quick-speed-pill');\n" +
            "    const quickSpeedVal = document.getElementById('quick-speed-val');\n" +
            "    const quickFontVal = document.getElementById('quick-font-val');\n" +
            "    const heroPlay = document.getElementById('hero-play');\n" +
            "    const heroIconPlay = document.getElementById('hero-icon-play');\n" +
            "    const heroIconPause = document.getElementById('hero-icon-pause');\n" +
            "    const cdOverlay = document.getElementById('countdown-overlay');\n" +
            "    const cdNum = document.getElementById('countdown-num');\n" +
            "    const bottomDock = document.getElementById('bottom-dock');\n" +
            "    const settingsPanel = document.getElementById('settings-panel');\n" +
            "    const appContainer = document.getElementById('app-container');\n" +
            "    const minimizedPill = document.getElementById('minimized-pill');\n" +
            "    const tapFeedback = document.getElementById('tap-feedback');\n" +
            "    const pulseIconPlay = document.getElementById('pulse-icon-play');\n" +
            "    const pulseIconPause = document.getElementById('pulse-icon-pause');\n" +
            "    const pillIconPlay = document.getElementById('pill-icon-play');\n" +
            "    const pillIconPause = document.getElementById('pill-icon-pause');\n" +
            "\n" +
            "    function normalizeSpeedJs(val) {\n" +
            "      var n = parseFloat(val);\n" +
            "      if (!isFinite(n)) return 3.0;\n" +
            "      var clamped = Math.min(10, Math.max(1, n));\n" +
            "      return Math.round(clamped * 2) / 2;\n" +
            "    }\n" +
            "\n" +
            "    function getReadingWidthMax(rw) {\n" +
            "      if (rw === 'narrow') return '28ch';\n" +
            "      if (rw === 'wide') return '52ch';\n" +
            "      return '38ch';\n" +
            "    }\n" +
            "\n" +
            "    function getActivePreset() {\n" +
            "      return SUBTITLE_PRESETS.find(function(p) { return p.id === currentPresetId; }) || SUBTITLE_PRESETS[0];\n" +
            "    }\n" +
            "\n" +
            "    function getEffectiveHighlight() {\n" +
            "      var p = getActivePreset();\n" +
            "      return (currentThemeId === 'light_clean') ? p.lightHighlightColor : p.highlightColor;\n" +
            "    }\n" +
            "\n" +
            "    function getBodyTextShadow(activePreset) {\n"
        );
        sb.append(
            "      if (currentThemeId === 'light_clean') return 'none';\n" +
            "      return textGlowEnabled ? activePreset.textShadow : '0 1px 2px rgba(0,0,0,0.45)';\n" +
            "    }\n" +
            "\n" +
            "    function getHighlightTextShadow() {\n" +
            "      if (currentThemeId === 'light_clean') return 'none';\n" +
            "      return textGlowEnabled ? '0 0 14px rgba(165, 180, 252, 0.55), 0 1px 4px rgba(0, 0, 0, 0.85)' : '0 1px 2px rgba(0, 0, 0, 0.5)';\n" +
            "    }\n" +
            "\n" +
            "    function applySubPixelTransform(subPx) {\n" +
            "      if (!scriptGpuLayer) return;\n" +
            "      if (subPx > 0.001) {\n" +
            "        scriptGpuLayer.style.transform = 'translate3d(0, -' + subPx.toFixed(3) + 'px, 0)';\n" +
            "      } else {\n" +
            "        scriptGpuLayer.style.transform = '';\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function syncFocusGuideColor() {\n" +
            "      var focusLine = document.getElementById('focus-line');\n" +
            "      var guideColor = (currentThemeId === 'light_clean') ? '#4F46E5' : '#6366F1';\n" +
            "      var badgeColor = (currentThemeId === 'light_clean') ? '#4F46E5' : '#818CF8';\n" +
            "      if (focusLine) focusLine.style.background = guideColor;\n" +
            "      if (focusBadge) focusBadge.style.color = badgeColor;\n" +
            "    }\n" +
            "\n" +
            "    function updateDynamicPadding() {\n" +
            "      if (!scrollContainer) return;\n" +
            "      var ch = scrollContainer.clientHeight || 320;\n" +
            "      var topPad = Math.max(16, Math.round(ch * (Math.min(75, Math.max(5, focusPercent)) / 100.0)));\n" +
            "      var botPad = Math.max(96, Math.round(ch * 0.65));\n" +
            "      scrollContainer.style.paddingTop = topPad + 'px';\n" +
            "      scrollContainer.style.paddingBottom = botPad + 'px';\n" +
            "    }\n" +
            "\n" +
            "    function captureScrollRatio() {\n" +
            "      if (!scrollContainer) return;\n" +
            "      var maxS = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);\n" +
            "      if (maxS > 0) {\n" +
            "        preservedScrollRatio = Math.min(1, Math.max(0, (virtualScrollTop || scrollContainer.scrollTop) / maxS));\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function restoreScrollRatio() {\n" +
            "      if (preservedScrollRatio === null || !scrollContainer) return;\n" +
            "      var ratio = preservedScrollRatio;\n" +
            "      preservedScrollRatio = null;\n" +
            "      var maxS = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);\n" +
            "      maxScrollCached = maxS;\n" +
            "      var nextTop = maxS > 0 ? Math.round(ratio * maxS) : 0;\n" +
            "      virtualScrollTop = nextTop;\n" +
            "      isProgrammaticScroll = true;\n" +
            "      scrollContainer.scrollTop = nextTop;\n" +
            "      applySubPixelTransform(0);\n" +
            "      requestAnimationFrame(function() { isProgrammaticScroll = false; });\n" +
            "    }\n" +
            "\n" +
            "    function rebuildFocusItemsCache() {\n" +
            "      if (!scrollContainer || !scriptInner) return;\n" +
            "      maxScrollCached = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);\n" +
            "      var nodes = scriptInner.querySelectorAll('.focus-track-item');\n" +
            "      var list = [];\n" +
            "      for (var i = 0; i < nodes.length; i++) {\n" +
            "        var el = nodes[i];\n" +
            "        var top = 0;\n" +
            "        var cur = el;\n" +
            "        var reached = false;\n" +
            "        while (cur && cur !== scrollContainer) {\n" +
            "          top += cur.offsetTop;\n" +
            "          cur = cur.offsetParent;\n" +
            "          if (cur === scrollContainer) { reached = true; break; }\n" +
            "        }\n" +
            "        if (!reached) top = Math.max(0, el.offsetTop - scrollContainer.offsetTop);\n" +
            "        list.push({ el: el, top: top, bottom: top + el.offsetHeight });\n" +
            "      }\n" +
            "      list.sort(function(a, b) { return a.top - b.top; });\n" +
            "      cachedFocusItems = list;\n" +
            "      activeFocusEl = null;\n" +
            "    }\n" +
            "\n"
        );
        sb.append(
            "    function escapeHtml(t) {\n" +
            "      return String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');\n" +
            "    }\n" +
            "\n" +
            "    function formatConceptParts(conceptNumber, title, angle) {\n" +
            "      var num = Math.max(1, parseInt(conceptNumber || 1, 10) || 1);\n" +
            "      var paddedNum = (num < 10 ? '0' : '') + num;\n" +
            "      var rawTitle = String(title || '').trim();\n" +
            "      var rawAngle = String(angle || '').trim();\n" +
            "      var cleanTitle = rawTitle;\n" +
            "      var lowerTitle = cleanTitle.toLowerCase();\n" +
            "      if (lowerTitle.indexOf('konsep') === 0 || lowerTitle.indexOf('skrip_') === 0 || lowerTitle.indexOf('skrip ') === 0) {\n" +
            "        var colonIdx = cleanTitle.indexOf(':');\n" +
            "        if (colonIdx !== -1) {\n" +
            "          cleanTitle = cleanTitle.substring(colonIdx + 1).trim();\n" +
            "        } else {\n" +
            "          var hyphenIdx = cleanTitle.indexOf('-');\n" +
            "          if (hyphenIdx !== -1) cleanTitle = cleanTitle.substring(hyphenIdx + 1).trim();\n" +
            "        }\n" +
            "      }\n" +
            "      if (!cleanTitle && rawAngle) cleanTitle = rawAngle;\n" +
            "      if (!cleanTitle) cleanTitle = 'Skrip Affiliate';\n" +
            "      var line2 = cleanTitle;\n" +
            "      if (rawAngle && rawAngle.toLowerCase() !== cleanTitle.toLowerCase() && cleanTitle.toLowerCase().indexOf(rawAngle.toLowerCase()) === -1) {\n" +
            "        line2 = cleanTitle + ' (' + rawAngle + ')';\n" +
            "      }\n" +
            "      return { line1: 'Skrip_' + paddedNum, line2: line2 };\n" +
            "    }\n" +
            "\n" +
            "    function renderConceptHeaderHtml(parts, durationSec, wordCount, isLight) {\n" +
            "      var wcBadge = wordCount ? (' · ' + wordCount + ' kata') : '';\n" +
            "      if (compactHeader) {\n" +
            "        return '<div class=\"concept-header compact\" style=\"background:' + currentCardBg + ';border:1px solid ' + currentCardBorder + ';color:' + currentCardText + ';\">' +\n" +
            "                 '<div class=\"concept-compact-left\">' +\n" +
            "                   '<span style=\"width:6px;height:6px;border-radius:50%;background:' + currentFocusColor + ';flex-shrink:0;\"></span>' +\n" +
            "                   '<span class=\"concept-line-1\" style=\"color:' + currentCardKicker + ';\">' + escapeHtml(parts.line1) + '</span>' +\n" +
            "                   '<span class=\"concept-compact-title\" style=\"color:' + currentCardText + ';\">' + escapeHtml(parts.line2) + '</span>' +\n" +
            "                 '</div>' +\n" +
            "                 '<span class=\"duration-badge\" style=\"color:' + (isLight ? '#52525B' : '#A1A1AA') + ';\">±' + (durationSec || 30) + 's' + wcBadge + '</span>' +\n" +
            "               '</div>';\n" +
            "      }\n" +
            "      return '<div class=\"concept-header\" style=\"background:' + currentCardBg + ';border:1px solid ' + currentCardBorder + ';color:' + currentCardText + ';\">' +\n" +
            "               '<div class=\"concept-top-row\">' +\n" +
            "                 '<div style=\"display:flex;align-items:center;gap:6px;min-width:0;\">' +\n" +
            "                   '<span style=\"width:8px;height:8px;border-radius:50%;background:' + currentFocusColor + ';flex-shrink:0;\"></span>' +\n" +
            "                   '<div class=\"concept-line-1\" style=\"color:' + currentCardKicker + ';\">' + escapeHtml(parts.line1) + '</div>' +\n" +
            "                 '</div>' +\n" +
            "                 '<span class=\"duration-badge\" style=\"color:' + (isLight ? '#52525B' : '#A1A1AA') + ';\">±' + (durationSec || 30) + 's' + wcBadge + '</span>' +\n" +
            "               '</div>' +\n" +
            "               '<div class=\"concept-line-2\" style=\"color:' + currentCardText + ';\">' + escapeHtml(parts.line2) + '</div>' +\n" +
            "             '</div>';\n" +
            "    }\n" +
            "\n" +
            "    function tokenizeSentenceText(sentence) {\n" +
            "      let text = String(sentence || '').trim();\n" +
            "      text = text.replace(/^(hook|problem|masalah|demo|solusi|value|cta|voiceover|narasi):\\s*/gi, '');\n" +
            "      text = text.replace(/\\s*,\\s*/g, ' / ');\n" +
            "      const rawWords = text.split(/\\s+/);\n" +
            "      const tokens = [];\n" +
            "      for (let w of rawWords) {\n" +
            "        if (!w) continue;\n" +
            "        if (w === '/') { tokens.push({ text: '/', type: 'pause-short' }); continue; }\n" +
            "        if (w === '//') { tokens.push({ text: '//', type: 'pause-long' }); continue; }\n" +
            "        const stripped = w.replace(/[^\\w]/g, '').toUpperCase();\n" +
            "        const alphaOnly = w.replace(/[^a-zA-Z]/g, '');\n" +
            "        const isCapital = alphaOnly.length >= 2 && alphaOnly === alphaOnly.toUpperCase();\n" +
            "        if (CTA_WORDS.has(stripped)) tokens.push({ text: w, type: 'cta' });\n" +
            "        else if (PROMO_WORDS.has(stripped) || stripped.startsWith('DISKON') || stripped.startsWith('PROMO') || stripped.startsWith('RP')) tokens.push({ text: w, type: 'promo' });\n" +
            "        else if (BENEFIT_WORDS.has(stripped) || isCapital) tokens.push({ text: w, type: 'emphasis' });\n" +
            "        else tokens.push({ text: w, type: 'normal' });\n" +
            "      }\n" +
            "      tokens.push({ text: '//', type: 'pause-long' });\n" +
            "      return tokens;\n" +
            "    }\n" +
            "\n" +
            "    function getScaledSize(activePreset) {\n" +
            "      var scale = activePreset && activePreset.fontSizeScale ? activePreset.fontSizeScale : 1;\n"
        );
        sb.append(
            "      return Math.max(7, Math.round(currentFontSize * scale));\n" +
            "    }\n" +
            "\n" +
            "    function normalizeLineHeightJs(val) {\n" +
            "      var n = parseFloat(val);\n" +
            "      if (!isFinite(n) || n <= 0) return 1.55;\n" +
            "      return Math.round(Math.min(2.5, Math.max(0.9, n)) * 100) / 100;\n" +
            "    }\n" +
            "\n" +
            "    function getBlockGapPx(lh, fs) {\n" +
            "      var safeLh = normalizeLineHeightJs(lh);\n" +
            "      var safeFs = Math.max(7, Number(fs) || 18);\n" +
            "      var factor = Math.max(0, Math.min(1, (safeLh - 0.9) / 1.6));\n" +
            "      return Math.max(2, Math.round((2 + factor * safeFs * 1.15) * 0.55));\n" +
            "    }\n" +
            "\n" +
            "    function buildLineStyle(activePreset) {\n" +
            "      var isLight = (currentThemeId === 'light_clean');\n" +
            "      var shadowCss = getBodyTextShadow(activePreset);\n" +
            "      var txtCol = isLight ? activePreset.lightTextColor : (oledBlack ? '#FFFFFF' : activePreset.textColor);\n" +
            "      var sz = getScaledSize(activePreset);\n" +
            "      var blockGapPx = getBlockGapPx(currentLineHeight, currentFontSize);\n" +
            "      return 'font-family:' + activePreset.fontFamily + ';font-size:' + sz + 'px;color:' + txtCol + ';text-shadow:' + shadowCss + ';font-weight:' + activePreset.fontWeight + ';line-height:' + currentLineHeight + ';letter-spacing:' + activePreset.letterSpacing + ';margin-bottom:' + blockGapPx + 'px;';\n" +
            "    }\n" +
            "\n" +
            "    let visualCuesStore = {};\n" +
            "    let cachedHookVisualText = '';\n" +
            "    let cachedAllVisualText = '';\n" +
            "    let focusHighlightRaf = null;\n" +
            "\n" +
            "    function updateFocusLineHighlight() {\n" +
            "      var activePreset = getActivePreset();\n" +
            "      if (!activePreset.isFocusMode || !scrollContainer || cachedFocusItems.length === 0) return;\n" +
            "      var ch = scrollContainer.clientHeight || 0;\n" +
            "      var targetY = Math.max(0, scrollContainer.scrollTop) + ch * (Math.min(90, Math.max(5, focusPercent)) / 100.0);\n" +
            "      var len = cachedFocusItems.length;\n" +
            "      var lo = 0;\n" +
            "      var hi = len - 1;\n" +
            "      if (len > 16) {\n" +
            "        while (lo < hi) {\n" +
            "          var mid = (lo + hi) >> 1;\n" +
            "          if (cachedFocusItems[mid].bottom < targetY) lo = mid + 1;\n" +
            "          else hi = mid;\n" +
            "        }\n" +
            "      }\n" +
            "      var start = len > 16 ? Math.max(0, lo - 2) : 0;\n" +
            "      var end = len > 16 ? Math.min(len, lo + 3) : len;\n" +
            "      var bestContaining = null;\n" +
            "      var bestContainingDist = Infinity;\n" +
            "      var bestNearest = cachedFocusItems[start].el;\n" +
            "      var bestNearestDist = Infinity;\n" +
            "      for (var i = start; i < end; i++) {\n" +
            "        var item = cachedFocusItems[i];\n" +
            "        var midPt = (item.top + item.bottom) * 0.5;\n" +
            "        var d = Math.abs(midPt - targetY);\n" +
            "        if (targetY >= item.top && targetY <= item.bottom && d < bestContainingDist) {\n" +
            "          bestContainingDist = d;\n" +
            "          bestContaining = item.el;\n" +
            "        }\n" +
            "        if (d < bestNearestDist) {\n" +
            "          bestNearestDist = d;\n" +
            "          bestNearest = item.el;\n" +
            "        }\n" +
            "      }\n" +
            "      var winner = bestContaining || bestNearest;\n" +
            "      if (winner === activeFocusEl) return;\n" +
            "      if (activeFocusEl) activeFocusEl.classList.remove('focus-active');\n" +
            "      if (winner) winner.classList.add('focus-active');\n" +
            "      activeFocusEl = winner;\n" +
            "    }\n" +
            "\n" +
            "    function scheduleFocusLineHighlight() {\n" +
            "      if (!getActivePreset().isFocusMode || focusHighlightRaf !== null) return;\n" +
            "      focusHighlightRaf = requestAnimationFrame(function() {\n" +
            "        focusHighlightRaf = null;\n" +
            "        updateFocusLineHighlight();\n" +
            "      });\n" +
            "    }\n" +
            "\n" +
            "    function isHookKeywordSectionJs(sec, idx) {\n"
        );
        sb.append(
            "      if (idx === 0) return true;\n" +
            "      return /\\b(hook|pembuka|teaser|masalah\\s+audiens|pemicu\\s+perhatian)\\b/i.test(String(sec && sec.sectionTitle || ''));\n" +
            "    }\n" +
            "\n" +
            "    function formatVisualCuesCopyTextJs(visualCues) {\n" +
            "      if (!Array.isArray(visualCues) || visualCues.length === 0) return '';\n" +
            "      return visualCues\n" +
            "        .map(function(c) { return String(c || '').replace(/^[-•*]\\s*/, '').trim(); })\n" +
            "        .filter(Boolean)\n" +
            "        .join('\\n');\n" +
            "    }\n" +
            "\n" +
            "    function copyTextNative(text, btnEl, defaultLabel) {\n" +
            "      var clean = String(text || '').trim();\n" +
            "      if (!clean) return false;\n" +
            "      var ok = false;\n" +
            "      try {\n" +
            "        if (window.AndroidPrompterBridge && window.AndroidPrompterBridge.copyToClipboard) {\n" +
            "          ok = !!window.AndroidPrompterBridge.copyToClipboard(clean, '');\n" +
            "        }\n" +
            "      } catch (e) {}\n" +
            "      if (!ok && navigator.clipboard && navigator.clipboard.writeText) {\n" +
            "        try { navigator.clipboard.writeText(clean); ok = true; } catch (e) {}\n" +
            "      }\n" +
            "      if (!ok) {\n" +
            "        try {\n" +
            "          var ta = document.createElement('textarea');\n" +
            "          ta.value = clean;\n" +
            "          ta.setAttribute('readonly', '');\n" +
            "          ta.style.position = 'fixed';\n" +
            "          ta.style.left = '-9999px';\n" +
            "          document.body.appendChild(ta);\n" +
            "          ta.select();\n" +
            "          ok = !!document.execCommand('copy');\n" +
            "          document.body.removeChild(ta);\n" +
            "        } catch (e) {}\n" +
            "      }\n" +
            "      if (ok && btnEl) {\n" +
            "        var origClass = btnEl.className;\n" +
            "        var origHtml = btnEl.innerHTML;\n" +
            "        btnEl.className = origClass + ' copied';\n" +
            "        if (defaultLabel === null) {\n" +
            "          btnEl.innerHTML = '<svg viewBox=\"0 0 24 24\" width=\"12\" height=\"12\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"20 6 9 17 4 12\"/></svg>';\n" +
            "        } else {\n" +
            "          btnEl.innerText = 'Tersalin ✓';\n" +
            "        }\n" +
            "        setTimeout(function() {\n" +
            "          btnEl.className = origClass;\n" +
            "          btnEl.innerHTML = origHtml;\n" +
            "        }, 1600);\n" +
            "      }\n" +
            "      return ok;\n" +
            "    }\n" +
            "\n" +
            "    function copyVisualCueByKey(e, key) {\n" +
            "      if (e && e.stopPropagation) e.stopPropagation();\n" +
            "      var text = visualCuesStore[key] || '';\n" +
            "      var btn = e && e.currentTarget ? e.currentTarget : null;\n" +
            "      copyTextNative(text, btn, null);\n" +
            "    }\n" +
            "\n" +
            "    function copyHookVisualCue(e) {\n" +
            "      if (e && e.stopPropagation) e.stopPropagation();\n" +
            "      var btn = e && e.currentTarget ? e.currentTarget : null;\n" +
            "      copyTextNative(cachedHookVisualText, btn, 'Salin Visual Hook');\n" +
            "    }\n" +
            "\n" +
            "    function copyAllVisualCues(e) {\n" +
            "      if (e && e.stopPropagation) e.stopPropagation();\n" +
            "      var btn = e && e.currentTarget ? e.currentTarget : null;\n" +
            "      copyTextNative(cachedAllVisualText, btn, 'Salin Semua');\n" +
            "    }\n" +
            "\n" +
            "    function updateVisualCopyControls() {\n" +
            "      var panel = document.getElementById('settings-visual-cues-panel');\n" +
            "      var swInput = document.getElementById('visual-cues-switch-input');\n" +
            "      var badge = document.getElementById('visual-cues-status-badge');\n" +
            "      var settingsRow = document.getElementById('settings-visual-copy-row');\n" +
            "      var setHookBtn = document.getElementById('settings-hook-copy-btn');\n" +
            "      var setAllBtn = document.getElementById('settings-all-copy-btn');\n"
        );
        sb.append(
            "      var emptyNote = document.getElementById('settings-visual-empty-note');\n" +
            "      var isKwMode = currentTextFormat === 'keywords';\n" +
            "      var hasAny = isKwMode && (!!cachedHookVisualText || !!cachedAllVisualText);\n" +
            "      if (panel) panel.style.display = isKwMode ? 'flex' : 'none';\n" +
            "      if (swInput) swInput.checked = !!showVisualCues;\n" +
            "      if (badge) {\n" +
            "        badge.innerText = showVisualCues ? 'Tampil' : 'Sembunyi';\n" +
            "        badge.style.background = showVisualCues ? 'var(--accent-soft)' : 'var(--control-bg)';\n" +
            "        badge.style.color = showVisualCues ? 'var(--accent-text)' : 'var(--panel-muted)';\n" +
            "      }\n" +
            "      if (settingsRow) settingsRow.style.display = hasAny ? 'flex' : 'none';\n" +
            "      if (setHookBtn) setHookBtn.style.display = cachedHookVisualText ? 'inline-flex' : 'none';\n" +
            "      if (setAllBtn) setAllBtn.style.display = cachedAllVisualText ? 'inline-flex' : 'none';\n" +
            "      if (emptyNote) emptyNote.style.display = (isKwMode && !hasAny) ? 'block' : 'none';\n" +
            "    }\n" +
            "\n" +
            "    function toggleVisualCuesSwitch(checked) {\n" +
            "      captureScrollRatio();\n" +
            "      showVisualCues = !!checked;\n" +
            "      parseAndRenderScript();\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function selectConceptFilter(idx) {\n" +
            "      selectedConceptIdx = idx;\n" +
            "      preservedScrollRatio = null;\n" +
            "      parseAndRenderScript();\n" +
            "      virtualScrollTop = 0;\n" +
            "      if (scrollContainer) scrollContainer.scrollTop = 0;\n" +
            "      applySubPixelTransform(0);\n" +
            "    }\n" +
            "\n" +
            "    function renderConceptSwitcher(concepts) {\n" +
            "      var sec = document.getElementById('settings-concept-section');\n" +
            "      var list = document.getElementById('concept-switcher-list');\n" +
            "      var lbl = document.getElementById('concept-status-label');\n" +
            "      if (!sec || !list) return;\n" +
            "      if (!Array.isArray(concepts) || concepts.length <= 1) {\n" +
            "        sec.style.display = 'none';\n" +
            "        return;\n" +
            "      }\n" +
            "      sec.style.display = 'flex';\n" +
            "      if (selectedConceptIdx >= concepts.length) selectedConceptIdx = -1;\n" +
            "      if (lbl) {\n" +
            "        if (selectedConceptIdx < 0) lbl.innerText = 'Semua (' + concepts.length + ')';\n" +
            "        else {\n" +
            "          var sel = concepts[selectedConceptIdx];\n" +
            "          var selNum = Math.max(1, parseInt((sel && sel.conceptNumber) || (selectedConceptIdx + 1), 10) || 1);\n" +
            "          lbl.innerText = 'Skrip_' + (selNum < 10 ? '0' : '') + selNum;\n" +
            "        }\n" +
            "      }\n" +
            "      var btnHtml = '<button type=\"button\" class=\"pill-btn' + (selectedConceptIdx === -1 ? ' active' : '') + '\" onclick=\"selectConceptFilter(-1)\">Semua</button>';\n" +
            "      for (var i = 0; i < concepts.length; i++) {\n" +
            "        var cItem = concepts[i];\n" +
            "        var num = Math.max(1, parseInt((cItem && cItem.conceptNumber) || (i + 1), 10) || 1);\n" +
            "        var code = 'Skrip_' + (num < 10 ? '0' : '') + num;\n" +
            "        btnHtml += '<button type=\"button\" class=\"pill-btn' + (selectedConceptIdx === i ? ' active' : '') + '\" onclick=\"selectConceptFilter(' + i + ')\">' + code + '</button>';\n" +
            "      }\n" +
            "      list.innerHTML = btnHtml;\n" +
            "    }\n" +
            "\n" +
            "    function parseAndRenderScript() {\n" +
            "      const activePreset = getActivePreset();\n" +
            "      const effectiveHl = getEffectiveHighlight();\n" +
            "      const hlShadow = getHighlightTextShadow();\n" +
            "      const isLight = (currentThemeId === 'light_clean');\n" +
            "      const scaledSz = getScaledSize(activePreset);\n" +
            "      const blockGapPx = getBlockGapPx(currentLineHeight, currentFontSize);\n" +
            "      const trigGapPx = Math.max(1, Math.round(blockGapPx * 0.45));\n" +
            "      const lineClass = 'prompter-line' + (activePreset.isCardStyle ? ' script-card-item' : (activePreset.isFocusMode ? ' focus-track-item' : ''));\n" +
            "      const lineStyle = buildLineStyle(activePreset);\n" +
            "      if (scriptInner) scriptInner.style.maxWidth = getReadingWidthMax(currentReadingWidth);\n" +
            "      visualCuesStore = {};\n" +
            "      cachedHookVisualText = '';\n" +
            "      cachedAllVisualText = '';\n" +
            "      let html = '';\n" +
            "\n" +
            "      if (RAW_CONCEPTS_JSON) {\n" +
            "        try {\n" +
            "          const parsedConcepts = JSON.parse(RAW_CONCEPTS_JSON);\n"
        );
        sb.append(
            "          if (Array.isArray(parsedConcepts) && parsedConcepts.length > 0) {\n" +
            "            renderConceptSwitcher(parsedConcepts);\n" +
            "            var allConceptBlocks = [];\n" +
            "            var renderedCount = 0;\n" +
            "            for (let idx = 0; idx < parsedConcepts.length; idx++) {\n" +
            "              if (selectedConceptIdx >= 0 && selectedConceptIdx !== idx) continue;\n" +
            "              let c = parsedConcepts[idx];\n" +
            "              if (renderedCount > 0) {\n" +
            "                html += '<div style=\"height: 32px;\"></div><div class=\"concept-divider-line\"></div><div class=\"concept-scroll-pause-gap\"></div>';\n" +
            "              }\n" +
            "              renderedCount++;\n" +
            "              var parts = formatConceptParts(c.conceptNumber || (idx + 1), c.title, c.angle);\n" +
            "              html += renderConceptHeaderHtml(parts, c.estimatedDuration || 30, c.wordCount, isLight);\n" +
            "\n" +
            "              if (currentTextFormat === 'keywords') {\n" +
            "                var sections = Array.isArray(c.keywordSections) && c.keywordSections.length > 0 ? c.keywordSections : null;\n" +
            "                if (!sections && Array.isArray(c.lines)) {\n" +
            "                  sections = c.lines.map(function(line, lIdx) {\n" +
            "                    var numStr = (lIdx + 1 < 10 ? '0' : '') + (lIdx + 1);\n" +
            "                    var words = String(line.rawText || '').trim().split(/\\s+/).slice(0, 5).join(' ');\n" +
            "                    return { sectionNumber: numStr, sectionTitle: 'POIN ' + numStr, spokenTriggers: words ? [words] : [], visualCues: [] };\n" +
            "                  });\n" +
            "                }\n" +
            "                if (Array.isArray(sections)) {\n" +
            "                  var visBorder = isLight ? 'rgba(24, 24, 27, 0.10)' : 'rgba(255, 255, 255, 0.11)';\n" +
            "                  var visBg = isLight ? 'rgba(228, 228, 231, 0.45)' : 'rgba(63, 63, 70, 0.36)';\n" +
            "                  var visAccent = isLight ? '#4F46E5' : '#818CF8';\n" +
            "                  var visText = isLight ? '#3F3F46' : '#D4D4D8';\n" +
            "                  var copyIconSvg = '<svg viewBox=\"0 0 24 24\" width=\"11\" height=\"11\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"14\" height=\"14\" x=\"8\" y=\"8\" rx=\"2\" ry=\"2\"/><path d=\"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2\"/></svg>';\n" +
            "                  var hookIconSvg = '<svg viewBox=\"0 0 24 24\" width=\"11\" height=\"11\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M16 7a2 2 0 1 0-4 0v9a4 4 0 0 1-8 0v-2\"/><path d=\"m2 15 2-2 2 2\"/></svg>';\n" +
            "                  var conceptVisualParts = [];\n" +
            "                  for (var sIdx = 0; sIdx < sections.length; sIdx++) {\n" +
            "                    var sec = sections[sIdx];\n" +
            "                    var secNum = sec.sectionNumber || ('0' + (sIdx + 1));\n" +
            "                    var secTitle = sec.sectionTitle || 'POIN';\n" +
            "                    var kwClass = activePreset.isFocusMode ? 'focus-track-item' : (activePreset.isCardStyle ? 'kw-section' : (activePreset.id === 'studio_bold' ? 'kw-section-studio' : 'kw-section-open'));\n" +
            "                    html += '<div class=\"' + kwClass + '\" style=\"margin-bottom:' + blockGapPx + 'px;\">';\n" +
            "                    html += '<div class=\"kw-heading\" style=\"color:' + effectiveHl + ';text-shadow:' + hlShadow + ';\">' + escapeHtml(secNum) + '. ' + escapeHtml(secTitle) + '</div>';\n" +
            "                    if (Array.isArray(sec.spokenTriggers)) {\n" +
            "                      var trigCol = isLight ? activePreset.lightTextColor : (oledBlack ? '#FFFFFF' : activePreset.textColor);\n" +
            "                      var trigW = activePreset.fontWeight;\n" +
            "                      var trigShadow = getBodyTextShadow(activePreset);\n" +
            "                      for (var tIdx = 0; tIdx < sec.spokenTriggers.length; tIdx++) {\n" +
            "                        html += '<div class=\"kw-trigger\" style=\"font-family:' + activePreset.fontFamily + ';font-size:' + scaledSz + 'px;line-height:' + currentLineHeight + ';margin-bottom:' + trigGapPx + 'px;font-weight:' + trigW + ';color:' + trigCol + ';text-shadow:' + trigShadow + ';\">' +\n" +
            "                                  '<span style=\"color:' + effectiveHl + ';\">-</span>' +\n" +
            "                                  '<span>' + escapeHtml(sec.spokenTriggers[tIdx]) + '</span>' +\n" +
            "                                '</div>';\n" +
            "                      }\n" +
            "                    }\n" +
            "                    if (Array.isArray(sec.visualCues) && sec.visualCues.length > 0) {\n" +
            "                      var cuesCopyStr = formatVisualCuesCopyTextJs(sec.visualCues);\n" +
            "                      var isHookSec = isHookKeywordSectionJs(sec, sIdx);\n" +
            "                      var cueKey = 'c' + idx + '_s' + sIdx;\n" +
            "                      if (cuesCopyStr) {\n" +
            "                        visualCuesStore[cueKey] = cuesCopyStr;\n" +
            "                        if (isHookSec && !cachedHookVisualText) cachedHookVisualText = cuesCopyStr;\n" +
            "                        conceptVisualParts.push(secNum + '. ' + secTitle + '\\n' + cuesCopyStr);\n" +
            "                      }\n" +
            "                      if (showVisualCues) {\n" +
            "                        var btnStyle = isHookSec\n"
        );
        sb.append(
            "                          ? (isLight ? 'color:#4338CA;background:#EEF2FF;border-color:rgba(79,70,229,0.22);' : 'color:#A5B4FC;background:rgba(99,102,241,0.18);border-color:rgba(129,140,248,0.20);')\n" +
            "                          : (isLight ? 'color:#3F3F46;background:#F4F4F5;border-color:rgba(24,24,27,0.12);' : 'color:#E4E4E7;background:rgba(39,39,42,0.75);border-color:rgba(255,255,255,0.12);');\n" +
            "                        var btnAria = isHookSec ? 'Salin Visual Hook' : 'Salin Petunjuk Visual';\n" +
            "                        var btnIcon = isHookSec ? (copyIconSvg + hookIconSvg) : copyIconSvg;\n" +
            "                        html += '<div class=\"kw-visual-box\" style=\"border-color:' + visBorder + '; background:' + visBg + ';\">';\n" +
            "                        html += '<div class=\"kw-visual-header\"><div class=\"kw-visual-title\" style=\"color:' + visAccent + ';\">Petunjuk Visual</div><button type=\"button\" class=\"kw-visual-copy-btn' + (isHookSec ? ' hook' : '') + '\" style=\"' + btnStyle + '\" title=\"' + btnAria + '\" onclick=\"copyVisualCueByKey(event, \\'' + cueKey + '\\')\">' + btnIcon + '</button></div>';\n" +
            "                        for (var vIdx = 0; vIdx < sec.visualCues.length; vIdx++) {\n" +
            "                          html += '<div class=\"kw-visual-item\" style=\"font-family:' + activePreset.fontFamily + ';font-size:' + Math.max(11, Math.round(currentFontSize * 0.82)) + 'px;line-height:1.4;color:' + visText + ';\"><span style=\"color:' + visAccent + ';font-weight:700;\">-</span><span>' + escapeHtml(sec.visualCues[vIdx]) + '</span></div>';\n" +
            "                        }\n" +
            "                        html += '</div>';\n" +
            "                      }\n" +
            "                    }\n" +
            "                    html += '</div>';\n" +
            "                  }\n" +
            "                  if (conceptVisualParts.length > 0) {\n" +
            "                    var conceptBlock = conceptVisualParts.join('\\n\\n');\n" +
            "                    allConceptBlocks.push(parsedConcepts.length > 1 ? (parts.line1 + '\\n' + conceptBlock) : conceptBlock);\n" +
            "                  }\n" +
            "                }\n" +
            "              } else if (Array.isArray(c.lines)) {\n" +
            "                for (let lIdx = 0; lIdx < c.lines.length; lIdx++) {\n" +
            "                  let line = c.lines[lIdx];\n" +
            "                  html += '<div class=\"' + lineClass + '\" style=\"' + lineStyle + '\">';\n" +
            "                  if (activePreset.isCardStyle) {\n" +
            "                    var idxStr = (lIdx + 1 < 10 ? '0' : '') + (lIdx + 1);\n" +
            "                    html += '<div class=\"script-card-idx\" style=\"color:' + effectiveHl + ';\">Bagian ' + idxStr + '</div>';\n" +
            "                  }\n" +
            "                  if (currentTextFormat === 'original') {\n" +
            "                    html += '<span>' + escapeHtml(line.rawText || '') + '</span>';\n" +
            "                  } else if (Array.isArray(line.tokens)) {\n" +
            "                    for (let token of line.tokens) {\n" +
            "                      if (token.type === 'emphasis' || token.type === 'promo' || token.type === 'cta') {\n" +
            "                        html += '<span class=\"highlight-word\" style=\"color:' + effectiveHl + ';text-shadow:' + hlShadow + ';\">' + escapeHtml(token.text) + ' </span>';\n" +
            "                      } else if (token.type === 'pause-short') {\n" +
            "                        html += '<span class=\"pause-short\" style=\"color:' + effectiveHl + ';\" title=\"Jeda Intonasi\">/ </span>';\n" +
            "                      } else if (token.type === 'pause-long') {\n" +
            "                        html += '<span class=\"pause-long\" style=\"color:' + effectiveHl + ';\" title=\"Jeda Intonasi Panjang\">// </span>';\n" +
            "                      } else {\n" +
            "                        html += '<span>' + escapeHtml(token.text) + ' </span>';\n" +
            "                      }\n" +
            "                    }\n" +
            "                  } else {\n" +
            "                    html += escapeHtml(line.rawText || '');\n" +
            "                  }\n" +
            "                  html += '</div>';\n" +
            "                }\n" +
            "              }\n" +
            "            }\n" +
            "            cachedAllVisualText = allConceptBlocks.join('\\n\\n---\\n\\n');\n" +
            "            html += '<div style=\"height:48px; display:flex; align-items:center; justify-content:center; color:#71717A; font-size:11px; font-weight:600;\">- Selesai Membaca -</div>';\n" +
            "            if (scriptInner) scriptInner.innerHTML = html;\n" +
            "            updateDynamicPadding();\n" +
            "            syncFocusGuideColor();\n" +
            "            updateVisualCopyControls();\n" +
            "            rebuildFocusItemsCache();\n" +
            "            restoreScrollRatio();\n" +
            "            if (activePreset.isFocusMode) requestAnimationFrame(updateFocusLineHighlight);\n" +
            "            return;\n" +
            "          }\n" +
            "        } catch (e) {\n" +
            "          console.warn('Fallback parsing conceptsJson:', e);\n" +
            "        }\n" +
            "      }\n" +
            "      updateVisualCopyControls();\n" +
            "\n" +
            "      const lines = RAW_SCRIPT.split('\\n');\n" +
            "      var fallbackConceptCount = 0;\n" +
            "      var fallbackLineIdx = 0;\n" +
            "      for (let i = 0; i < lines.length; i++) {\n" +
            "        let line = lines[i].trim();\n" +
            "        if (!line) { html += '<div style=\"height:14px;\"></div>'; continue; }\n"
        );
        sb.append(
            "        if (line.startsWith('===') && line.endsWith('===')) {\n" +
            "          let title = line.replace(/===/g, '').trim();\n" +
            "          fallbackConceptCount++;\n" +
            "          fallbackLineIdx = 0;\n" +
            "          if (fallbackConceptCount > 1) {\n" +
            "            html += '<div style=\"height: 32px;\"></div><div class=\"concept-divider-line\"></div><div class=\"concept-scroll-pause-gap\"></div>';\n" +
            "          }\n" +
            "          var parts = formatConceptParts(fallbackConceptCount, title, '');\n" +
            "          html += renderConceptHeaderHtml(parts, 30, 0, isLight);\n" +
            "          continue;\n" +
            "        }\n" +
            "        if (line === '---') {\n" +
            "          html += '<div style=\"height: 32px;\"></div><div class=\"concept-divider-line\"></div><div class=\"concept-scroll-pause-gap\"></div>';\n" +
            "          continue;\n" +
            "        }\n" +
            "        fallbackLineIdx++;\n" +
            "        if (currentTextFormat === 'keywords') {\n" +
            "          var kwWords = line.split(/\\s+/).slice(0, 5).join(' ');\n" +
            "          var fbKwClass = activePreset.isFocusMode ? 'focus-track-item' : (activePreset.isCardStyle ? 'kw-section' : 'kw-section-open');\n" +
            "          var fbTrigCol = isLight ? activePreset.lightTextColor : (oledBlack ? '#FFFFFF' : activePreset.textColor);\n" +
            "          var fbTrigShadow = getBodyTextShadow(activePreset);\n" +
            "          html += '<div class=\"' + fbKwClass + '\" style=\"margin-bottom:' + blockGapPx + 'px;\">' +\n" +
            "                    '<div class=\"kw-trigger\" style=\"font-family:' + activePreset.fontFamily + ';font-size:' + scaledSz + 'px;line-height:' + currentLineHeight + ';margin-bottom:' + trigGapPx + 'px;font-weight:' + activePreset.fontWeight + ';color:' + fbTrigCol + ';text-shadow:' + fbTrigShadow + ';\">' +\n" +
            "                      '<span style=\"color:' + effectiveHl + ';\">-</span>' +\n" +
            "                      '<span>' + escapeHtml(kwWords) + '</span>' +\n" +
            "                    '</div>' +\n" +
            "                  '</div>';\n" +
            "        } else {\n" +
            "          html += '<div class=\"' + lineClass + '\" style=\"' + lineStyle + '\">';\n" +
            "          if (activePreset.isCardStyle) {\n" +
            "            var fbIdxStr = (fallbackLineIdx < 10 ? '0' : '') + fallbackLineIdx;\n" +
            "            html += '<div class=\"script-card-idx\" style=\"color:' + effectiveHl + ';\">Bagian ' + fbIdxStr + '</div>';\n" +
            "          }\n" +
            "          if (currentTextFormat === 'original') {\n" +
            "            html += '<span>' + escapeHtml(line) + '</span>';\n" +
            "          } else {\n" +
            "            const tokens = tokenizeSentenceText(line);\n" +
            "            for (let token of tokens) {\n" +
            "              if (token.type === 'emphasis' || token.type === 'promo' || token.type === 'cta') {\n" +
            "                html += '<span class=\"highlight-word\" style=\"color:' + effectiveHl + ';text-shadow:' + hlShadow + ';\">' + escapeHtml(token.text) + ' </span>';\n" +
            "              } else if (token.type === 'pause-short') {\n" +
            "                html += '<span class=\"pause-short\" style=\"color:' + effectiveHl + ';\" title=\"Jeda Intonasi\">/ </span>';\n" +
            "              } else if (token.type === 'pause-long') {\n" +
            "                html += '<span class=\"pause-long\" style=\"color:' + effectiveHl + ';\" title=\"Jeda Intonasi Panjang\">// </span>';\n" +
            "              } else {\n" +
            "                html += '<span>' + escapeHtml(token.text) + ' </span>';\n" +
            "              }\n" +
            "            }\n" +
            "          }\n" +
            "          html += '</div>';\n" +
            "        }\n" +
            "      }\n" +
            "\n" +
            "      html += '<div style=\"height: 48px; display:flex; align-items:center; justify-content:center; color:#71717A; font-size:11px; font-weight:600;\">- Selesai Membaca -</div>';\n" +
            "      if (scriptInner) scriptInner.innerHTML = html;\n" +
            "      updateDynamicPadding();\n" +
            "      syncFocusGuideColor();\n" +
            "      updateVisualCopyControls();\n" +
            "      rebuildFocusItemsCache();\n" +
            "      restoreScrollRatio();\n" +
            "      if (activePreset.isFocusMode) requestAnimationFrame(updateFocusLineHighlight);\n" +
            "    }\n" +
            "\n" +
            "    function renderPresetsList() {\n" +
            "      const container = document.getElementById('presets-list');\n" +
            "      if (!container) return;\n" +
            "      const isLight = (currentThemeId === 'light_clean');\n" +
            "      let html = '';\n" +
            "      for (let i = 0; i < SUBTITLE_PRESETS.length; i++) {\n" +
            "        const p = SUBTITLE_PRESETS[i];\n" +
            "        const isActive = p.id === currentPresetId;\n" +
            "        const swatchHl = isLight ? p.lightHighlightColor : p.highlightColor;\n" +
            "        const swatchBg = isLight ? (p.lightPillBg || '#FFFFFF') : (p.pillBg || '#09090B');\n" +
            "        const swatchTxt = isLight ? p.lightTextColor : p.textColor;\n" +
            "        html += '<button type=\"button\" class=\"preset-card-btn' + (isActive ? ' active' : '') + '\" onclick=\"selectPreset(\\'' + p.id + '\\')\">' +\n" +
            "                  '<div style=\"display:flex;align-items:center;gap:6px;min-width:0;\">' +\n" +
            "                    '<span style=\"padding:2px 5px;border-radius:5px;border:1px solid var(--control-border);background:' + swatchBg + ';font-size:9px;font-weight:' + p.fontWeight + ';\">' +\n"
        );
        sb.append(
            "                      '<span style=\"color:' + swatchTxt + ';\">Aa</span><span style=\"color:' + swatchHl + ';\">B</span>' +\n" +
            "                    '</span>' +\n" +
            "                    '<span style=\"font-size:10px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;\">' + p.shortLabel + '</span>' +\n" +
            "                  '</div>' +\n" +
            "                  (isActive ? '<span style=\"color:var(--accent-text);font-weight:bold;font-size:11px;\">✓</span>' : '') +\n" +
            "                '</button>';\n" +
            "      }\n" +
            "      container.innerHTML = html;\n" +
            "    }\n" +
            "\n" +
            "    function selectSettingsTab(tabId) {\n" +
            "      activeSettingsTab = (tabId === 'scroll' || tabId === 'display') ? tabId : 'text';\n" +
            "      ['text', 'scroll', 'display'].forEach(function(t) {\n" +
            "        var btn = document.getElementById('tab-btn-' + t);\n" +
            "        var pane = document.getElementById('tab-pane-' + t);\n" +
            "        if (btn) btn.classList.toggle('active', activeSettingsTab === t);\n" +
            "        if (pane) pane.classList.toggle('active', activeSettingsTab === t);\n" +
            "      });\n" +
            "    }\n" +
            "\n" +
            "    function selectPreset(id) {\n" +
            "      captureScrollRatio();\n" +
            "      currentPresetId = id;\n" +
            "      renderPresetsList();\n" +
            "      parseAndRenderScript();\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function selectReadingWidth(rw) {\n" +
            "      captureScrollRatio();\n" +
            "      currentReadingWidth = (rw === 'narrow' || rw === 'wide') ? rw : 'medium';\n" +
            "      ['narrow', 'medium', 'wide'].forEach(function(w) {\n" +
            "        var b = document.getElementById('width-btn-' + w);\n" +
            "        if (b) b.classList.toggle('active', currentReadingWidth === w);\n" +
            "      });\n" +
            "      parseAndRenderScript();\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function selectTextFormat(fmt) {\n" +
            "      captureScrollRatio();\n" +
            "      currentTextFormat = (fmt === 'original') ? 'original' : (fmt === 'keywords' ? 'keywords' : 'intonation');\n" +
            "      const btnOrig = document.getElementById('format-btn-original');\n" +
            "      const btnInt = document.getElementById('format-btn-intonation');\n" +
            "      const btnKw = document.getElementById('format-btn-keywords');\n" +
            "      const lbl = document.getElementById('format-status-label');\n" +
            "      if (btnOrig) btnOrig.classList.toggle('active', currentTextFormat === 'original');\n" +
            "      if (btnInt) btnInt.classList.toggle('active', currentTextFormat === 'intonation');\n" +
            "      if (btnKw) btnKw.classList.toggle('active', currentTextFormat === 'keywords');\n" +
            "      if (lbl) lbl.innerText = currentTextFormat === 'original' ? 'Teks Asli' : (currentTextFormat === 'keywords' ? 'Kata Kunci' : 'Kode Intonasi');\n" +
            "      parseAndRenderScript();\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function applySurfaceColors() {\n" +
            "      var isLight = (currentThemeId === 'light_clean');\n" +
            "      var bgRgb = isLight ? '255, 255, 255' : (oledBlack ? '0, 0, 0' : '9, 9, 11');\n" +
            "      var textCol = isLight ? '#18181B' : (oledBlack ? '#FFFFFF' : '#FAFAFA');\n" +
            "      var hlCol = isLight ? '#4F46E5' : '#818CF8';\n" +
            "      var focusCol = isLight ? '#4F46E5' : '#6366F1';\n" +
            "      var cardBg = isLight ? 'rgba(228, 228, 231, 0.45)' : (oledBlack ? 'rgba(24, 24, 27, 0.72)' : 'rgba(63, 63, 70, 0.36)');\n" +
            "      var cardBorder = isLight ? 'rgba(24, 24, 27, 0.09)' : 'rgba(255, 255, 255, 0.10)';\n" +
            "      var cardText = isLight ? '#18181B' : '#FAFAFA';\n" +
            "      var cardKicker = isLight ? '#4F46E5' : '#818CF8';\n" +
            "      var dockBg = isLight ? 'rgba(244, 244, 245, 0.96)' : (oledBlack ? 'rgba(0, 0, 0, 0.94)' : 'rgba(9, 9, 11, 0.96)');\n" +
            "\n" +
            "      document.body.className = isLight ? 'theme-light' : '';\n" +
            "      currentBgRgb = bgRgb;\n" +
            "      currentTextColor = textCol;\n" +
            "      currentHighlightColor = hlCol;\n" +
            "      currentFocusColor = focusCol;\n" +
            "      currentCardBg = cardBg;\n" +
            "      currentCardBorder = cardBorder;\n" +
            "      currentCardText = cardText;\n" +
            "      currentCardKicker = cardKicker;\n" +
            "      document.documentElement.style.setProperty('--dock-bg', dockBg);\n" +
            "      if (appContainer) {\n" +
            "        appContainer.style.backgroundColor = 'rgba(' + bgRgb + ',' + (currentOpacity / 100.0) + ')';\n" +
            "      }\n" +
            "      var darkOnly = document.getElementById('dark-only-display-toggles');\n"
        );
        sb.append(
            "      if (darkOnly) darkOnly.style.display = isLight ? 'none' : 'flex';\n" +
            "    }\n" +
            "\n" +
            "    function selectTheme(themeId) {\n" +
            "      captureScrollRatio();\n" +
            "      currentThemeId = (themeId === 'light_clean') ? 'light_clean' : 'dark_pro';\n" +
            "      applySurfaceColors();\n" +
            "      const nameEl = document.getElementById('theme-current-name');\n" +
            "      if (nameEl) nameEl.innerText = (currentThemeId === 'light_clean') ? 'Light Mode' : 'Dark Mode';\n" +
            "      const btnDark = document.getElementById('theme-btn-dark_pro');\n" +
            "      const btnLight = document.getElementById('theme-btn-light_clean');\n" +
            "      if (btnDark) btnDark.classList.toggle('active', currentThemeId === 'dark_pro');\n" +
            "      if (btnLight) btnLight.classList.toggle('active', currentThemeId === 'light_clean');\n" +
            "\n" +
            "      renderPresetsList();\n" +
            "      parseAndRenderScript();\n" +
            "      if (window.AndroidPrompterBridge && window.AndroidPrompterBridge.saveTheme) {\n" +
            "        window.AndroidPrompterBridge.saveTheme(currentThemeId, currentBgRgb, currentHighlightColor);\n" +
            "      }\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function toggleOledBlack(checked) {\n" +
            "      captureScrollRatio();\n" +
            "      oledBlack = !!checked;\n" +
            "      applySurfaceColors();\n" +
            "      parseAndRenderScript();\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function toggleTextGlow(checked) {\n" +
            "      captureScrollRatio();\n" +
            "      textGlowEnabled = !!checked;\n" +
            "      parseAndRenderScript();\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function toggleZenAutoHide(checked) {\n" +
            "      zenAutoHide = !!checked;\n" +
            "      wakeHud();\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function toggleCompactHeader(checked) {\n" +
            "      captureScrollRatio();\n" +
            "      compactHeader = !!checked;\n" +
            "      parseAndRenderScript();\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function toggleWpmCalibrated(checked) {\n" +
            "      wpmCalibrated = !!checked;\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function applyBuiltInProfile(profileId) {\n" +
            "      var prof = BUILTIN_PROFILES[profileId];\n" +
            "      if (!prof) return;\n" +
            "      captureScrollRatio();\n" +
            "      currentFontSize = prof.fontSize;\n" +
            "      currentLineHeight = normalizeLineHeightJs(prof.lineHeight);\n" +
            "      currentSpeed = normalizeSpeedJs(prof.speed);\n" +
            "      currentReadingWidth = prof.readingWidth;\n" +
            "      isMirrored = !!prof.isMirrored;\n" +
            "      showFocus = !!prof.showFocusGuide;\n" +
            "      focusPercent = prof.focusPercent;\n" +
            "      oledBlack = !!prof.oledBlack;\n" +
            "      wpmCalibrated = !!prof.wpmCalibrated;\n" +
            "      textGlowEnabled = !!prof.textGlowEnabled;\n" +
            "      currentOpacity = prof.opacity;\n" +
            "      currentPresetId = prof.presetId;\n" +
            "\n" +
            "      if (scriptContent) scriptContent.style.transform = isMirrored ? 'scaleX(-1)' : 'none';\n" +
            "      if (focusGuide) { focusGuide.style.display = showFocus ? 'flex' : 'none'; focusGuide.style.top = focusPercent + '%'; }\n" +
            "      if (focusBadge) focusBadge.innerText = focusPercent + '%';\n" +
            "      syncAllControlInputs();\n" +
            "      applySurfaceColors();\n" +
            "      renderPresetsList();\n" +
            "      parseAndRenderScript();\n" +
            "      flushSaveAllSettings();\n"
        );
        sb.append(
            "    }\n" +
            "\n" +
            "    function syncAllControlInputs() {\n" +
            "      var fsSld = document.getElementById('font-size-slider');\n" +
            "      var fsLbl = document.getElementById('font-size-inline-label');\n" +
            "      if (fsSld) fsSld.value = String(currentFontSize);\n" +
            "      if (fsLbl) fsLbl.innerText = currentFontSize + 'px';\n" +
            "      if (quickFontVal) quickFontVal.innerText = String(currentFontSize);\n" +
            "      var lhSld = document.getElementById('line-height-slider');\n" +
            "      var lhLbl = document.getElementById('line-height-label');\n" +
            "      if (lhSld) lhSld.value = currentLineHeight.toFixed(2);\n" +
            "      if (lhLbl) lhLbl.innerText = currentLineHeight.toFixed(2) + 'x';\n" +
            "      ['narrow', 'medium', 'wide'].forEach(function(w) {\n" +
            "        var b = document.getElementById('width-btn-' + w);\n" +
            "        if (b) b.classList.toggle('active', currentReadingWidth === w);\n" +
            "      });\n" +
            "      var spSld = document.getElementById('speed-slider-input');\n" +
            "      var spLbl = document.getElementById('speed-val-label');\n" +
            "      if (spSld) spSld.value = currentSpeed.toFixed(1);\n" +
            "      if (spLbl) spLbl.innerText = currentSpeed.toFixed(1) + 'x';\n" +
            "      if (quickSpeedVal) quickSpeedVal.innerText = currentSpeed.toFixed(1) + 'x';\n" +
            "      var wpmSw = document.getElementById('wpm-switch-input');\n" +
            "      if (wpmSw) wpmSw.checked = wpmCalibrated;\n" +
            "      var opSld = document.getElementById('opacity-slider-input');\n" +
            "      var opLbl = document.getElementById('op-label');\n" +
            "      if (opSld) opSld.value = String(currentOpacity);\n" +
            "      if (opLbl) opLbl.innerText = currentOpacity + '%';\n" +
            "      var oledSw = document.getElementById('oled-switch-input');\n" +
            "      if (oledSw) oledSw.checked = oledBlack;\n" +
            "      var glowSw = document.getElementById('glow-switch-input');\n" +
            "      if (glowSw) glowSw.checked = textGlowEnabled;\n" +
            "      var gSw = document.getElementById('guide-switch-input');\n" +
            "      var gSld = document.getElementById('focus-slider-input');\n" +
            "      var gPct = document.getElementById('focus-pct-label');\n" +
            "      if (gSw) gSw.checked = showFocus;\n" +
            "      if (gSld) { gSld.value = String(focusPercent); gSld.disabled = !showFocus; gSld.style.opacity = showFocus ? '1' : '0.4'; }\n" +
            "      if (gPct) gPct.innerText = focusPercent + '%';\n" +
            "      var mBtn = document.getElementById('mirror-btn');\n" +
            "      if (mBtn) mBtn.classList.toggle('active', isMirrored);\n" +
            "    }\n" +
            "\n" +
            "    function buildConfigPayloadJson() {\n" +
            "      return JSON.stringify({\n" +
            "        speed: currentSpeed,\n" +
            "        fontSize: currentFontSize,\n" +
            "        lineHeight: currentLineHeight,\n" +
            "        opacity: currentOpacity,\n" +
            "        themeId: currentThemeId,\n" +
            "        presetId: currentPresetId,\n" +
            "        textFormat: currentTextFormat,\n" +
            "        showVisualCues: showVisualCues,\n" +
            "        rotation: currentRotation,\n" +
            "        isMirrored: isMirrored,\n" +
            "        showFocusGuide: showFocus,\n" +
            "        focusGuidePercent: focusPercent,\n" +
            "        countdownSec: countdownSec,\n" +
            "        readingWidth: currentReadingWidth,\n" +
            "        textGlowEnabled: textGlowEnabled,\n" +
            "        oledBlack: oledBlack,\n" +
            "        zenAutoHide: zenAutoHide,\n" +
            "        compactHeader: compactHeader,\n" +
            "        wpmCalibrated: wpmCalibrated\n" +
            "      });\n" +
            "    }\n" +
            "\n" +
            "    function flushSaveAllSettings() {\n" +
            "      if (saveSettingsTimerId !== null) {\n" +
            "        clearTimeout(saveSettingsTimerId);\n" +
            "        saveSettingsTimerId = null;\n" +
            "      }\n" +
            "      if (window.AndroidPrompterBridge && window.AndroidPrompterBridge.savePrompterSettingsJson) {\n" +
            "        window.AndroidPrompterBridge.savePrompterSettingsJson(buildConfigPayloadJson());\n" +
            "      } else if (window.AndroidPrompterBridge && window.AndroidPrompterBridge.savePrompterSettings) {\n" +
            "        window.AndroidPrompterBridge.savePrompterSettings(\n" +
            "          Math.round(currentSpeed), currentFontSize, currentOpacity, currentThemeId,\n" +
            "          currentPresetId, currentTextFormat, currentRotation, isMirrored,\n" +
            "          showFocus, focusPercent, countdownSec, currentLineHeight, showVisualCues\n" +
            "        );\n" +
            "      }\n" +
            "    }\n"
        );
        sb.append(
            "\n" +
            "    function scheduleSaveAllSettings() {\n" +
            "      if (saveSettingsTimerId !== null) clearTimeout(saveSettingsTimerId);\n" +
            "      saveSettingsTimerId = setTimeout(flushSaveAllSettings, 160);\n" +
            "    }\n" +
            "\n" +
            "    function interpolateSpeedPxPerSec(speedVal) {\n" +
            "      var s = normalizeSpeedJs(speedVal);\n" +
            "      var idx = s - 1;\n" +
            "      var low = Math.floor(idx);\n" +
            "      var high = Math.min(SPEED_PIXELS.length - 1, Math.ceil(idx));\n" +
            "      if (low === high) return SPEED_PIXELS[low];\n" +
            "      var frac = idx - low;\n" +
            "      return SPEED_PIXELS[low] + (SPEED_PIXELS[high] - SPEED_PIXELS[low]) * frac;\n" +
            "    }\n" +
            "\n" +
            "    function computeEffectiveSpeedPxPerSec() {\n" +
            "      var basePx = interpolateSpeedPxPerSec(currentSpeed);\n" +
            "      if (!wpmCalibrated) return basePx;\n" +
            "      var scale = Math.max(0.55, Math.min(2.2, (currentFontSize || 20) / 20.0));\n" +
            "      return basePx * scale;\n" +
            "    }\n" +
            "\n" +
            "    function scrollStep(timestamp) {\n" +
            "      if (!isPlaying || !scrollContainer) return;\n" +
            "      if (lastTimestamp === null) lastTimestamp = timestamp;\n" +
            "      if (playStartTime === null) playStartTime = timestamp;\n" +
            "      var rawDt = timestamp - lastTimestamp;\n" +
            "      var dt = Math.min(50, Math.max(0, rawDt));\n" +
            "      lastTimestamp = timestamp;\n" +
            "\n" +
            "      if (dt > 0) {\n" +
            "        var elapsed = timestamp - playStartTime;\n" +
            "        var ramp = elapsed >= 300 ? 1 : (1 - Math.pow(1 - Math.max(0, elapsed) / 300.0, 3));\n" +
            "        var pxPerSec = computeEffectiveSpeedPxPerSec() * ramp;\n" +
            "        var movePx = (pxPerSec * dt) / 1000.0;\n" +
            "        var maxS = maxScrollCached || Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);\n" +
            "        if (maxS > 0) {\n" +
            "          var nextVirtual = Math.min(maxS, virtualScrollTop + movePx);\n" +
            "          var intTop = Math.floor(nextVirtual);\n" +
            "          var subPx = nextVirtual - intTop;\n" +
            "          virtualScrollTop = nextVirtual;\n" +
            "          if (scrollContainer.scrollTop !== intTop) {\n" +
            "            isProgrammaticScroll = true;\n" +
            "            scrollContainer.scrollTop = intTop;\n" +
            "            isProgrammaticScroll = false;\n" +
            "          }\n" +
            "          applySubPixelTransform(subPx);\n" +
            "          if (getActivePreset().isFocusMode) updateFocusLineHighlight();\n" +
            "          if (nextVirtual >= maxS - 1.5) {\n" +
            "            applySubPixelTransform(0);\n" +
            "            stopPlaying();\n" +
            "            return;\n" +
            "          }\n" +
            "        }\n" +
            "      }\n" +
            "      scrollAnimId = requestAnimationFrame(scrollStep);\n" +
            "    }\n" +
            "\n" +
            "    function showTapPulse(type) {\n" +
            "      if (pulseIconPlay && pulseIconPause && tapFeedback) {\n" +
            "        if (tapPulseTimerId !== null) clearTimeout(tapPulseTimerId);\n" +
            "        pulseIconPlay.style.display = type === 'play' ? 'block' : 'none';\n" +
            "        pulseIconPause.style.display = type === 'pause' ? 'block' : 'none';\n" +
            "        tapFeedback.style.display = 'flex';\n" +
            "        tapPulseTimerId = setTimeout(function() {\n" +
            "          tapFeedback.style.display = 'none';\n" +
            "          tapPulseTimerId = null;\n" +
            "        }, 380);\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function setZenChromeHidden(hidden) {\n" +
            "      if (bottomDock) bottomDock.classList.toggle('zen-hidden', !!hidden);\n" +
            "      if (quickSpeedPill) quickSpeedPill.classList.toggle('zen-hidden', !!hidden);\n" +
            "    }\n" +
            "\n" +
            "    function wakeHud() {\n" +
            "      setZenChromeHidden(false);\n" +
            "      if (hudHideTimerId !== null) {\n"
        );
        sb.append(
            "        clearTimeout(hudHideTimerId);\n" +
            "        hudHideTimerId = null;\n" +
            "      }\n" +
            "      var settingsOpen = settingsPanel && settingsPanel.style.display === 'flex';\n" +
            "      if (isPlaying && zenAutoHide && !settingsOpen) {\n" +
            "        hudHideTimerId = setTimeout(function() {\n" +
            "          if (isPlaying) setZenChromeHidden(true);\n" +
            "          hudHideTimerId = null;\n" +
            "        }, 1600);\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function startPlaying() {\n" +
            "      isPlaying = true;\n" +
            "      heroIconPlay.style.display = 'none';\n" +
            "      heroIconPause.style.display = 'block';\n" +
            "      if (pillIconPlay && pillIconPause) {\n" +
            "        pillIconPlay.style.display = 'none';\n" +
            "        pillIconPause.style.display = 'block';\n" +
            "      }\n" +
            "      settingsPanel.style.display = 'none';\n" +
            "      var sb = document.getElementById('settings-dock-btn');\n" +
            "      if (sb) sb.classList.remove('active');\n" +
            "      if (focusBadge) focusBadge.style.display = 'none';\n" +
            "      showTapPulse('play');\n" +
            "\n" +
            "      if (scrollContainer) {\n" +
            "        maxScrollCached = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);\n" +
            "        virtualScrollTop = scrollContainer.scrollTop;\n" +
            "      }\n" +
            "      lastTimestamp = null;\n" +
            "      playStartTime = null;\n" +
            "      if (scrollAnimId) cancelAnimationFrame(scrollAnimId);\n" +
            "      scrollAnimId = requestAnimationFrame(scrollStep);\n" +
            "      wakeHud();\n" +
            "    }\n" +
            "\n" +
            "    function clearCountdownTimer() {\n" +
            "      if (countdownTimerId !== null) {\n" +
            "        clearInterval(countdownTimerId);\n" +
            "        countdownTimerId = null;\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function clearAllTimers() {\n" +
            "      clearCountdownTimer();\n" +
            "      if (hudHideTimerId !== null) { clearTimeout(hudHideTimerId); hudHideTimerId = null; }\n" +
            "      if (tapPulseTimerId !== null) { clearTimeout(tapPulseTimerId); tapPulseTimerId = null; }\n" +
            "      if (scrollAnimId) { cancelAnimationFrame(scrollAnimId); scrollAnimId = null; }\n" +
            "      if (focusHighlightRaf !== null) { cancelAnimationFrame(focusHighlightRaf); focusHighlightRaf = null; }\n" +
            "    }\n" +
            "\n" +
            "    function stopPlaying(skipPulse) {\n" +
            "      clearCountdownTimer();\n" +
            "      isCountingDown = false;\n" +
            "      cdOverlay.style.display = 'none';\n" +
            "      isPlaying = false;\n" +
            "      heroIconPlay.style.display = 'block';\n" +
            "      heroIconPause.style.display = 'none';\n" +
            "      if (pillIconPlay && pillIconPause) {\n" +
            "        pillIconPlay.style.display = 'block';\n" +
            "        pillIconPause.style.display = 'none';\n" +
            "      }\n" +
            "      setZenChromeHidden(false);\n" +
            "      applySubPixelTransform(0);\n" +
            "      if (!skipPulse) showTapPulse('pause');\n" +
            "      if (scrollAnimId) {\n" +
            "        cancelAnimationFrame(scrollAnimId);\n" +
            "        scrollAnimId = null;\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function togglePlay() {\n" +
            "      if (isCountingDown) {\n" +
            "        clearCountdownTimer();\n" +
            "        isCountingDown = false;\n" +
            "        cdOverlay.style.display = 'none';\n" +
            "        startPlaying();\n" +
            "        return;\n" +
            "      }\n"
        );
        sb.append(
            "      if (isPlaying) {\n" +
            "        stopPlaying();\n" +
            "      } else {\n" +
            "        if (countdownSec > 0 && scrollContainer.scrollTop < 10) {\n" +
            "          runCountdown();\n" +
            "        } else {\n" +
            "          startPlaying();\n" +
            "        }\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function runCountdown() {\n" +
            "      clearCountdownTimer();\n" +
            "      isCountingDown = true;\n" +
            "      cdOverlay.style.display = 'flex';\n" +
            "      let count = countdownSec;\n" +
            "      cdNum.innerText = count;\n" +
            "\n" +
            "      countdownTimerId = setInterval(() => {\n" +
            "        count--;\n" +
            "        if (count > 0) {\n" +
            "          cdNum.innerText = count;\n" +
            "        } else {\n" +
            "          clearCountdownTimer();\n" +
            "          isCountingDown = false;\n" +
            "          cdOverlay.style.display = 'none';\n" +
            "          startPlaying();\n" +
            "        }\n" +
            "      }, 900);\n" +
            "    }\n" +
            "\n" +
            "    function skipCountdown(e) {\n" +
            "      if (e && e.stopPropagation) e.stopPropagation();\n" +
            "      clearCountdownTimer();\n" +
            "      isCountingDown = false;\n" +
            "      cdOverlay.style.display = 'none';\n" +
            "      startPlaying();\n" +
            "    }\n" +
            "\n" +
            "    function handleScreenTap() {\n" +
            "      wakeHud();\n" +
            "      if (settingsPanel.style.display === 'flex') {\n" +
            "        settingsPanel.style.display = 'none';\n" +
            "        var sb = document.getElementById('settings-dock-btn');\n" +
            "        if (sb) sb.classList.remove('active');\n" +
            "        if (focusBadge) focusBadge.style.display = 'none';\n" +
            "        return;\n" +
            "      }\n" +
            "      try {\n" +
            "        var sel = window.getSelection ? String(window.getSelection()).trim() : '';\n" +
            "        if (sel) return;\n" +
            "      } catch (e) {}\n" +
            "      togglePlay();\n" +
            "    }\n" +
            "\n" +
            "    function resetScroll() {\n" +
            "      clearCountdownTimer();\n" +
            "      virtualScrollTop = 0;\n" +
            "      applySubPixelTransform(0);\n" +
            "      if (scrollContainer) {\n" +
            "        isProgrammaticScroll = true;\n" +
            "        scrollContainer.scrollTop = 0;\n" +
            "        isProgrammaticScroll = false;\n" +
            "      }\n" +
            "      stopPlaying(true);\n" +
            "      updateFocusLineHighlight();\n" +
            "    }\n" +
            "\n" +
            "    function setSpeedValue(val) {\n" +
            "      currentSpeed = normalizeSpeedJs(val);\n" +
            "      var lbl = document.getElementById('speed-val-label');\n" +
            "      var sld = document.getElementById('speed-slider-input');\n" +
            "      if (lbl) lbl.innerText = currentSpeed.toFixed(1) + 'x';\n" +
            "      if (quickSpeedVal) quickSpeedVal.innerText = currentSpeed.toFixed(1) + 'x';\n" +
            "      if (sld) sld.value = currentSpeed.toFixed(1);\n" +
            "      wakeHud();\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function changeSpeed(delta) {\n"
        );
        sb.append(
            "      setSpeedValue(currentSpeed + delta);\n" +
            "    }\n" +
            "\n" +
            "    function rotatePrompter() {\n" +
            "      captureScrollRatio();\n" +
            "      currentRotation = (currentRotation + 90) % 360;\n" +
            "      applyPrompterRotation(currentRotation);\n" +
            "      updateResponsiveDock();\n" +
            "      updateDynamicPadding();\n" +
            "      rebuildFocusItemsCache();\n" +
            "      restoreScrollRatio();\n" +
            "      if (window.AndroidPrompterBridge && window.AndroidPrompterBridge.setPrompterRotation) {\n" +
            "        window.AndroidPrompterBridge.setPrompterRotation(currentRotation);\n" +
            "      }\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function applyPrompterRotation(degrees) {\n" +
            "      currentRotation = ((degrees % 360) + 360) % 360;\n" +
            "      const badge = document.getElementById('rot-badge');\n" +
            "      const rotBtn = document.getElementById('rot-btn');\n" +
            "      const rotLabel = document.getElementById('panel-rot-label');\n" +
            "\n" +
            "      if (rotBtn) rotBtn.classList.toggle('active', currentRotation !== 0);\n" +
            "      if (badge) {\n" +
            "        if (currentRotation !== 0) {\n" +
            "          badge.style.display = 'inline-block';\n" +
            "          badge.innerText = currentRotation + '°';\n" +
            "        } else {\n" +
            "          badge.style.display = 'none';\n" +
            "        }\n" +
            "      }\n" +
            "      if (rotLabel) rotLabel.innerText = 'Rotasi: ' + currentRotation + '°';\n" +
            "\n" +
            "      var w = window.innerWidth || document.documentElement.clientWidth || 320;\n" +
            "      var h = window.innerHeight || document.documentElement.clientHeight || 400;\n" +
            "      var isQuarter = (currentRotation === 90 || currentRotation === 270);\n" +
            "      var targetW = isQuarter ? h : w;\n" +
            "      var targetH = isQuarter ? w : h;\n" +
            "\n" +
            "      if (appContainer) {\n" +
            "        appContainer.style.width = targetW + 'px';\n" +
            "        appContainer.style.height = targetH + 'px';\n" +
            "        appContainer.style.transformOrigin = 'center center';\n" +
            "        appContainer.style.transform = 'translate(-50%, -50%) rotate(' + currentRotation + 'deg)';\n" +
            "      }\n" +
            "\n" +
            "      if (bottomDock) {\n" +
            "        var curW = window.innerWidth || document.documentElement.clientWidth || 340;\n" +
            "        var curH = window.innerHeight || document.documentElement.clientHeight || 400;\n" +
            "        var effW = (currentRotation === 90 || currentRotation === 270) ? curH : curW;\n" +
            "        bottomDock.style.paddingLeft = (currentRotation === 270 ? (effW < 270 ? 16 : 24) : (effW < 270 ? 8 : 12)) + 'px';\n" +
            "        bottomDock.style.paddingRight = (currentRotation === 0 ? (effW < 270 ? 18 : 24) : (effW < 270 ? 8 : 12)) + 'px';\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function updateResponsiveDock() {\n" +
            "      var w = window.innerWidth || document.documentElement.clientWidth || 340;\n" +
            "      var h = window.innerHeight || document.documentElement.clientHeight || 400;\n" +
            "      var effH = Math.max(160, Math.floor((currentRotation === 90 || currentRotation === 270) ? w : h));\n" +
            "      var innerW = Math.max(200, Math.floor((currentRotation === 90 || currentRotation === 270) ? h : w));\n" +
            "      var padL = currentRotation === 270 ? (innerW < 270 ? 16 : 24) : (innerW < 270 ? 8 : 12);\n" +
            "      var padR = currentRotation === 0 ? (innerW < 270 ? 18 : 24) : (innerW < 270 ? 8 : 12);\n" +
            "      var innerGap = innerW >= 430 ? 6 : (innerW >= 350 ? 5 : (innerW >= 290 ? 4 : 3));\n" +
            "      var groupGap = innerW >= 470 ? 44 : (innerW >= 430 ? 36 : (innerW >= 360 ? 28 : (innerW >= 300 ? 20 : 14)));\n" +
            "      var btnSize = 18;\n" +
            "      for (var cand = 40; cand >= 18; cand--) {\n" +
            "        var hW = Math.max(cand + 4, Math.round(cand * 1.15));\n" +
            "        var used = padL + padR + 5 * innerGap + 2 * groupGap + 7 * cand + hW + 4;\n" +
            "        if (used <= innerW) {\n" +
            "          btnSize = cand;\n" +
            "          break;\n" +
            "        }\n" +
            "      }\n" +
            "      var heroW = Math.max(btnSize + 4, Math.round(btnSize * 1.15));\n" +
            "      var iconSize = Math.max(11, Math.min(18, Math.round(btnSize * 0.48)));\n" +
            "      var radius = btnSize >= 30 ? 10 : 8;\n" +
            "      var rootStyle = document.documentElement.style;\n" +
            "      rootStyle.setProperty('--dock-btn-size', btnSize + 'px');\n" +
            "      rootStyle.setProperty('--dock-icon-size', iconSize + 'px');\n"
        );
        sb.append(
            "      rootStyle.setProperty('--dock-hero-width', heroW + 'px');\n" +
            "      rootStyle.setProperty('--dock-inner-gap', innerGap + 'px');\n" +
            "      rootStyle.setProperty('--dock-group-gap', groupGap + 'px');\n" +
            "      rootStyle.setProperty('--dock-radius', radius + 'px');\n" +
            "      if (bottomDock) bottomDock.style.height = (btnSize + 16) + 'px';\n" +
            "      if (quickSpeedPill) {\n" +
            "        var isCompactVp = (effH < 240 || innerW < 260);\n" +
            "        quickSpeedPill.style.display = isCompactVp ? 'none' : 'flex';\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function handleWindowViewportChange() {\n" +
            "      captureScrollRatio();\n" +
            "      applyPrompterRotation(currentRotation);\n" +
            "      updateResponsiveDock();\n" +
            "      updateDynamicPadding();\n" +
            "      rebuildFocusItemsCache();\n" +
            "      restoreScrollRatio();\n" +
            "    }\n" +
            "    window.addEventListener('resize', handleWindowViewportChange);\n" +
            "    window.addEventListener('orientationchange', handleWindowViewportChange);\n" +
            "    setTimeout(handleWindowViewportChange, 50);\n" +
            "\n" +
            "    function openFullApp() {\n" +
            "      flushSaveAllSettings();\n" +
            "      clearAllTimers();\n" +
            "      if (window.AndroidPrompterBridge && window.AndroidPrompterBridge.openFullApp) {\n" +
            "        window.AndroidPrompterBridge.openFullApp();\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function closePrompter() {\n" +
            "      flushSaveAllSettings();\n" +
            "      clearAllTimers();\n" +
            "      if (window.AndroidPrompterBridge && window.AndroidPrompterBridge.closePrompter) {\n" +
            "        window.AndroidPrompterBridge.closePrompter();\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    let isPillDragging = false;\n" +
            "    let pillStartX = 0;\n" +
            "    let pillStartY = 0;\n" +
            "    let savedScrollTop = 0;\n" +
            "\n" +
            "    function handlePillTouchStart(e) {\n" +
            "      if (e.touches && e.touches.length > 0) {\n" +
            "        isPillDragging = true;\n" +
            "        pillStartX = e.touches[0].screenX;\n" +
            "        pillStartY = e.touches[0].screenY;\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function handlePillTouchMove(e) {\n" +
            "      if (!isPillDragging || !e.touches || e.touches.length === 0) return;\n" +
            "      e.preventDefault();\n" +
            "      const currentX = e.touches[0].screenX;\n" +
            "      const currentY = e.touches[0].screenY;\n" +
            "      const dx = currentX - pillStartX;\n" +
            "      const dy = currentY - pillStartY;\n" +
            "      pillStartX = currentX;\n" +
            "      pillStartY = currentY;\n" +
            "      if (window.AndroidPrompterBridge && window.AndroidPrompterBridge.moveDelta) {\n" +
            "        window.AndroidPrompterBridge.moveDelta(dx, dy);\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function handlePillTouchEnd() {\n" +
            "      if (isPillDragging) {\n" +
            "        isPillDragging = false;\n" +
            "        if (window.AndroidPrompterBridge && window.AndroidPrompterBridge.saveCurrentPosition) {\n" +
            "          window.AndroidPrompterBridge.saveCurrentPosition();\n" +
            "        }\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function toggleMinimize() {\n" +
            "      isMinimized = !isMinimized;\n" +
            "      if (isMinimized) {\n" +
            "        if (scrollContainer) savedScrollTop = scrollContainer.scrollTop;\n" +
            "        appContainer.style.display = 'none';\n"
        );
        sb.append(
            "        minimizedPill.style.display = 'flex';\n" +
            "        if (window.AndroidPrompterBridge && window.AndroidPrompterBridge.setMinimized) {\n" +
            "          window.AndroidPrompterBridge.setMinimized(true);\n" +
            "        }\n" +
            "      } else {\n" +
            "        minimizedPill.style.display = 'none';\n" +
            "        appContainer.style.display = 'flex';\n" +
            "        if (window.AndroidPrompterBridge && window.AndroidPrompterBridge.setMinimized) {\n" +
            "          window.AndroidPrompterBridge.setMinimized(false);\n" +
            "        }\n" +
            "        if (scrollContainer && savedScrollTop > 0) {\n" +
            "          requestAnimationFrame(function() {\n" +
            "            scrollContainer.scrollTop = savedScrollTop;\n" +
            "            virtualScrollTop = savedScrollTop;\n" +
            "          });\n" +
            "        }\n" +
            "      }\n" +
            "    }\n" +
            "\n" +
            "    function toggleSettings() {\n" +
            "      var isOpening = settingsPanel.style.display !== 'flex';\n" +
            "      if (isOpening && isPlaying) stopPlaying(true);\n" +
            "      settingsPanel.style.display = isOpening ? 'flex' : 'none';\n" +
            "      var sb = document.getElementById('settings-dock-btn');\n" +
            "      if (sb) sb.classList.toggle('active', isOpening);\n" +
            "      if (focusBadge) focusBadge.style.display = isOpening ? 'inline' : 'none';\n" +
            "      wakeHud();\n" +
            "    }\n" +
            "\n" +
            "    function updateFontSize(val) {\n" +
            "      captureScrollRatio();\n" +
            "      currentFontSize = Math.max(7, Math.min(48, Number(val) || 18));\n" +
            "      var fil = document.getElementById('font-size-inline-label');\n" +
            "      var fsSld = document.getElementById('font-size-slider');\n" +
            "      if (fil) fil.innerText = currentFontSize + 'px';\n" +
            "      if (fsSld && Number(fsSld.value) !== currentFontSize) fsSld.value = String(currentFontSize);\n" +
            "      if (quickFontVal) quickFontVal.innerText = String(currentFontSize);\n" +
            "      parseAndRenderScript();\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function stepQuickFontSize(delta) {\n" +
            "      wakeHud();\n" +
            "      updateFontSize(currentFontSize + delta);\n" +
            "    }\n" +
            "\n" +
            "    function updateLineHeight(val) {\n" +
            "      captureScrollRatio();\n" +
            "      currentLineHeight = normalizeLineHeightJs(val);\n" +
            "      var lbl = document.getElementById('line-height-label');\n" +
            "      if (lbl) lbl.innerText = currentLineHeight.toFixed(2) + 'x';\n" +
            "      parseAndRenderScript();\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function toggleCountdownSwitch(checked) {\n" +
            "      countdownSec = checked ? (countdownSec > 0 ? countdownSec : 3) : 0;\n" +
            "      const input = document.getElementById('cd-switch-input');\n" +
            "      if (input) input.checked = countdownSec > 0;\n" +
            "      document.getElementById('cd-label').innerText = countdownSec > 0 ? countdownSec + ' Detik' : 'Langsung';\n" +
            "      [0, 3, 5, 10].forEach(function(s) {\n" +
            "        const b = document.getElementById('cd-btn-' + s);\n" +
            "        if (b) b.classList.toggle('active', countdownSec === s);\n" +
            "      });\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function setCd(sec) {\n" +
            "      countdownSec = sec;\n" +
            "      const input = document.getElementById('cd-switch-input');\n" +
            "      if (input) input.checked = countdownSec > 0;\n" +
            "      document.getElementById('cd-label').innerText = countdownSec > 0 ? countdownSec + ' Detik' : 'Langsung';\n" +
            "      [0, 3, 5, 10].forEach(function(s) {\n" +
            "        const b = document.getElementById('cd-btn-' + s);\n" +
            "        if (b) b.classList.toggle('active', countdownSec === s);\n" +
            "      });\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function updateOpacity(val) {\n"
        );
        sb.append(
            "      currentOpacity = Math.max(10, Math.min(100, Number(val) || 85));\n" +
            "      var lbl = document.getElementById('op-label');\n" +
            "      if (lbl) lbl.innerText = currentOpacity + '%';\n" +
            "      if (appContainer) {\n" +
            "        appContainer.style.backgroundColor = 'rgba(' + currentBgRgb + ',' + (currentOpacity / 100.0) + ')';\n" +
            "      }\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function toggleFocusGuideSwitch(checked) {\n" +
            "      showFocus = !!checked;\n" +
            "      if (focusGuide) focusGuide.style.display = showFocus ? 'flex' : 'none';\n" +
            "      const input = document.getElementById('guide-switch-input');\n" +
            "      if (input) input.checked = showFocus;\n" +
            "      const slider = document.getElementById('focus-slider-input');\n" +
            "      if (slider) {\n" +
            "        slider.style.opacity = showFocus ? '1' : '0.4';\n" +
            "        slider.disabled = !showFocus;\n" +
            "      }\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function updateFocusPercent(val) {\n" +
            "      focusPercent = Math.max(5, Math.min(75, Number(val) || 12));\n" +
            "      if (focusGuide) focusGuide.style.top = focusPercent + '%';\n" +
            "      if (focusBadge) focusBadge.innerText = focusPercent + '%';\n" +
            "      const pctLabel = document.getElementById('focus-pct-label');\n" +
            "      if (pctLabel) pctLabel.innerText = focusPercent + '%';\n" +
            "      updateDynamicPadding();\n" +
            "      rebuildFocusItemsCache();\n" +
            "      scheduleFocusLineHighlight();\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    function toggleMirror() {\n" +
            "      isMirrored = !isMirrored;\n" +
            "      if (scriptContent) scriptContent.style.transform = isMirrored ? 'scaleX(-1)' : 'none';\n" +
            "      const mBtn = document.getElementById('mirror-btn');\n" +
            "      if (mBtn) mBtn.classList.toggle('active', isMirrored);\n" +
            "      scheduleSaveAllSettings();\n" +
            "    }\n" +
            "\n" +
            "    // Pinch-to-Zoom Ukuran Font Dua Jari\n" +
            "    let pinchStartDist = 0;\n" +
            "    let pinchStartFont = currentFontSize;\n" +
            "    if (contentArea) {\n" +
            "      contentArea.addEventListener('touchstart', function(e) {\n" +
            "        wakeHud();\n" +
            "        if (e.touches && e.touches.length === 2) {\n" +
            "          var dx = e.touches[0].clientX - e.touches[1].clientX;\n" +
            "          var dy = e.touches[0].clientY - e.touches[1].clientY;\n" +
            "          pinchStartDist = Math.hypot(dx, dy);\n" +
            "          pinchStartFont = currentFontSize;\n" +
            "        }\n" +
            "      }, { passive: true });\n" +
            "      contentArea.addEventListener('touchmove', function(e) {\n" +
            "        if (e.touches && e.touches.length === 2 && pinchStartDist > 10) {\n" +
            "          var dx = e.touches[0].clientX - e.touches[1].clientX;\n" +
            "          var dy = e.touches[0].clientY - e.touches[1].clientY;\n" +
            "          var dist = Math.hypot(dx, dy);\n" +
            "          var nextFs = Math.max(7, Math.min(48, Math.round(pinchStartFont * (dist / pinchStartDist))));\n" +
            "          if (nextFs !== currentFontSize) {\n" +
            "            updateFontSize(nextFs);\n" +
            "          }\n" +
            "        }\n" +
            "      }, { passive: true });\n" +
            "      contentArea.addEventListener('touchend', function(e) {\n" +
            "        if (!e.touches || e.touches.length < 2) pinchStartDist = 0;\n" +
            "      }, { passive: true });\n" +
            "    }\n" +
            "\n" +
            "    if (scrollContainer) {\n" +
            "      scrollContainer.addEventListener('scroll', function() {\n" +
            "        if (!isProgrammaticScroll) {\n" +
            "          virtualScrollTop = scrollContainer.scrollTop;\n" +
            "          applySubPixelTransform(0);\n" +
            "        }\n" +
            "        scheduleFocusLineHighlight();\n" +
            "      }, { passive: true });\n" +
            "    }\n"
        );
        sb.append(
            "\n" +
            "    applySurfaceColors();\n" +
            "    renderPresetsList();\n" +
            "    parseAndRenderScript();\n" +
            "    applyPrompterRotation(currentRotation);\n" +
            "    updateResponsiveDock();\n" +
            "    syncAllControlInputs();\n" +
            "  </script>\n" +
            "</body>\n" +
            "</html>"
        );
        return sb.toString();
    }
}
