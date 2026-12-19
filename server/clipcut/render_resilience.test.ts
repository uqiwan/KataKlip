import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { muatRencana } from './project.ts';
import { enqueueQueueJobs, getQueueState, initQueueWorker } from './queue_worker.ts';

test('muatRencana auto-repairs stale/moved audio & video_path references inside project folder', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gagaklip-rencana-repair-'));
  try {
    const audioPath = path.join(tmpDir, 'vo_narasi.wav');
    const clipPath = path.join(tmpDir, 'clip_demo.mp4');
    fs.writeFileSync(audioPath, Buffer.alloc(2048, 0x11));
    fs.writeFileSync(clipPath, Buffer.alloc(4096, 0x22));

    const rencanaPath = path.join(tmpDir, 'rencana.json');
    const staleRencana = {
      versi_skema: 1,
      proyek: 'demo_test',
      algoritma: 'gemini',
      audio: '/old/moved/path/vo_narasi.wav',
      durasi_audio: 5,
      video_sumber: [
        {
          id: 0,
          file: 'clip_demo.mp4',
          path: '/old/moved/path/clip_demo.mp4',
          durasi: 6,
        },
      ],
      slot: [
        {
          indeks: 0,
          mulai: 0,
          akhir: 5,
          durasi: 5,
          video_id: 0,
          video_file: 'clip_demo.mp4',
          video_path: '/old/moved/path/clip_demo.mp4',
          sumber_mulai: -1,
          sumber_durasi: 0,
          faktor_slowmo: 0,
        },
      ],
    };
    fs.writeFileSync(rencanaPath, JSON.stringify(staleRencana, null, 2), 'utf8');

    const repaired = muatRencana(rencanaPath);
    assert.equal(repaired.audio, path.resolve(audioPath));
    assert.equal(repaired.video_sumber[0].path, path.resolve(clipPath));
    assert.equal(repaired.slot[0].video_path, path.resolve(clipPath));
    assert.equal(repaired.slot[0].sumber_mulai, 0);
    assert.ok(repaired.slot[0].sumber_durasi >= 0.5);
    assert.equal(repaired.slot[0].faktor_slowmo, 1);

    // Persisted back to disk
    const persisted = JSON.parse(fs.readFileSync(rencanaPath, 'utf8'));
    assert.equal(persisted.audio, path.resolve(audioPath));
    assert.equal(persisted.slot[0].video_path, path.resolve(clipPath));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('enqueueQueueJobs honors prioritize=true by assigning a smaller order than existing queued jobs', () => {
  const wsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gagaklip-queue-prio-'));
  const outDir = path.join(wsDir, '_out');
  fs.mkdirSync(outDir, { recursive: true });
  try {
    initQueueWorker(wsDir, outDir);
    const first = enqueueQueueJobs(
      [
        {
          proyek_key: 'legacy_normal',
          campaign_id: 'camp1',
          campaign_title: 'Camp 1',
          video_id: 'v1',
          video_title: 'Video Biasa',
          mode: 'full_auto',
        },
      ],
      false,
      false
    );
    assert.equal(first.added.length, 1);

    const priority = enqueueQueueJobs(
      [
        {
          proyek_key: 'legacy_urgent',
          campaign_id: 'camp1',
          campaign_title: 'Camp 1',
          video_id: 'v2',
          video_title: 'Video Prioritas',
          mode: 'render_only',
        },
      ],
      false,
      true
    );
    assert.equal(priority.added.length, 1);
    const state = getQueueState();
    const normalJob = state.jobs.find((j) => j.video_id === 'v1');
    const urgentJob = state.jobs.find((j) => j.video_id === 'v2');
    assert.ok(normalJob && urgentJob);
    assert.ok(urgentJob.order < normalJob.order);
  } finally {
    fs.rmSync(wsDir, { recursive: true, force: true });
  }
});

test('createVideoUnitFromEntries strips trailing punctuation from truncated video IDs and resolveProyekFolder resolves legacy trailing-underscore folders', async () => {
  const {
    campaignDir,
    createCampaign,
    createVideoUnitFromEntries,
    loadLedger,
    makeProyekKey,
    resolveProyekFolder,
    saveLedger,
  } = await import('./studio_manager.ts');

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gagaklip-vidid-'));
  const wsDir = path.join(root, 'ws');
  const outDir = path.join(root, 'out');
  fs.mkdirSync(wsDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  try {
    const camp = createCampaign({ title: 'Test Trailing Underscore' }, wsDir);
    const cDir = campaignDir(camp.id, wsDir);
    const voDir = path.join(cDir, '_bank_bahan', 'vo');
    fs.mkdirSync(voDir, { recursive: true });
    fs.writeFileSync(path.join(voDir, 's02_vo.wav'), Buffer.alloc(1024, 0x11));

    const ledger = loadLedger(camp.id, wsDir);
    ledger.entries.push({
      id: 'vo_trailing',
      sha256: 'sha_vo_trailing',
      filename: 's02_vo.wav',
      bucket: 'vo',
      status: 'available',
      durasi: 5,
      size_bytes: 1024,
      script_file: null,
      assigned_video_id: null,
      added_at: new Date().toISOString(),
    });
    saveLedger(ledger, wsDir);

    // "02 | Konsep 2 Personal Branding" -> "s02_konsep_2_personal_" when sliced to 22 chars!
    const created = createVideoUnitFromEntries(
      {
        campaignId: camp.id,
        title: '02 | Konsep 2 Personal Branding',
        voEntryId: 'vo_trailing',
      },
      wsDir,
      outDir
    );
    assert.ok(!/[_.-]$/.test(created.id), `Expected clean video ID without trailing punctuation, got '${created.id}'`);
    const resolvedClean = resolveProyekFolder(makeProyekKey(camp.id, created.id), wsDir);
    assert.equal(resolvedClean.videoId, created.id);

    // Simulate legacy folder already on disk ending with '_'
    const legacyId = 'v002_s02_konsep_2_personal_';
    const legacyDir = path.join(cDir, 'videos', legacyId);
    fs.mkdirSync(legacyDir, { recursive: true });
    const resolvedLegacy = resolveProyekFolder(makeProyekKey(camp.id, legacyId), wsDir);
    assert.equal(resolvedLegacy.videoId, legacyId);
    assert.equal(resolvedLegacy.folder, path.resolve(legacyDir));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('direct Demo/Detail upload re-hashes stripped MP4, populates waiting menunggu_bahan VO units, blocks empty queue, and renders cleanly', async () => {
  const { jalankanPerintah } = await import('./ffmpeg.ts');
  const { jalankanPipeline } = await import('./pipeline.ts');
  const {
    autoPairVideos,
    campaignDir,
    commitPreparedUploadToBankBahan,
    createCampaign,
    createVideoUnitFromEntries,
    listCampaignVideos,
    loadLedger,
    markProyekKeyConsumed,
    prepareUploadToBankBahan,
    previewAutoPair,
    resolveProyekFolder,
    uploadToBankBahan,
  } = await import('./studio_manager.ts');
  const { enqueueCampaignVideos, removeQueueJobsByCampaign } = await import('./queue_worker.ts');

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gagaklip-direct-upload-'));
  const wsDir = path.join(root, 'ws');
  const outDir = path.join(root, 'out');
  const srcMediaDir = path.join(root, 'media');
  fs.mkdirSync(wsDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(srcMediaDir, { recursive: true });

  try {
    const demoSrc = path.join(srcMediaDir, 'demo_with_audio.mp4');
    const detailSrc = path.join(srcMediaDir, 'detail_with_audio.mp4');
    const voSrc = path.join(srcMediaDir, 's01_vo.wav');

    // Generate real playable MP4 clips with embedded audio tracks and a WAV narration file
    await jalankanPerintah('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=360x640:rate=24:duration=2.5',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2.5',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      demoSrc,
    ]);
    await jalankanPerintah('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=360x640:rate=24:duration=3.0',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=660:duration=3.0',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      detailSrc,
    ]);
    await jalankanPerintah('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=330:duration=3.0',
      '-ar',
      '16000',
      '-ac',
      '1',
      voSrc,
    ]);

    const camp = createCampaign(
      {
        title: 'Celana Formal Jumbo',
        footage_mode: 'multi_demo_detail',
        bisukan_audio_footage: true,
      },
      wsDir
    );

    // Step A: Mimic single-script import_from_gagaswara with create_video_unit: true
    const voUpload = await uploadToBankBahan({
      campaignId: camp.id,
      bucket: 'vo',
      originalName: 's01_vo.wav',
      buffer: fs.readFileSync(voSrc),
      wsRoot: wsDir,
    });
    assert.ok(voUpload.entry);

    const waitingUnit = createVideoUnitFromEntries(
      {
        campaignId: camp.id,
        title: '01 | Konsep 1 Problem',
        voEntryId: voUpload.entry.id,
      },
      wsDir,
      outDir
    );
    assert.equal(waitingUnit.status, 'menunggu_bahan');

    // Step B: Queue guard rejects menunggu_bahan even when explicit videoIds are passed
    initQueueWorker(wsDir, outDir);
    assert.throws(
      () => enqueueCampaignVideos(camp.id, 'full_auto', [waitingUnit.id], false),
      /belum memiliki klip footage/i
    );

    // Step C: Direct Unggah Klip Demo & Unggah Klip Detail (with audio stripped during prepare)
    const demoBuf = fs.readFileSync(demoSrc);
    const prepDemo = await prepareUploadToBankBahan({
      campaignId: camp.id,
      bucket: 'demo',
      mediaRole: 'demo',
      originalName: 'demo_klip.mp4',
      buffer: demoBuf,
      wsRoot: wsDir,
    });
    const demoCommit = commitPreparedUploadToBankBahan(prepDemo, { wsRoot: wsDir });
    assert.ok(demoCommit.entry);
    assert.equal(
      demoCommit.entry.size_bytes,
      fs.statSync(path.join(campaignDir(camp.id, wsDir), '_bank_bahan', 'demo', demoCommit.entry.filename)).size,
      'Committed ledger size_bytes must match final audio-stripped file size on disk'
    );

    const detailBuf = fs.readFileSync(detailSrc);
    const prepDetail = await prepareUploadToBankBahan({
      campaignId: camp.id,
      bucket: 'detail',
      mediaRole: 'detail',
      originalName: 'detail_klip.mp4',
      buffer: detailBuf,
      wsRoot: wsDir,
    });
    const detailCommit = commitPreparedUploadToBankBahan(prepDetail, { wsRoot: wsDir });
    assert.ok(detailCommit.entry);

    // Step D: previewAutoPair & autoPairVideos backfill waitingUnit instead of starving it
    const preview = previewAutoPair({ campaignId: camp.id, rasioDurasiMin: 1.0 }, wsDir);
    assert.equal(preview.ringkasan.akan_dibuat, 1);
    assert.equal(preview.siap_dibuat[0].existing_video_id, waitingUnit.id);

    const paired = autoPairVideos({ campaignId: camp.id, rasioDurasiMin: 1.0 }, wsDir, outDir);
    assert.equal(paired.created.length, 1);
    assert.equal(paired.created[0].id, waitingUnit.id);
    assert.equal(paired.created[0].status, 'siap_proses');
    assert.equal(paired.created[0].has_demo, true);
    assert.equal(paired.created[0].has_detail, true);

    // Step E: Queue now accepts the video unit & pipeline renders a real MP4 cleanly
    const enq = enqueueCampaignVideos(camp.id, 'full_auto', [waitingUnit.id], false);
    assert.equal(enq.added.length, 1);

    const resolved = resolveProyekFolder(paired.created[0].proyek_key, wsDir);
    const finalOut = path.join(outDir, 'final_rendered.mp4');
    const pipeRes = await jalankanPipeline({
      folderProyek: resolved.folder,
      output: finalOut,
      hanyaRencana: false,
    });
    assert.ok(pipeRes.output_path && fs.existsSync(pipeRes.output_path));
    assert.ok(fs.statSync(pipeRes.output_path).size > 4096);

    // Step F: markProyekKeyConsumed matches existing ledger hashes cleanly with zero phantom duplicates
    markProyekKeyConsumed(paired.created[0].proyek_key, pipeRes.output_path, wsDir);
    const finalLedger = loadLedger(camp.id, wsDir);
    const availableFootageLeft = finalLedger.entries.filter(
      (e) => e.bucket !== 'vo' && e.status === 'available'
    );
    assert.equal(
      availableFootageLeft.length,
      0,
      'All consumed demo/detail entries must match ledger sha256 without leaving phantom available duplicates'
    );
    assert.equal(listCampaignVideos(camp.id, wsDir, outDir)[0].has_output, true);

    // Step G: Once all VOs & Demo/Detail clips are consumed, previewAutoPair must NOT falsely block
    // with missing Demo/Detail errors, and re-rendering the finished video must succeed cleanly
    removeQueueJobsByCampaign(camp.id);
    const postRenderPreview = previewAutoPair({ campaignId: camp.id, rasioDurasiMin: 1.0 }, wsDir);
    assert.notEqual(
      postRenderPreview.preflight_gate?.status,
      'blocked',
      'Completed project with 0 pending scripts must not trigger missing Demo/Detail preflight block'
    );
    assert.equal(postRenderPreview.preflight_gate?.blocking_issues.length ?? 0, 0);

    const rerollEnq = enqueueCampaignVideos(camp.id, 'reroll_auto', [waitingUnit.id], false);
    assert.equal(rerollEnq.added.length, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
