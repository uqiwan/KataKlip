import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getMicrophonePermissionStatus,
  hasAndroidMicBridge,
  openAndroidMicrophoneSettings,
  requestAndroidMicrophonePermission,
} from './androidMicrophonePermission';

function setupAndroidBridge(bridgeMock?: Record<string, any>) {
  (globalThis as any).window = {
    location: { protocol: 'capacitor:' },
    Capacitor: { isNativePlatform: () => true },
    AndroidFloatingBridge: bridgeMock,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };
}

function cleanupWindow() {
  delete (globalThis as any).window;
}

test('hasAndroidMicBridge detects Android mic bridge methods accurately', () => {
  try {
    setupAndroidBridge(undefined);
    assert.equal(hasAndroidMicBridge(), false);

    setupAndroidBridge({ checkOverlayPermission: () => true });
    assert.equal(hasAndroidMicBridge(), false);

    setupAndroidBridge({
      hasMicrophonePermission: () => false,
      requestMicrophonePermission: () => {},
      openMicrophoneSettings: () => {},
    });
    assert.equal(hasAndroidMicBridge(), true);
  } finally {
    cleanupWindow();
  }
});

test('getMicrophonePermissionStatus reflects native bridge statuses', async () => {
  try {
    setupAndroidBridge({
      hasMicrophonePermission: () => true,
      getMicrophonePermissionStatus: () => 'denied',
    });
    assert.equal(await getMicrophonePermissionStatus(), 'granted');

    setupAndroidBridge({
      hasMicrophonePermission: () => false,
      getMicrophonePermissionStatus: () => 'permanently_denied',
    });
    assert.equal(await getMicrophonePermissionStatus(), 'permanently_denied');

    setupAndroidBridge({
      hasMicrophonePermission: () => false,
      getMicrophonePermissionStatus: () => 'prompt',
    });
    assert.equal(await getMicrophonePermissionStatus(), 'prompt');
  } finally {
    cleanupWindow();
  }
});

test('requestAndroidMicrophonePermission resolves granted/denied via native callback', async () => {
  try {
    setupAndroidBridge({
      hasMicrophonePermission: () => false,
      getMicrophonePermissionStatus: () => 'denied',
      requestMicrophonePermission: () => {
        (globalThis as any).window.__onAndroidMicPermissionStatus?.('denied');
        (globalThis as any).window.__onAndroidMicPermissionResult?.(false);
      },
    });
    const deniedResult = await requestAndroidMicrophonePermission();
    assert.deepEqual(deniedResult, { granted: false, status: 'denied' });

    setupAndroidBridge({
      hasMicrophonePermission: () => false,
      getMicrophonePermissionStatus: () => 'granted',
      requestMicrophonePermission: () => {
        (globalThis as any).window.__onAndroidMicPermissionStatus?.('granted');
        (globalThis as any).window.__onAndroidMicPermissionResult?.(true);
      },
    });
    const grantedResult = await requestAndroidMicrophonePermission();
    assert.deepEqual(grantedResult, { granted: true, status: 'granted' });
  } finally {
    cleanupWindow();
  }
});

test('openAndroidMicrophoneSettings invokes primary or fallback settings method', () => {
  try {
    let called = '';
    setupAndroidBridge({
      openMicrophoneSettings: () => {
        called = 'openMicrophoneSettings';
      },
    });
    assert.equal(openAndroidMicrophoneSettings(), true);
    assert.equal(called, 'openMicrophoneSettings');

    called = '';
    setupAndroidBridge({
      openAppDetailsSettings: () => {
        called = 'openAppDetailsSettings';
      },
    });
    assert.equal(openAndroidMicrophoneSettings(), true);
    assert.equal(called, 'openAppDetailsSettings');
  } finally {
    cleanupWindow();
  }
});
