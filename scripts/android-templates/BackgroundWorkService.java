package com.manuskrip.affiliatescript;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;

/**
 * Foreground Service (dataSync) untuk menjaga proses unggah file besar dan render video KataKlip
 * tetap aktif dengan WakeLock + WifiLock saat pengguna berpindah ke aplikasi lain.
 */
public class BackgroundWorkService extends Service {
    public static final String ACTION_START = "com.manuskrip.affiliatescript.ACTION_BG_WORK_START";
    public static final String ACTION_UPDATE = "com.manuskrip.affiliatescript.ACTION_BG_WORK_UPDATE";
    public static final String ACTION_STOP = "com.manuskrip.affiliatescript.ACTION_BG_WORK_STOP";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_DETAIL = "detail";
    public static final String EXTRA_PROGRESS = "progress";

    private static final String CHANNEL_ID = "clipcut_bg_work_channel";
    private static final int NOTIFICATION_ID = 1002;
    private static final long WAKE_LOCK_TIMEOUT_MS = 20L * 60L * 1000L;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private boolean foregroundStarted = false;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) {
            stopWorkAndSelf();
            return START_NOT_STICKY;
        }

        String rawTitle = intent != null ? intent.getStringExtra(EXTRA_TITLE) : null;
        String rawDetail = intent != null ? intent.getStringExtra(EXTRA_DETAIL) : null;
        int progress = intent != null ? intent.getIntExtra(EXTRA_PROGRESS, -1) : -1;

        String title = (rawTitle != null && !rawTitle.trim().isEmpty())
            ? rawTitle.trim()
            : "KataKlip Bekerja di Latar Belakang";
        String detail = (rawDetail != null && !rawDetail.trim().isEmpty())
            ? rawDetail.trim()
            : (progress >= 0 ? ("Progres " + Math.min(100, Math.max(0, progress)) + "%") : "Menjaga proses tetap aktif...");

        ensureLocksAcquired();
        Notification notification = buildNotification(title, detail, progress);

        if (!foregroundStarted || ACTION_START.equals(action)) {
            startForegroundCompat(notification);
            foregroundStarted = true;
        } else {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.notify(NOTIFICATION_ID, notification);
            }
        }

        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        releaseLocks();
        stopForegroundCompat();
        foregroundStarted = false;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void stopWorkAndSelf() {
        releaseLocks();
        stopForegroundCompat();
        foregroundStarted = false;
        stopSelf();
    }

    private void startForegroundCompat(Notification notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void stopForegroundCompat() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {
            // ignore
        }
    }

    private void ensureLocksAcquired() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "KataKlip::BackgroundWorkWakeLock");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS);
            }
        } catch (Exception ignored) {
            // ignore
        }

        try {
            if (wifiLock == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    int mode = WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    wifiLock = wm.createWifiLock(mode, "KataKlip::BackgroundWorkWifiLock");
                    wifiLock.setReferenceCounted(false);
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
            }
        } catch (Exception ignored) {
            // ignore
        }
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
            // ignore
        }
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Exception ignored) {
            // ignore
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Unggah & Render Latar Belakang",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Menjaga proses unggah footage dan render video KataKlip tetap berjalan saat pindah aplikasi.");
            channel.setShowBadge(false);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification(String title, String detail, int progress) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(detail)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setContentIntent(contentIntent);

        if (progress >= 0) {
            int bounded = Math.min(100, Math.max(0, progress));
            builder.setProgress(100, bounded, false);
        } else {
            builder.setProgress(100, 0, true);
        }

        return builder.build();
    }
}
