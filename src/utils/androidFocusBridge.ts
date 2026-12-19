/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type NativeFocusActionType = 'toggle_pause' | 'complete' | 'open_app' | 'stop';

export interface FloatingFocusPayload {
  title: string;
  formattedTime: string;
  secondsLeft: number;
  totalSeconds: number;
  phase: 'running' | 'break' | 'resting' | 'completed';
  halfwayReached: boolean;
  microMode?: boolean;
}

export interface AndroidDndStatus {
  supported: boolean;
  permissionGranted: boolean;
  active: boolean;
}

declare global {
  interface Window {
    __focusflowOnNativeAction?: (action: string) => void;
  }
}

function getBridge(): any | null {
  if (typeof window === 'undefined') return null;
  return (window as any).AndroidFloatingBridge || null;
}

export function isAndroidDndBridgeAvailable(): boolean {
  const b = getBridge();
  return Boolean(b && typeof b.setFocusDndActive === 'function');
}

export function getAndroidDndStatus(): AndroidDndStatus {
  const b = getBridge();
  if (!b || typeof b.isDndPermissionGranted !== 'function') {
    return { supported: false, permissionGranted: false, active: false };
  }
  try {
    const granted = Boolean(b.isDndPermissionGranted());
    const active = typeof b.isFocusDndActive === 'function' ? Boolean(b.isFocusDndActive()) : false;
    return { supported: true, permissionGranted: granted, active };
  } catch {
    return { supported: false, permissionGranted: false, active: false };
  }
}

export function openAndroidDndPermissionSettings(): boolean {
  const b = getBridge();
  if (!b || typeof b.openDndPermissionSettings !== 'function') return false;
  try {
    b.openDndPermissionSettings();
    return true;
  } catch {
    return false;
  }
}

export function setAndroidDndActive(active: boolean): {
  supported: boolean;
  applied: boolean;
  needsPermission: boolean;
} {
  const b = getBridge();
  if (!b || typeof b.setFocusDndActive !== 'function') {
    return { supported: false, applied: false, needsPermission: false };
  }
  try {
    const granted =
      typeof b.isDndPermissionGranted === 'function' ? Boolean(b.isDndPermissionGranted()) : false;
    if (active && !granted) {
      return { supported: true, applied: false, needsPermission: true };
    }
    const ok = Boolean(b.setFocusDndActive(active));
    return { supported: true, applied: ok, needsPermission: false };
  } catch {
    return { supported: true, applied: false, needsPermission: false };
  }
}

export function isAndroidFloatingFocusAvailable(): boolean {
  const b = getBridge();
  return Boolean(b && typeof b.startFloatingFocusService === 'function');
}

export function hasAndroidOverlayPermission(): boolean {
  const b = getBridge();
  if (!b || typeof b.hasOverlayPermission !== 'function') return false;
  try {
    return Boolean(b.hasOverlayPermission());
  } catch {
    return false;
  }
}

export function requestAndroidOverlayPermission(): boolean {
  const b = getBridge();
  if (!b || typeof b.requestOverlayPermission !== 'function') return false;
  try {
    b.requestOverlayPermission();
    return true;
  } catch {
    return false;
  }
}

export function startOrUpdateAndroidFloatingFocus(payload: FloatingFocusPayload): boolean {
  const b = getBridge();
  if (!b || typeof b.startFloatingFocusService !== 'function') return false;
  try {
    const json = JSON.stringify({
      title: String(payload.title || 'Sesi Fokus KataKlip').slice(0, 64),
      formattedTime: payload.formattedTime,
      secondsLeft: Math.max(0, Math.round(payload.secondsLeft)),
      totalSeconds: Math.max(1, Math.round(payload.totalSeconds)),
      phase: payload.phase,
      halfwayReached: Boolean(payload.halfwayReached),
      microMode: Boolean(payload.microMode),
    });
    b.startFloatingFocusService(json);
    return true;
  } catch {
    return false;
  }
}

export function stopAndroidFloatingFocus(): void {
  const b = getBridge();
  if (!b || typeof b.stopFloatingFocusService !== 'function') return;
  try {
    b.stopFloatingFocusService();
  } catch {
    // ignore
  }
}

export function subscribeNativeFocusActions(
  handler: (action: NativeFocusActionType) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const previous = window.__focusflowOnNativeAction;
  window.__focusflowOnNativeAction = (rawAction: string) => {
    if (
      rawAction === 'toggle_pause' ||
      rawAction === 'complete' ||
      rawAction === 'open_app' ||
      rawAction === 'stop'
    ) {
      handler(rawAction);
    }
  };
  return () => {
    if (window.__focusflowOnNativeAction !== undefined) {
      window.__focusflowOnNativeAction = previous;
    }
  };
}

// =========================================================================
// Web Document Picture-in-Picture Floating Focus Window (Desktop Chromium)
// =========================================================================

let activePipWindow: Window | null = null;
let pipActionHandler: ((action: NativeFocusActionType) => void) | null = null;

function getDocumentPip(): any | null {
  if (typeof window === 'undefined') return null;
  return (window as any).documentPictureInPicture || null;
}

export function isDocumentPipSupported(): boolean {
  const pip = getDocumentPip();
  return Boolean(pip && typeof pip.requestWindow === 'function');
}

export function isWebFloatingFocusOpen(): boolean {
  return Boolean(activePipWindow && !activePipWindow.closed);
}

export function closeWebFloatingFocusWindow(): void {
  try {
    if (activePipWindow && !activePipWindow.closed) {
      activePipWindow.close();
    }
  } catch {
    // ignore
  }
  activePipWindow = null;
}

