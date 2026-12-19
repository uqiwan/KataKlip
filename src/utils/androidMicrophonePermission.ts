/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { isMobileApp } from './api';

export type MicPermissionStatus = 'granted' | 'prompt' | 'denied' | 'permanently_denied';

interface AndroidMicBridge {
  hasMicrophonePermission?: () => boolean;
  getMicrophonePermissionStatus?: () => string;
  requestMicrophonePermission?: () => void;
  openMicrophoneSettings?: () => void;
  openAppDetailsSettings?: () => void;
}

function getBridge(): AndroidMicBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as any).AndroidFloatingBridge as AndroidMicBridge | undefined;
}

export function hasAndroidMicBridge(): boolean {
  if (!isMobileApp()) return false;
  const bridge = getBridge();
  return Boolean(
    bridge &&
      (typeof bridge.requestMicrophonePermission === 'function' ||
        typeof bridge.hasMicrophonePermission === 'function' ||
        typeof bridge.openMicrophoneSettings === 'function' ||
        typeof bridge.openAppDetailsSettings === 'function')
  );
}

function normalizeStatus(raw?: string): MicPermissionStatus {
  if (raw === 'granted' || raw === 'permanently_denied' || raw === 'denied' || raw === 'prompt') {
    return raw;
  }
  return 'prompt';
}

export async function getMicrophonePermissionStatus(): Promise<MicPermissionStatus> {
  const bridge = getBridge();
  if (isMobileApp() && bridge) {
    try {
      if (typeof bridge.hasMicrophonePermission === 'function' && bridge.hasMicrophonePermission()) {
        return 'granted';
      }
      if (typeof bridge.getMicrophonePermissionStatus === 'function') {
        return normalizeStatus(bridge.getMicrophonePermissionStatus());
      }
    } catch {
      // ignore and fall through
    }
  }

  if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
    try {
      const result = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      if (result.state === 'granted') return 'granted';
      if (result.state === 'denied') return 'denied';
      return 'prompt';
    } catch {
      // Safari / some Android WebViews throw on permissions.query('microphone')
    }
  }

  return 'prompt';
}

export function requestAndroidMicrophonePermission(): Promise<{
  granted: boolean;
  status: MicPermissionStatus;
}> {
  return new Promise((resolve) => {
    const bridge = getBridge();
    if (!bridge) {
      resolve({ granted: false, status: 'prompt' });
      return;
    }

    if (typeof bridge.hasMicrophonePermission === 'function' && bridge.hasMicrophonePermission()) {
      resolve({ granted: true, status: 'granted' });
      return;
    }

    if (typeof bridge.requestMicrophonePermission !== 'function') {
      resolve({ granted: false, status: 'prompt' });
      return;
    }

    let settled = false;
    let latestStatus: MicPermissionStatus | null = null;

    const cleanup = () => {
      if (typeof window !== 'undefined') {
        delete (window as any).__onAndroidMicPermissionResult;
        delete (window as any).__onAndroidMicPermissionStatus;
      }
    };

    const finish = (granted: boolean, status?: MicPermissionStatus) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      const resolvedStatus: MicPermissionStatus =
        status || latestStatus || (granted ? 'granted' : 'denied');
      resolve({ granted, status: resolvedStatus });
    };

    const timer = window.setTimeout(() => {
      let currentStatus: MicPermissionStatus = 'prompt';
      let hasPerm = false;
      try {
        hasPerm = Boolean(bridge.hasMicrophonePermission?.());
        if (hasPerm) {
          currentStatus = 'granted';
        } else if (typeof bridge.getMicrophonePermissionStatus === 'function') {
          currentStatus = normalizeStatus(bridge.getMicrophonePermissionStatus());
        }
      } catch {}
      finish(hasPerm, currentStatus);
    }, 30000);

    (window as any).__onAndroidMicPermissionStatus = (statusStr: string) => {
      latestStatus = normalizeStatus(statusStr);
    };

    (window as any).__onAndroidMicPermissionResult = (granted: boolean) => {
      let finalStatus: MicPermissionStatus = latestStatus || (granted ? 'granted' : 'denied');
      if (!granted && typeof bridge.getMicrophonePermissionStatus === 'function') {
        try {
          finalStatus = normalizeStatus(bridge.getMicrophonePermissionStatus());
        } catch {}
      }
      finish(Boolean(granted), finalStatus);
    };

    try {
      bridge.requestMicrophonePermission();
    } catch {
      finish(false, 'denied');
    }
  });
}

export function openAndroidMicrophoneSettings(): boolean {
  const bridge = getBridge();
  if (!bridge) return false;
  try {
    if (typeof bridge.openMicrophoneSettings === 'function') {
      bridge.openMicrophoneSettings();
      return true;
    }
    if (typeof bridge.openAppDetailsSettings === 'function') {
      bridge.openAppDetailsSettings();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function hasAndroidCameraBridge(): boolean {
  if (!isMobileApp()) return false;
  const bridge = getBridge() as any;
  return Boolean(
    bridge &&
      (typeof bridge.requestCameraPermission === 'function' ||
        typeof bridge.hasCameraPermission === 'function')
  );
}

export function requestAndroidCameraPermission(): Promise<boolean> {
  return new Promise((resolve) => {
    const bridge = getBridge() as any;
    if (!bridge) {
      resolve(false);
      return;
    }

    try {
      if (typeof bridge.hasCameraPermission === 'function' && bridge.hasCameraPermission()) {
        resolve(true);
        return;
      }
      if (typeof bridge.requestCameraPermission !== 'function') {
        resolve(false);
        return;
      }
    } catch {
      resolve(false);
      return;
    }

    let settled = false;
    const finish = (granted: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (typeof window !== 'undefined') {
        delete (window as any).__onAndroidCameraPermissionResult;
      }
      resolve(Boolean(granted));
    };

    const timer = window.setTimeout(() => {
      try {
        finish(Boolean(bridge.hasCameraPermission?.()));
      } catch {
        finish(false);
      }
    }, 30000);

    (window as any).__onAndroidCameraPermissionResult = (granted: boolean) => {
      finish(Boolean(granted));
    };

    try {
      bridge.requestCameraPermission();
    } catch {
      finish(false);
    }
  });
}

