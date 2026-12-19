/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import type { Rencana, SlotRencana } from '../types/clipcut';
import {
  applyOptimisticDelete,
  applyOptimisticLock,
  applyOptimisticReorder,
  applyOptimisticSplit,
  applyOptimisticSwap,
  applyOptimisticTrim,
  computeMagneticTrimSnap,
  extractVoNarrationMarkers,
  findSlotAtTime,
  formatTimecode,
  isVideoMp4OrMovFile,
  partitionVideoMp4MovFiles,
  resolveLiveOverlaysAtTime,
  resolveOverlayNormalizedPosition,
} from './clipcutTimelineHelpers';

function makeSlot(idx: number, overrides: Partial<SlotRencana> = {}): SlotRencana {
  return {
    indeks: idx,
    mulai: idx * 2,
    akhir: idx * 2 + 2,
    durasi: 2,
    teks_asli: `Kalimat adegan ${idx + 1} yang cukup jelas untuk subtitle`,
    teks_terjemahan: '',
    padat: false,
    video_id: idx + 1,
    video_file: `clip_${idx + 1}.mp4`,
    video_path: `/tmp/clip_${idx + 1}.mp4`,
    sumber_mulai: 1,
    sumber_durasi: 2,
    faktor_slowmo: 1,
    arah_zoom: 'in',
    kekuatan_zoom: 0.05,
    jenis_bidikan: 'close',
    isi_utama: 'produk',
    peran_alur: 'Demo',
    alasan: 'Cocok',
    label_bukti: [],
    terkunci: false,
    ...overrides,
  };
}

function makeRencana(): Rencana {
  return {
    proyek: 'c:test:v1',
    audio: 'vo.mp3',
    durasi_audio: 6,
    produk: {
      nama_produk: 'Serum',
      kategori_produk: 'Skincare',
      daftar_bukti: [],
      hook_text: 'Jangan skip!',
      cta_text: 'Cek Keranjang',
      preset: null,
    },
    pengaturan: {},
    video_sumber: [
      { id: 1, file: 'clip_1.mp4', path: '/tmp/clip_1.mp4', durasi: 10 },
      { id: 2, file: 'clip_2.mp4', path: '/tmp/clip_2.mp4', durasi: 8 },
      { id: 3, file: 'clip_3.mp4', path: '/tmp/clip_3.mp4', durasi: 12 },
    ],
    slot: [makeSlot(0), makeSlot(1), makeSlot(2)],
  };
}

test('applyOptimisticSwap replaces clip source & timestamp while preserving timeline sync', () => {
  const ren = makeRencana();
  const next = applyOptimisticSwap(ren, 1, {
    video_id: 3,
    video_file: 'clip_3.mp4',
    sumber_mulai: 4.5,
    sumber_durasi: 2.2,
    alasan: 'Visual lebih fokus',
  });

  assert.equal(next.slot[1].video_id, 3);
  assert.equal(next.slot[1].video_file, 'clip_3.mp4');
  assert.equal(next.slot[1].sumber_mulai, 4.5);
  assert.equal(next.slot[2].akhir, 6);
});

test('applyOptimisticTrim adjusts left sumber_mulai and right durasi cleanly', () => {
  const ren = makeRencana();
  const leftTrim = applyOptimisticTrim(ren, 0, 'left', 1.5);
  assert.equal(leftTrim.sumberMulai, 2.5);
  assert.equal(leftTrim.nextRencana.slot[0].sumber_mulai, 2.5);

  const rightTrim = applyOptimisticTrim(ren, 0, 'right', 0.8);
  assert.equal(rightTrim.durasi, 2.8);
  assert.equal(rightTrim.nextRencana.slot[0].akhir, 2.8);
  assert.equal(rightTrim.nextRencana.slot[1].mulai, 2.8);
  assert.equal(rightTrim.nextRencana.slot[1].durasi, 1.2);
});

test('applyOptimisticReorder, Lock, and Delete maintain contiguous timings', () => {
  const ren = makeRencana();
  const reordered = applyOptimisticReorder(ren, 0, 2);
  assert.deepEqual(
    reordered.slot.map((s) => s.video_file),
    ['clip_2.mp4', 'clip_3.mp4', 'clip_1.mp4']
  );
  assert.deepEqual(
    reordered.slot.map((s) => s.indeks),
    [0, 1, 2]
  );

  const locked = applyOptimisticLock(reordered, 1, true);
  assert.equal(locked.slot[1].terkunci, true);

  const deleted = applyOptimisticDelete(locked, 1);
  assert.equal(deleted.slot.length, 2);
  assert.equal(deleted.slot[0].durasi, 4);
  assert.equal(deleted.slot[1].akhir, 6);
});