export function updateWebFloatingFocusWindow(payload: FloatingFocusPayload): void {
  if (!activePipWindow || activePipWindow.closed) return;
  const doc = activePipWindow.document;
  const timeEl = doc.getElementById('kk-pip-time');
  const titleEl = doc.getElementById('kk-pip-title');
  const statusEl = doc.getElementById('kk-pip-status');
  const pauseBtn = doc.getElementById('kk-pip-pause');
  const barEl = doc.getElementById('kk-pip-bar');

  const isPaused = payload.phase === 'break';
  const isDone = payload.phase === 'completed';
  const isResting = payload.phase === 'resting';

  const accentColor = isDone
    ? '#10B981'
    : isResting
    ? '#0D9488'
    : isPaused
    ? '#F59E0B'
    : payload.halfwayReached
    ? '#EA580C'
    : '#1677FF';

  if (timeEl) {
    timeEl.textContent = payload.formattedTime;
    (timeEl as HTMLElement).style.color = isDone ? '#059669' : '#0F1E45';
  }
  if (titleEl) {
    titleEl.textContent = payload.title || 'Fokus KataKlip';
  }
  if (statusEl) {
    statusEl.textContent = isDone
      ? 'Selesai'
      : isResting
      ? 'Istirahat'
      : isPaused
      ? 'Dijeda'
      : payload.halfwayReached
      ? 'Sudah Lewat 50% · Tetap Fokus'
      : payload.microMode
      ? 'Mulai 5 Menit'
      : 'Fokus Aktif';
    (statusEl as HTMLElement).style.color = accentColor;
  }
  if (pauseBtn) {
    pauseBtn.textContent = isPaused ? 'Lanjut' : 'Jeda';
  }
  if (barEl) {
    const pct = Math.min(
      100,
      Math.max(0, ((payload.totalSeconds - payload.secondsLeft) / payload.totalSeconds) * 100)
    );
    (barEl as HTMLElement).style.width = `${pct}%`;
    (barEl as HTMLElement).style.backgroundColor = accentColor;
  }
}

export async function openWebFloatingFocusWindow(
  payload: FloatingFocusPayload,
  onAction: (action: NativeFocusActionType) => void
): Promise<boolean> {
  if (!isDocumentPipSupported()) return false;
  pipActionHandler = onAction;

  if (activePipWindow && !activePipWindow.closed) {
    updateWebFloatingFocusWindow(payload);
    try {
      activePipWindow.focus();
    } catch {
      // ignore
    }
    return true;
  }

  try {
    const pip = getDocumentPip();
    if (!pip) return false;
    const pipWin: Window = await pip.requestWindow({
      width: 280,
      height: 158,
    });
    activePipWindow = pipWin;
    pipWin.addEventListener('pagehide', () => {
      activePipWindow = null;
    });

    const doc = pipWin.document;
    doc.title = 'Fokus KataKlip';
    doc.body.style.margin = '0';
    doc.body.style.fontFamily =
      '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    doc.body.style.background = '#F8FAFC';
    doc.body.style.color = '#0F1E45';
    doc.body.style.overflow = 'hidden';

    const root = doc.createElement('div');
    root.style.cssText =
      'display:flex;flex-direction:column;justify-content:space-between;height:100vh;padding:12px 14px;box-sizing:border-box;position:relative;';

    const top = doc.createElement('div');
    top.style.cssText = 'display:flex;align-items:flex-start;justify-content:space-between;gap:8px;';

    const info = doc.createElement('div');
    info.style.cssText = 'min-width:0;flex:1;';

    const status = doc.createElement('div');
    status.id = 'kk-pip-status';
    status.style.cssText =
      'font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#1677FF;';

    const title = doc.createElement('div');
    title.id = 'kk-pip-title';
    title.style.cssText =
      'font-size:12px;font-weight:700;color:#0F1E45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;';

    info.appendChild(status);
    info.appendChild(title);

    const time = doc.createElement('div');
    time.id = 'kk-pip-time';
    time.style.cssText =
      'font-size:26px;font-weight:800;font-variant-numeric:tabular-nums;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;line-height:1;color:#0F1E45;flex-shrink:0;';

    top.appendChild(info);
    top.appendChild(time);

    const actions = doc.createElement('div');
    actions.style.cssText = 'display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:10px;';

    const makeBtn = (id: string, label: string, bg: string, fg: string, action: NativeFocusActionType) => {
      const btn = doc.createElement('button');
      btn.id = id;
      btn.type = 'button';
      btn.textContent = label;
      btn.style.cssText = `height:34px;border:none;border-radius:10px;background:${bg};color:${fg};font-size:12px;font-weight:700;cursor:pointer;`;
      btn.addEventListener('click', () => {
        if (action === 'open_app') {
          try {
            window.focus();
          } catch {
            // ignore
          }
        }
        pipActionHandler?.(action);
      });
      return btn;
    };

    actions.appendChild(makeBtn('kk-pip-pause', 'Jeda', '#E2E8F0', '#0F1E45', 'toggle_pause'));
    actions.appendChild(makeBtn('kk-pip-done', 'Selesai', '#10B981', '#FFFFFF', 'complete'));
    actions.appendChild(makeBtn('kk-pip-back', 'KataKlip', '#1677FF', '#FFFFFF', 'open_app'));

    const track = doc.createElement('div');
    track.style.cssText =
      'position:absolute;left:0;right:0;bottom:0;height:4px;background:#E2E8F0;';
    const bar = doc.createElement('div');
    bar.id = 'kk-pip-bar';
    bar.style.cssText = 'height:100%;width:0%;background:#1677FF;transition:width 400ms ease;';
    track.appendChild(bar);

    root.appendChild(top);
    root.appendChild(actions);
    root.appendChild(track);
    doc.body.appendChild(root);

    updateWebFloatingFocusWindow(payload);
    return true;
  } catch {
    return false;
  }
}
