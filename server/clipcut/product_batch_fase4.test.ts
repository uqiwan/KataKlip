import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildDownloadVideoStem,
  buildProjectZipFilename,
  formatBatchDateTag,
  sanitizeBatchTag,
} from '../../shared/scriptNaming.ts';
import {
  loadCrossScriptHookLedger,
  recordCrossScriptHookLedger,
  resolveProductSharedCacheDir,
} from './pipeline.ts';

test('scriptNaming preserves backward compatibility and adds clean batch/date tags', () => {
  assert.equal(formatBatchDateTag('2026-12-20T05:30:00Z'), '20261220');
  assert.equal(formatBatchDateTag('invalid-date'), '');
  assert.equal(sanitizeBatchTag(' Batch #2! '), 'Batch2');

  assert.equal(
    buildDownloadVideoStem({
      projectName: 'Celana Formal',
      order: 1,
      rawTitle: 'Hook Nyaman Dipakai',
    }),
    'S01_Hook_Nyaman_Dipakai'
  );

  assert.equal(
    buildDownloadVideoStem({
      projectName: 'Celana Formal',
      order: 2,
      rawTitle: 'Hook Nyaman Dipakai',
      batchTag: 'B2',
      batchDate: '2026-12-20T08:00:00Z',
    }),
    'S02_B2_20261220_Hook_Nyaman_Dipakai'
  );

  assert.equal(
    buildProjectZipFilename('Celana Formal', 'camp_1'),
    'CelanaFormal_PaketVideo.zip'
  );
  assert.equal(
    buildProjectZipFilename('Celana Formal', 'camp_1', {
      batchTag: 'B2',
      batchDate: '2026-12-20T08:00:00Z',
    }),
    'CelanaFormal_B2_20261220_PaketVideo.zip'
  );
});

test('product-level shared cache & hook ledger span multiple batches of the same product', () => {
  const wsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kataklip_fase4_'));
  try {
    const camp1Dir = path.join(wsRoot, '_campaigns', 'camp_day1');
    const camp2Dir = path.join(wsRoot, '_campaigns', 'camp_day2');
    const vid1Dir = path.join(camp1Dir, 'videos', 'vid_01');
    const vid2Dir = path.join(camp2Dir, 'videos', 'vid_02');
    fs.mkdirSync(vid1Dir, { recursive: true });
    fs.mkdirSync(vid2Dir, { recursive: true });

    fs.writeFileSync(
      path.join(camp1Dir, 'campaign.json'),
      JSON.stringify({ product_id: 'prod_celana_01', nama_produk: 'Celana Formal A' })
    );
    fs.writeFileSync(
      path.join(camp2Dir, 'campaign.json'),
      JSON.stringify({ product_id: 'prod_celana_01', nama_produk: 'Celana Formal Renamed' })
    );

    const cache1 = resolveProductSharedCacheDir(vid1Dir, { nama_produk: 'Celana Formal A' });
    const cache2 = resolveProductSharedCacheDir(vid2Dir, { nama_produk: 'Celana Formal Renamed' });
    assert.equal(cache1, cache2);
    assert.ok(cache1.includes(`${path.sep}_product_cache${path.sep}pid_prod_celana_01`));

    // Seed a legacy campaign-level hook entry on camp1 to confirm non-destructive merge
    const legacyDir = path.join(camp1Dir, '_shared_cache');
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(
      path.join(legacyDir, 'hook_ledger.json'),
      JSON.stringify([
        {
          video_id: 'legacy_vid_00',
          video_file: 'demo1.mp4',
          start_sec: 0,
          end_sec: 2.5,
          updated_at: '2026-12-19T10:00:00.000Z',
        },
      ])
    );

    // Record Batch 1 hook — should propagate to product-level cache
    recordCrossScriptHookLedger(
      vid1Dir,
      { video_id: 'vid_01', video_file: 'demo1.mp4', start_sec: 3.0, end_sec: 5.5 },
      { nama_produk: 'Celana Formal A' }
    );

    // Batch 2 (different campaign folder, even after product rename) MUST see Batch 1's hook
    const hooksSeenByBatch2 = loadCrossScriptHookLedger(vid2Dir, {
      nama_produk: 'Celana Formal Renamed',
    });
    assert.ok(hooksSeenByBatch2.some((h) => h.video_id === 'vid_01' && h.start_sec === 3.0));

    // Batch 1 itself sees both legacy campaign hook and its new hook
    const hooksSeenByBatch1 = loadCrossScriptHookLedger(vid1Dir, {
      nama_produk: 'Celana Formal A',
    });
    assert.ok(hooksSeenByBatch1.some((h) => h.video_id === 'legacy_vid_00'));
    assert.ok(hooksSeenByBatch1.some((h) => h.video_id === 'vid_01'));
  } finally {
    fs.rmSync(wsRoot, { recursive: true, force: true });
  }
});