test('applyOptimisticSplit divides one slot into two contiguous halves with updated source start', () => {
  const ren = makeRencana();
  const { nextRencana, splitOk } = applyOptimisticSplit(ren, 1, 0.8);
  assert.equal(splitOk, true);
  assert.equal(nextRencana.slot.length, 4);
  assert.ok(Math.abs(nextRencana.slot[1].durasi - 0.8) < 0.01);
  assert.ok(Math.abs(nextRencana.slot[2].durasi - 1.2) < 0.01);
  assert.ok(Math.abs(nextRencana.slot[2].sumber_mulai - 1.8) < 0.01);
  assert.equal(nextRencana.slot[3].akhir, 6);

  const tooShort = makeRencana();
  tooShort.slot[0].durasi = 0.6;
  const blocked = applyOptimisticSplit(tooShort, 0, 0.3);
  assert.equal(blocked.splitOk, false);
  assert.equal(blocked.nextRencana.slot.length, 3);
});

test('extractVoNarrationMarkers parses SRT cues and derives slot markers with keyword emphasis', () => {
  const ren = makeRencana();
  const srt = [
    '1',
    '00:00:00,000 --> 00:00:02,100',
    'Serum wajah ini bikin glowing',
    '',
    '2',
    '00:00:02,300 --> 00:00:05,800',
    'Klik keranjang promo diskon 50%',
  ].join('\n');

  const srtMarkers = extractVoNarrationMarkers(ren, srt);
  assert.equal(srtMarkers.length, 2);
  assert.equal(srtMarkers[0].start, 0);
  assert.equal(srtMarkers[0].end, 2.1);
  assert.equal(srtMarkers[0].emphasis, 'product');
  assert.equal(srtMarkers[1].emphasis, 'cta');

  const slotMarkers = extractVoNarrationMarkers(ren, '');
  assert.ok(slotMarkers.length >= 3);
  assert.equal(slotMarkers[0].start, 0);
});

test('computeMagneticTrimSnap pulls right trim edge onto nearby narration sentence boundaries', () => {
  const ren = makeRencana();
  const markers = [
    { id: 'm1', start: 0, end: 2.45, text: 'Kalimat pembuka produk', emphasis: 'product' as const },
    { id: 'm2', start: 2.55, end: 5.8, text: 'Checkout keranjang sekarang', emphasis: 'cta' as const },
  ];

  // Raw drag delta +0.40s puts slot 0 end at 2.40s, very close to marker end 2.45s (5px distance at 56px/s)
  const snapped = computeMagneticTrimSnap({
    rencana: ren,
    slotIdx: 0,
    edge: 'right',
    rawDeltaSec: 0.4,
    pxPerSec: 56,
    markers,
  });

  assert.equal(snapped.snappedToSec, 2.45);
  assert.ok(Math.abs(snapped.deltaSec - 0.45) < 0.001);
  assert.ok(snapped.snapLabel && snapped.snapLabel.length > 0);
});

test('findSlotAtTime maps global time to active slot & source timestamp', () => {
  const ren = makeRencana();
  const pos = findSlotAtTime(ren.slot, 2.75);
  assert.ok(pos);
  assert.equal(pos.slotIdx, 1);
  assert.ok(Math.abs(pos.localOffset - 0.75) < 0.001);
  assert.ok(Math.abs(pos.sourceTime - 1.75) < 0.001);
});

test('resolveLiveOverlaysAtTime and formatTimecode resolve hook, subtitle, and CTA', () => {
  const ren = makeRencana();
  assert.equal(formatTimecode(4.26), '0:04.2');

  const earlyFrame = resolveLiveOverlaysAtTime(ren, 0.5, {
    hookAktif: true,
    hookText: 'Wajib tau ini!',
    hookWarna: 'kuning',
    hookGaya: 'box_kontras',
    promoBadgeText: 'PROMO',
    ctaAktif: true,
    ctaText: 'Checkout sekarang',
    ctaAlasan: 'Diskon 50%',
    ctaAlasanAktif: true,
    ctaWarna: 'coral_amber',
    subAktif: true,
    subPosisi: 'standar',
    subFontSize: 54,
    watermarkText: '@tokoku',
    watermarkPosisi: 'kanan_atas',
    progressBar: true,
  });

  assert.equal(earlyFrame.showHook, true);
  assert.equal(earlyFrame.showCta, false);
  assert.ok(earlyFrame.subtitleText.length > 0);
  assert.equal(earlyFrame.promoBadgeText, 'PROMO');

  const endFrame = resolveLiveOverlaysAtTime(ren, 5.2, {
    hookAktif: true,
    hookText: 'Wajib tau ini!',
    hookWarna: 'kuning',
    hookGaya: 'box_kontras',
    promoBadgeText: '',
    ctaAktif: true,
    ctaText: 'Checkout sekarang',
    ctaAlasan: 'Diskon 50%',
    ctaAlasanAktif: true,
    ctaWarna: 'coral_amber',
    subAktif: true,
    subPosisi: 'standar',
    subFontSize: 54,
    watermarkText: '',
    watermarkPosisi: 'kanan_atas',
    progressBar: true,
  });

  assert.equal(endFrame.showHook, false);
  assert.equal(endFrame.showCta, true);
});

