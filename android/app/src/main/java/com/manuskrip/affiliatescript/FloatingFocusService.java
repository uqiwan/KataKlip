package com.manuskrip.affiliatescript;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

/**
 * Layanan Foreground ringan untuk Kapsul Kontrol Fokus Melayang (Always-on-Top Pill).
 * Menampilkan sisa waktu, indikator warna setengah jalan, dan kontrol cepat Jeda/Selesai/Kembali
 * di atas aplikasi lain seperti TikTok, Shopee, Kamera, dan CapCut.
 */
public class FloatingFocusService extends Service {
    public static final String ACTION_UPDATE = "com.manuskrip.affiliatescript.FOCUS_UPDATE";
    public static final String ACTION_TOGGLE_PAUSE = "com.manuskrip.affiliatescript.FOCUS_TOGGLE_PAUSE";
    public static final String ACTION_COMPLETE = "com.manuskrip.affiliatescript.FOCUS_COMPLETE";
    public static final String ACTION_OPEN_APP = "com.manuskrip.affiliatescript.FOCUS_OPEN_APP";
    public static final String ACTION_STOP = "com.manuskrip.affiliatescript.FOCUS_STOP";
    public static final String EXTRA_PAYLOAD = "focus_payload_json";

    private static final String CHANNEL_ID = "kataklip_focus_channel";
    private static final int NOTIFICATION_ID = 1002;

    private WindowManager windowManager;
    private WindowManager.LayoutParams params;
    private LinearLayout rootContainer;
    private LinearLayout pillRow;
    private View statusDot;
    private TextView timeView;
    private LinearLayout expandedPanel;
    private TextView titleView;
    private TextView pauseBtn;
    private boolean isExpanded = false;
    private boolean isForegroundStarted = false;

    private String currentTitle = "Sesi Fokus KataKlip";
    private String currentTime = "25:00";
    private String currentPhase = "running";
    private boolean currentHalfway = false;
    private boolean currentMicro = false;

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_UPDATE;

        if (ACTION_STOP.equals(action)) {
            MainActivity.dispatchFocusActionToWeb("stop");
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_TOGGLE_PAUSE.equals(action)) {
            MainActivity.dispatchFocusActionToWeb("toggle_pause");
            return START_STICKY;
        }
        if (ACTION_COMPLETE.equals(action)) {
            MainActivity.dispatchFocusActionToWeb("complete");
            return START_STICKY;
        }
        if (ACTION_OPEN_APP.equals(action)) {
            bringMainAppToFront("open_app");
            return START_STICKY;
        }

        if (intent != null && intent.hasExtra(EXTRA_PAYLOAD)) {
            parsePayload(intent.getStringExtra(EXTRA_PAYLOAD));
        }

        ensureForegroundNotification();

        if (canDrawOverlays()) {
            ensureOverlayCreated();
            renderState();
        }

