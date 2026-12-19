/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getLocalVideoByProyekKey,
  getProyekKeyAliases,
  getProyekMediaBinding,
  parseProyekKeyParts,
  saveLocalVideo,
  setProyekMediaBinding,
  type LocalVideoRecord,
} from '../services/clipcutLocalDb';
import { buildLocalRencanaForVideo } from './clipcutLocalPlanner';
import type { CampaignConfig } from '../types/clipcut';

test('parseProyekKeyParts and getProyekKeyAliases bridge c:camp:vid and camp__vid formats', () => {
  const partsColon = parseProyekKeyParts('c:camp_123:vid_456');
  assert.deepEqual(partsColon, { campaignId: 'camp_123', videoId: 'vid_456' });

  const partsUnder = parseProyekKeyParts('camp_123__vid_456');
  assert.deepEqual(partsUnder, { campaignId: 'camp_123', videoId: 'vid_456' });

  const aliases = getProyekKeyAliases('c:camp_123:vid_456');
  assert.ok(aliases.includes('c:camp_123:vid_456'));
  assert.ok(aliases.includes('camp_123__vid_456'));
});

test('getLocalVideoByProyekKey and getProyekMediaBinding resolve both key formats', async () => {
  const video: LocalVideoRecord = {
    id: 'vid_abc',
    campaign_id: 'camp_xyz',
    proyek_key: 'camp_xyz__vid_abc',
    title: 'S01 Demo',
    order: 1,
    vo_file: 'vo.wav',
    skrip_file: 'vo.srt',
    vo_entry_id: 'led_1',
    detail_files: [],
    demo_files: ['clip1.mp4'],
    umum_files: [],
    detail_entry_ids: [],
    demo_entry_ids: ['led_2'],
    umum_entry_ids: [],
    status: 'draft_timeline',
    has_vo: true,
    has_detail: false,
    has_demo: true,
    has_rencana: true,
    has_output: false,
    is_consumed: false,
    vo_durasi: 10,
    footage_durasi_total: 10,
    peringatan: [],
    slot_count: 3,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };

  await saveLocalVideo(video);

  const byCanonical = await getLocalVideoByProyekKey('camp_xyz__vid_abc');
  const byColonAlias = await getLocalVideoByProyekKey('c:camp_xyz:vid_abc');
  assert.equal(byCanonical?.id, 'vid_abc');
  assert.equal(byColonAlias?.id, 'vid_abc');

  setProyekMediaBinding('camp_xyz__vid_abc', {
    voKey: 'media_vo_1',
    sourceVideoKeys: { 1: 'media_src_1' },
    thumbKeys: {},
  });
  const bindingViaColon = getProyekMediaBinding('c:camp_xyz:vid_abc');
  assert.equal(bindingViaColon?.voKey, 'media_vo_1');
  assert.equal(bindingViaColon?.sourceVideoKeys[1], 'media_src_1');
});