test('isVideoMp4OrMovFile and partitionVideoMp4MovFiles only accept valid MP4/MOV files', () => {
  const validMp4 = { name: 'clip_demo.mp4', type: 'video/mp4', size: 20480 };
  const validMovUpper = { name: 'HERO_SHOT.MOV', type: '', size: 40960 };
  const hiddenMacMeta = { name: '._clip_demo.mp4', type: 'video/mp4', size: 4096 };
  const tinyCorrupt = { name: 'tiny.mp4', type: 'video/mp4', size: 512 };
  const audioFile = { name: 'voiceover.mp3', type: 'audio/mpeg', size: 15000 };
  const textFile = { name: 'script.txt', type: 'text/plain', size: 2048 };
  const mkvFile = { name: 'sample.mkv', type: 'video/x-matroska', size: 50000 };
  const imageFile = { name: 'thumb.jpg', type: 'image/jpeg', size: 12000 };

  assert.equal(isVideoMp4OrMovFile(validMp4), true);
  assert.equal(isVideoMp4OrMovFile(validMovUpper), true);
  assert.equal(isVideoMp4OrMovFile(hiddenMacMeta), false);
  assert.equal(isVideoMp4OrMovFile(tinyCorrupt), false);
  assert.equal(isVideoMp4OrMovFile(audioFile), false);
  assert.equal(isVideoMp4OrMovFile(textFile), false);
  assert.equal(isVideoMp4OrMovFile(mkvFile), false);
  assert.equal(isVideoMp4OrMovFile(imageFile), false);

  const result = partitionVideoMp4MovFiles([
    validMp4,
    validMovUpper,
    hiddenMacMeta,
    tinyCorrupt,
    audioFile,
    textFile,
    mkvFile,
    imageFile,
  ] as unknown as File[]);
  assert.deepEqual(
    result.accepted.map((f) => f.name),
    ['clip_demo.mp4', 'HERO_SHOT.MOV']
  );
  assert.equal(result.ignoredCount, 6);
});

test('applyOptimisticFraming and clampManualFraming clamp zoom/pan and reset cleanly at neutral framing', async () => {
  const { applyOptimisticFraming, clampManualFraming } = await import('./clipcutTimelineHelpers');
  assert.deepEqual(clampManualFraming(4.2, -0.6, 1.8), { zoom: 2.5, panX: -0.4, panY: 1.4 });
  assert.deepEqual(clampManualFraming(0.2, 0.2, 0.9), { zoom: 0.4, panX: 0.2, panY: 0.9 });

  const ren = makeRencana();
  const zoomed = applyOptimisticFraming(ren, 1, 1.65, 0.22, 0.84);
  assert.equal(zoomed.slot[1].manual_zoom, 1.65);
  assert.equal(zoomed.slot[1].manual_pan_x, 0.22);
  assert.equal(zoomed.slot[1].manual_pan_y, 0.84);

  const shiftedAtBase = applyOptimisticFraming(zoomed, 1, 1.0, 0.22, 0.84);
  assert.equal(shiftedAtBase.slot[1].manual_zoom, 1.0);
  assert.equal(shiftedAtBase.slot[1].manual_pan_x, 0.22);
  assert.equal(shiftedAtBase.slot[1].manual_pan_y, 0.84);

  const reset = applyOptimisticFraming(shiftedAtBase, 1, 1.01, 0.5, 0.5);
  assert.equal(reset.slot[1].manual_zoom, undefined);
  assert.equal(reset.slot[1].manual_pan_x, undefined);
  assert.equal(reset.slot[1].manual_pan_y, undefined);
});