        return START_STICKY;
    }

    private void parsePayload(String jsonStr) {
        if (jsonStr == null || jsonStr.trim().isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(jsonStr);
            currentTitle = obj.optString("title", currentTitle);
            currentTime = obj.optString("formattedTime", currentTime);
            currentPhase = obj.optString("phase", currentPhase);
            currentHalfway = obj.optBoolean("halfwayReached", false);
            currentMicro = obj.optBoolean("microMode", false);
        } catch (Exception ignored) {}
    }

    private boolean canDrawOverlays() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.canDrawOverlays(this);
        }
        return true;
    }

    private void ensureOverlayCreated() {
        if (rootContainer != null || windowManager == null) return;

        int windowType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                windowType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.END;
        params.x = dp(12);
        params.y = dp(96);

        rootContainer = new LinearLayout(this);
        rootContainer.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#E60F1E45"));
        bg.setCornerRadius(dp(18));
        bg.setStroke(dp(1), Color.parseColor("#55FFFFFF"));
        rootContainer.setBackground(bg);
        rootContainer.setElevation(dp(8));

        // Collapsed Pill Row
        pillRow = new LinearLayout(this);
        pillRow.setOrientation(LinearLayout.HORIZONTAL);
        pillRow.setGravity(Gravity.CENTER_VERTICAL);
        pillRow.setPadding(dp(12), dp(8), dp(12), dp(8));

        statusDot = new View(this);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(8), dp(8));
        dotLp.rightMargin = dp(7);
        statusDot.setLayoutParams(dotLp);

        timeView = new TextView(this);
        timeView.setTextColor(Color.WHITE);
        timeView.setTextSize(14f);
        timeView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);

        pillRow.addView(statusDot);
        pillRow.addView(timeView);
        rootContainer.addView(pillRow);

        // Expandable Mini Control Panel
        expandedPanel = new LinearLayout(this);
        expandedPanel.setOrientation(LinearLayout.VERTICAL);
        expandedPanel.setPadding(dp(12), 0, dp(12), dp(10));
        expandedPanel.setVisibility(View.GONE);

        titleView = new TextView(this);
        titleView.setTextColor(Color.parseColor("#E2E8F0"));
        titleView.setTextSize(11f);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        titleView.setMaxWidth(dp(188));
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        titleLp.bottomMargin = dp(8);
        titleView.setLayoutParams(titleLp);
        expandedPanel.addView(titleView);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);

        pauseBtn = makeChipButton("Jeda", "#334155", Color.WHITE);
        pauseBtn.setOnClickListener(v -> MainActivity.dispatchFocusActionToWeb("toggle_pause"));

        TextView doneBtn = makeChipButton("Selesai", "#10B981", Color.WHITE);
        doneBtn.setOnClickListener(v -> MainActivity.dispatchFocusActionToWeb("complete"));

        TextView backBtn = makeChipButton("Buka", "#1677FF", Color.WHITE);
        backBtn.setOnClickListener(v -> bringMainAppToFront("open_app"));

        TextView closeBtn = makeChipButton("✕", "#475569", Color.parseColor("#E2E8F0"));
        closeBtn.setOnClickListener(v -> stopSelf());

        LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        bLp.rightMargin = dp(5);
        btnRow.addView(pauseBtn, bLp);

        LinearLayout.LayoutParams dLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        dLp.rightMargin = dp(5);
        btnRow.addView(doneBtn, dLp);

        LinearLayout.LayoutParams kLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        kLp.rightMargin = dp(5);
        btnRow.addView(backBtn, kLp);

        btnRow.addView(closeBtn);
        expandedPanel.addView(btnRow);
        rootContainer.addView(expandedPanel);

        attachDragAndTapListener(pillRow);

        try {
            windowManager.addView(rootContainer, params);
        } catch (Exception ignored) {
            rootContainer = null;
        }
    }

    private TextView makeChipButton(String label, String bgHex, int fgColor) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextSize(11f);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setTextColor(fgColor);
        tv.setPadding(dp(9), dp(6), dp(9), dp(6));
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(Color.parseColor(bgHex));
        shape.setCornerRadius(dp(9));
        tv.setBackground(shape);
        return tv;
    }

    private void attachDragAndTapListener(View target) {
        target.setOnTouchListener(new View.OnTouchListener() {
            private int startX, startY;
            private float touchX, touchY;
            private boolean moved = false;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (params == null || windowManager == null) return false;
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        startX = params.x;
                        startY = params.y;
                        touchX = event.getRawX();
                        touchY = event.getRawY();
                        moved = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = touchX - event.getRawX(); // Gravity.END reverses X
                        float dy = event.getRawY() - touchY;
                        if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) {
                            moved = true;
                        }
                        DisplayMetrics dm = getResources().getDisplayMetrics();
                        params.x = Math.max(dp(4), Math.min(dm.widthPixels - dp(80), startX + Math.round(dx)));
                        params.y = Math.max(dp(24), Math.min(dm.heightPixels - dp(120), startY + Math.round(dy)));
                        try {
                            windowManager.updateViewLayout(rootContainer, params);
                        } catch (Exception ignored) {}
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (!moved) {
                            isExpanded = !isExpanded;
                            if (expandedPanel != null) {
                                expandedPanel.setVisibility(isExpanded ? View.VISIBLE : View.GONE);
                            }
                        }
                        return true;
                    default:
                        return false;
                }
            }
        });
    }

    private int resolveAccentColor() {
        if ("completed".equals(currentPhase)) return Color.parseColor("#10B981");
        if ("resting".equals(currentPhase)) return Color.parseColor("#14B8A6");
        if ("break".equals(currentPhase)) return Color.parseColor("#F59E0B");
        if (currentHalfway) return Color.parseColor("#FB923C");
        return Color.parseColor("#38BDF8");
    }

    private void renderState() {
        if (rootContainer == null) return;
        int accent = resolveAccentColor();

        GradientDrawable dotShape = new GradientDrawable();
        dotShape.setShape(GradientDrawable.OVAL);
        dotShape.setColor(accent);
        statusDot.setBackground(dotShape);

        timeView.setText(currentTime);
        String prefix = currentMicro && "running".equals(currentPhase) ? "5m · " : "";
        String suffix = currentHalfway && "running".equals(currentPhase) ? " (50%+)" : "";
        titleView.setText(prefix + currentTitle + suffix);
        pauseBtn.setText("break".equals(currentPhase) ? "Lanjut" : "Jeda");
    }

    private void bringMainAppToFront(String focusAction) {
        Intent appIntent = new Intent(this, MainActivity.class);
        appIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        appIntent.putExtra("focus_action", focusAction);
        try {
            startActivity(appIntent);
        } catch (Exception ignored) {}
        MainActivity.dispatchFocusActionToWeb(focusAction);
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "KataKlip Kontrol Fokus",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Notifikasi persisten & kontrol cepat sesi fokus KataKlip");
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private PendingIntent makeActionPendingIntent(String action, int reqCode) {
        Intent i = new Intent(this, FloatingFocusService.class);
        i.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getService(this, reqCode, i, flags);
    }

    private void ensureForegroundNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        openIntent.putExtra("focus_action", "open_app");
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentPi = PendingIntent.getActivity(this, 200, openIntent, piFlags);

        String stateLabel = "break".equals(currentPhase)
                ? "Dijeda"
                : "resting".equals(currentPhase)
                ? "Istirahat"
                : "completed".equals(currentPhase)
                ? "Selesai"
                : currentHalfway
                ? "Lewat 50% · Tetap Fokus"
                : "Fokus Aktif";

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(currentTime + " · " + stateLabel)
                .setContentText(currentTitle)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(contentPi)
                .addAction(0, "break".equals(currentPhase) ? "Lanjut" : "Jeda", makeActionPendingIntent(ACTION_TOGGLE_PAUSE, 201))
                .addAction(0, "Selesai", makeActionPendingIntent(ACTION_COMPLETE, 202))
                .addAction(0, "Kembali", makeActionPendingIntent(ACTION_OPEN_APP, 203));

        Notification notification = builder.build();

        if (!isForegroundStarted) {
            isForegroundStarted = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } else {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, notification);
            }
        }
    }

    @Override
    public void onDestroy() {
        try {
            if (rootContainer != null && windowManager != null) {
                windowManager.removeView(rootContainer);
            }
        } catch (Exception ignored) {}
        rootContainer = null;
        super.onDestroy();
    }
}