test('buildLocalRencanaForVideo groups rapid SRT cues into calm 2.2s+ scenes without frantic zoom', () => {
  const campaign: CampaignConfig = {
    id: 'camp_calm',
    title: 'Test Campaign',
    nama_produk: 'Serum Glow',
    preset: 'ugc_natural',
    platform_target: 'tiktok',
    mode_bingkai: 'crop',
    hook_text_default: 'Kulit kusam?',
    hook_warna_tekanan: 'kuning',
    cta_text_default: 'Cek keranjang!',
    cta_jenis: 'keranjang',
    cta_alasan_default: '',
    variasi_strategi_cta: true,
    subtitle_aktif: true,
    larang_pakai_ulang_ketat: false,
    order: 1,
    archived: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };

  const video: LocalVideoRecord = {
    id: 'vid_calm',
    campaign_id: 'camp_calm',
    proyek_key: 'camp_calm__vid_calm',
    title: 'S01 Serum',
    order: 1,
    vo_file: 'vo.wav',
    skrip_file: 'vo.srt',
    vo_entry_id: 'led_vo',
    detail_files: [],
    demo_files: ['clipA.mp4', 'clipB.mp4'],
    umum_files: [],
    detail_entry_ids: [],
    demo_entry_ids: ['led_a', 'led_b'],
    umum_entry_ids: [],
    status: 'draft_timeline',
    has_vo: true,
    has_detail: false,
    has_demo: true,
    has_rencana: false,
    has_output: false,
    is_consumed: false,
    vo_durasi: 9.6,
    footage_durasi_total: 14,
    peringatan: [],
    slot_count: 0,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };

  // 12 short 0.8s cues spanning 9.6s
  const srtLines: string[] = [];
  for (let i = 0; i < 12; i++) {
    const startSec = i * 0.8;
    const endSec = (i + 1) * 0.8;
    const fmt = (sec: number) => {
      const s = Math.floor(sec);
      const ms = Math.round((sec - s) * 1000);
      return `00:00:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
    };
    srtLines.push(`${i + 1}\n${fmt(startSec)} --> ${fmt(endSec)}\nKata baris ke ${i + 1}${i % 3 === 2 ? '.' : ''}\n`);
  }

  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry: null,
    voDuration: 9.6,
    scriptText: 'Test script',
    srtText: srtLines.join('\n'),
    sourceEntries: [
      {
        id: 'led_a',
        campaign_id: 'camp_calm',
        sha256: 'a',
        filename: 'clipA.mp4',
        bucket: 'demo',
        status: 'available',
        durasi: 7,
        size_bytes: 1000,
        added_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'led_b',
        campaign_id: 'camp_calm',
        sha256: 'b',
        filename: 'clipB.mp4',
        bucket: 'demo',
        status: 'available',
        durasi: 7,
        size_bytes: 1000,
        added_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    bgmFiles: [],
  });

  // 12 rapid cues should be grouped into calm scenes (3 to 5 scenes, never 12 sub-second cuts)
  assert.ok(rencana.slot.length >= 2 && rencana.slot.length <= 5, `Expected 2..5 slots, got ${rencana.slot.length}`);
  assert.equal(rencana.overlay?.transisi_gaya, 'none');
  for (const s of rencana.slot) {
    assert.ok(s.durasi >= 1.5, `Slot ${s.indeks} too short: ${s.durasi}s`);
    assert.ok((s.kekuatan_zoom || 0) <= 0.12, `Zoom too aggressive for dynamic: ${s.kekuatan_zoom}`);
  }

  const minimalResult = buildLocalRencanaForVideo({
    campaign: { ...campaign, motion_preset: 'minimal' },
    video,
    voEntry: null,
    voDuration: 9.6,
    scriptText: 'Test script',
    srtText: srtLines.join('\n'),
    sourceEntries: [
      {
        id: 'led_a',
        campaign_id: 'camp_calm',
        sha256: 'a',
        filename: 'clipA.mp4',
        bucket: 'demo',
        status: 'available',
        durasi: 7,
        size_bytes: 1000,
        added_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'led_b',
        campaign_id: 'camp_calm',
        sha256: 'b',
        filename: 'clipB.mp4',
        bucket: 'demo',
        status: 'available',
        durasi: 7,
        size_bytes: 1000,
        added_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    bgmFiles: [],
  });
  for (const s of minimalResult.rencana.slot) {
    assert.ok((s.kekuatan_zoom || 0) <= 0.045, `Minimal preset zoom too aggressive: ${s.kekuatan_zoom}`);
  }
});

test('buildLocalAutoPairPreview enforces strict unique footage quota across hybrid/multi and single modes', async () => {
  const { buildLocalAutoPairPreview } = await import('./clipcutLocalPlanner');
  const campaign: CampaignConfig = {
    id: 'camp_quota',
    title: 'Quota Campaign',
    nama_produk: 'Lip Tint',
    preset: 'ugc_natural',
    platform_target: 'tiktok',
    mode_bingkai: 'crop',
    hook_text_default: 'Coba ini',
    hook_warna_tekanan: 'kuning',
    cta_text_default: 'Checkout',
    cta_jenis: 'keranjang',
    cta_alasan_default: '',
    variasi_strategi_cta: true,
    subtitle_aktif: true,
    larang_pakai_ulang_ketat: true,
    footage_mode: 'multi_demo_detail',
    order: 1,
    archived: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };

  const makeVo = (n: number) => ({
    id: `vo_${n}`,
    campaign_id: 'camp_quota',
    sha256: `sha_vo_${n}`,
    filename: `vo_${n}.wav`,
    bucket: 'vo' as const,
    status: 'available' as const,
    durasi: 12,
    size_bytes: 5000,
    added_at: '2026-01-01T00:00:00.000Z',
  });

  const oneHybridClip = {
    id: 'umum_1',
    campaign_id: 'camp_quota',
    sha256: 'sha_umum_1',
    filename: 'hybrid_1.mp4',
    bucket: 'umum' as const,
    media_role: 'hybrid' as const,
    usable: true,
    status: 'available' as const,
    durasi: 20,
    size_bytes: 10000,
    added_at: '2026-01-01T00:00:00.000Z',
  };

  const preview = buildLocalAutoPairPreview(
    campaign,
    [makeVo(1), makeVo(2), makeVo(3), makeVo(4), makeVo(5), oneHybridClip],
    [],
    { footage_mode: 'multi_demo_detail' }
  );

  assert.equal(preview.preflight_gate?.status, 'blocked');
  assert.equal(preview.siap_dibuat.length, 1);
  assert.equal(preview.sisa_vo_kurang.length, 4);

  // When all VOs & Demo/Detail clips are already consumed (rendered), preflight_gate must NOT block
  const consumedVo = { ...makeVo(1), status: 'consumed' as const };
  const consumedDemo = {
    id: 'dem_done_1',
    campaign_id: 'camp_quota',
    sha256: 'sha_dem_done_1',
    filename: 'VID_demo_done.mp4',
    bucket: 'demo' as const,
    media_role: 'demo' as const,
    usable: true,
    status: 'consumed' as const,
    durasi: 25,
    size_bytes: 10000,
    added_at: '2026-01-01T00:00:00.000Z',
  };
  const consumedDetail = {
    id: 'det_done_1',
    campaign_id: 'camp_quota',
    sha256: 'sha_det_done_1',
    filename: 'VID_detail_done.mp4',
    bucket: 'detail' as const,
    media_role: 'detail' as const,
    usable: true,
    status: 'consumed' as const,
    durasi: 25,
    size_bytes: 10000,
    added_at: '2026-01-01T00:00:00.000Z',
  };
  const leftoverDetail = { ...consumedDetail, id: 'det_extra_1', sha256: 'sha_det_extra_1', status: 'available' as const };

  const previewAllDoneNoLeftover = buildLocalAutoPairPreview(
    campaign,
    [consumedVo, consumedDemo, consumedDetail],
    [],
    { footage_mode: 'multi_demo_detail' }
  );
  assert.notEqual(previewAllDoneNoLeftover.preflight_gate?.status, 'blocked');
  assert.equal(previewAllDoneNoLeftover.preflight_gate?.blocking_issues.length ?? 0, 0);

  const previewAllDoneWithLeftover = buildLocalAutoPairPreview(
    campaign,
    [consumedVo, consumedDemo, consumedDetail, leftoverDetail],
    [],
    { footage_mode: 'multi_demo_detail' }
  );
  assert.notEqual(previewAllDoneWithLeftover.preflight_gate?.status, 'blocked');
  assert.equal(previewAllDoneWithLeftover.preflight_gate?.blocking_issues.length ?? 0, 0);
});