test('findSlotAtTime flags source tail hold and right-extend backfills sumber_mulai cleanly', () => {
  const ren = makeRencana();
  // clip_1 is 10s total, slot 0 starts at 8.5s for 2.0s -> last 0.5s holds tail cleanly
  ren.slot[0].sumber_mulai = 8.5;
  ren.slot[0].sumber_durasi = 1.5;
  const tailPos = findSlotAtTime(ren.slot, 1.8);
  assert.ok(tailPos);
  assert.equal(tailPos.isAtSourceTail, true);
  assert.ok(tailPos.sourceTime <= tailPos.maxSourceTime + 0.001);

  // Extending slot 1 (clip_2 has 8s total) from sumber_mulai=6.5, durasi=2.0 -> 3.0 backfills sumber_mulai with slowmoMaks=1.35 (8 - 3/1.35 ≈ 5.778)
  ren.slot[1].sumber_mulai = 6.5;
  ren.slot[1].sumber_durasi = 1.5;
  const ext = applyOptimisticTrim(ren, 1, 'right', 1.0);
  assert.equal(ext.durasi, 3.0);
  assert.ok(ext.sumberMulai < 6.5 && ext.sumberMulai >= 5.75 && ext.sumberMulai <= 5.82, `Expected sumberMulai shifted backward around 5.778, got ${ext.sumberMulai}`);
  assert.ok((ext.nextRencana.slot[1].faktor_slowmo || 1) <= 1.36);
});

test('findSlotAtTime maps boomerang long scene seamlessly across forward and reverse phases', () => {
  const ren = makeRencana();
  // Slot 0 has 1.5s source (sumber_durasi=1.5 -> maxSrcOffset=1.46s) stretched to 4.5s duration with boomerang=true
  ren.slot[0].sumber_mulai = 1.0;
  ren.slot[0].sumber_durasi = 1.5;
  ren.slot[0].durasi = 4.5;
  ren.slot[0].akhir = 4.5;
  ren.slot[0].faktor_slowmo = 1;
  ren.slot[0].boomerang = true;

  // At t=0.8s -> forward phase (no reverse, no tail hold)
  const fwd = findSlotAtTime(ren.slot, 0.8);
  assert.ok(fwd);
  assert.equal(fwd.boomerangReverse, false);
  assert.equal(fwd.isAtSourceTail, false);
  assert.ok(Math.abs(fwd.sourceTime - 1.8) < 0.01);

  // At t=2.0s -> past maxSrcOffset (1.46s) -> reverse phase (boomerangReverse=true, sourceTime moves back from 2.46s)
  const rev = findSlotAtTime(ren.slot, 2.0);
  assert.ok(rev);
  assert.equal(rev.boomerangReverse, true);
  assert.equal(rev.isAtSourceTail, false);
  assert.ok(Math.abs(rev.sourceTime - (1.0 + (1.46 * 2 - 2.0))) < 0.02);

  // At t=3.2s -> second forward bounce
  const fwd2 = findSlotAtTime(ren.slot, 3.2);
  assert.ok(fwd2);
  assert.equal(fwd2.boomerangReverse, false);
  assert.equal(fwd2.isAtSourceTail, false);
});

test('timeline height helpers clamp, cycle presets, and scale tracks smoothly', async () => {
  const {
    clampTimelineHeightScale,
    computeTimelineTrackMetrics,
    getTimelineHeightPreset,
    nextTimelineHeightPresetScale,
  } = await import('./clipcutTimelineHelpers');

  assert.equal(clampTimelineHeightScale(0.2), 0.78);
  assert.equal(clampTimelineHeightScale(3.0), 1.6);
  assert.equal(clampTimelineHeightScale(1.123), 1.12);

  assert.equal(getTimelineHeightPreset(0.82), 'compact');
  assert.equal(getTimelineHeightPreset(1.0), 'normal');
  assert.equal(getTimelineHeightPreset(1.44), 'expanded');

  const toExpanded = nextTimelineHeightPresetScale(1.0);
  assert.equal(getTimelineHeightPreset(toExpanded), 'expanded');
  const toCompact = nextTimelineHeightPresetScale(toExpanded);
  assert.equal(getTimelineHeightPreset(toCompact), 'compact');
  const toNormal = nextTimelineHeightPresetScale(toCompact);
  assert.equal(getTimelineHeightPreset(toNormal), 'normal');

  const compactMetrics = computeTimelineTrackMetrics(0.82);
  const normalMetrics = computeTimelineTrackMetrics(1.0);
  const expandedMetrics = computeTimelineTrackMetrics(1.44);

  assert.equal(compactMetrics.filmstripHeightPx, 48);
  assert.equal(compactMetrics.voTrackHeightPx, 22);
  assert.equal(normalMetrics.filmstripHeightPx, 72);
  assert.equal(normalMetrics.voTrackHeightPx, 34);
  assert.equal(expandedMetrics.filmstripHeightPx, 94);
  assert.equal(expandedMetrics.voTrackHeightPx, 46);
  assert.ok(compactMetrics.filmstripHeightPx < normalMetrics.filmstripHeightPx);
  assert.ok(normalMetrics.filmstripHeightPx < expandedMetrics.filmstripHeightPx);
  assert.ok(compactMetrics.voTrackHeightPx < normalMetrics.voTrackHeightPx);
  assert.ok(normalMetrics.voTrackHeightPx < expandedMetrics.voTrackHeightPx);
  assert.equal(compactMetrics.voTwoLine, false);
  assert.equal(normalMetrics.voTwoLine, false);
  assert.equal(expandedMetrics.voTwoLine, true);
});

test('resolveTimelineSlotTapAction pauses in place when playing and resumes/seeks cleanly when paused', async () => {
  const { resolveTimelineSlotTapAction } = await import('./clipcutTimelineHelpers');

  // Playing: tapping any slot pauses immediately at playhead without restarting
  assert.deepEqual(
    resolveTimelineSlotTapAction({
      isPlaying: true,
      tappedSlotIdx: 1,
      selectedSlotIdx: 1,
      currentTime: 2.8,
      slotStart: 2.0,
      slotEnd: 4.0,
    }),
    { action: 'pause', selectSlotIdx: 1 }
  );

  assert.deepEqual(
    resolveTimelineSlotTapAction({
      isPlaying: true,
      tappedSlotIdx: 0,
      selectedSlotIdx: 2,
      currentTime: 4.5,
      slotStart: 0,
      slotEnd: 2.0,
    }),
    { action: 'pause', selectSlotIdx: 0 }
  );

  // Paused inside already-selected slot -> resume from paused playhead
  assert.deepEqual(
    resolveTimelineSlotTapAction({
      isPlaying: false,
      tappedSlotIdx: 1,
      selectedSlotIdx: 1,
      currentTime: 2.8,
      slotStart: 2.0,
      slotEnd: 4.0,
    }),
    { action: 'resume', selectSlotIdx: 1 }
  );

  // Paused on unselected or different slot -> seek to slot start and play continuously
  assert.deepEqual(
    resolveTimelineSlotTapAction({
      isPlaying: false,
      tappedSlotIdx: 2,
      selectedSlotIdx: 1,
      currentTime: 2.8,
      slotStart: 4.0,
      slotEnd: 6.0,
    }),
    { action: 'seek-and-play', selectSlotIdx: 2, stopAtSlotEnd: false }
  );
});

test('resolveOverlayNormalizedPosition maps subFontSize to normalized subtitle scale cleanly', () => {
  assert.equal(resolveOverlayNormalizedPosition('subtitle', { subFontSize: 54 }).scale, 1);
  assert.equal(resolveOverlayNormalizedPosition('subtitle', { subFontSize: 81 }).scale, 1.5);
  assert.equal(resolveOverlayNormalizedPosition('subtitle', { subFontSize: 34 }).scale, 0.63);
  assert.equal(resolveOverlayNormalizedPosition('subtitle', { subFontSize: 120 }).scale, 1.63);
  assert.equal(resolveOverlayNormalizedPosition('subtitle', { subFontSize: 10 }).scale, 0.62);
});

test('applyOptimisticSwap breaks hold_with_prev and resets manual zoom/pan on swapped slot', () => {
  const ren = makeRencana();
  ren.slot[1].hold_with_prev = true;
  ren.slot[1].visual_hold_group_id = 'hold_1';
  ren.slot[1].manual_zoom = 1.6;
  ren.slot[1].manual_pan_x = 0.2;
  ren.slot[1].manual_pan_y = 0.8;
  ren.slot[2].hold_with_prev = true;
  ren.slot[2].visual_hold_group_id = 'hold_1';

  const next = applyOptimisticSwap(ren, 1, {
    video_id: 3,
    video_file: 'clip_3.mp4',
    sumber_mulai: 3.2,
    sumber_durasi: 2.0,
    alasan: 'Swap baru',
  });

  assert.equal(next.slot[1].hold_with_prev, false);
  assert.equal(next.slot[1].visual_hold_group_id, null);
  assert.equal(next.slot[1].manual_zoom, undefined);
  assert.equal(next.slot[1].manual_pan_x, undefined);
  assert.equal(next.slot[1].manual_pan_y, undefined);
  assert.equal(next.slot[2].hold_with_prev, false);
  assert.equal(next.slot[2].visual_hold_group_id, null);
});

