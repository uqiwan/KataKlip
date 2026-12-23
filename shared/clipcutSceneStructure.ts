/**
 * Gelombang 6 — struktur adegan: segmentasi shot, kurva aktivitas
 * (awal/ramp-up → puncak → ekor), gerbang keras anti-kosong/anti-transisi,
 * skor bukti visual, dan judge QC per klausa.
 *
 * Konsep dipinjam dari riset AI clipper (segmentasi shot, skor bukti
 * visual murah, judge berbobot gerbang keras) tetapi kode ditulis ulang
 * sendiri untuk masalah KataKlip: mencocokkan adegan ke klausa voice over,
 * bukan mencari momen viral. Tanpa dependensi baru: sinyal berasal dari
 * frame metrics (motion/sharpness/dhash/ROI) + metadata vision yang
 * sudah terpasang (produk/model/aktivitas/fase).
 */

export interface SceneFrameSignal {
  t: number;
  motion?: number | null;
  sharpness?: number | null;
  centerSharpness?: number | null;
  edgeDensity?: number | null;
  luma?: number | null;
  staticFraction?: number | null;
  shake?: number | null;
  /** Jarak dhash ke frame sebelumnya (0..64); besar = cut shot. */
  dhashDistance?: number | null;
  /** Skala subjek/produk relatif frame 0..1 bila diketahui. */
  subjectScale?: number | null;
  /** Fraksi piksel terpotong hitam/putih 0..1 (G18). */
  clippedFrac?: number | null;
  productVisible?: boolean | null;
  modelVisible?: boolean | null;
  meaningfulActivity?: boolean | null;
  emptyMomentType?: string | null;
  activityPhase?: string | null;
}

export interface ShotSegment {
  startSec: number;
  endSec: number;
  peakSec: number;
  peakActivity: number;
  meanActivity: number;
  meanSharpness: number;
  /** Detik ekor mulai (aktivitas runtuh sesudah puncak), null bila tidak ada. */
  tailStartSec: number | null;
  /** Detik ramp-up mulai (aktivitas naik menuju puncak). */
  rampStartSec: number;
  forbidden: boolean;
  forbiddenReasons: string[];
  evidenceScore: number;
}

export interface ShapedWindow {
  startSec: number;
  endSec: number;
  /** true bila jendela ditolak keras (kosong/transisi/ekor dominan). */
  hardReject: boolean;
  rejectReasons: string[];
  peakSec: number | null;
  peakInsideWindow: boolean;
  /** Fraksi durasi jendela yang berupa ekor sesudah puncak. */
  tailRatio: number;
  /** Fraksi durasi tanpa nilai informasi. */
  emptyRatio: number;
  evidenceScore: number;
  trimmedTailSec: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const num = (v: number | null | undefined, fallback = 0) =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

/** Aktivitas gabungan satu frame: gerak bermakna ditimbang ketajaman. */
export function frameActivity(s: SceneFrameSignal): number {
  const motion = clamp01(num(s.motion));
  const sharp = clamp01(num(s.sharpness, num(s.centerSharpness)));
  const shake = clamp01(num(s.shake));
  // Gerak kamera liar (shake tinggi, tajam rendah) bukan aktivitas bermakna.
  const cameraChaos = shake > 0.55 && sharp < 0.25 ? 0.45 : 1;
  return clamp01((motion * 0.72 + sharp * 0.28) * cameraChaos);
}

/**
 * Gelombang 18: frame kosong dari pikselnya sendiri, bukan label
 * vision. Akar layar kosong G17: segmen meja putih kosong
 * (detail 156,6-159,7 / 178,1-182,1 / 190,9-199,83) tidak menjadi
 * unit vision terlarang dan label unit induk ("produk terlihat")
 * diterapkan ke semua frame unit campuran, sehingga frame kosong
 * dinilai bernilai informasi. Tanda pikselnya terukur jelas pada
 * footage nyata arufi:
 * - meja/latar terang kosong: luma >=0,80, ketajaman tengah
 *   <=0,08, tepi <=0,18 (produk di meja: luma <=0,79 atau
 *   ketajaman tengah >=0,11; celana terlipat statis luma 0,65,
 *   tepi 0,24).
 * - ruangan/latar datar statis (ekor demo 84-87,7): gerak ~0,
 *   statis >=0,97, tepi <=0,07, ketajaman tengah <=0,06 (produk
 *   statis demo: tepi >=0,08, ketajaman tengah >=0,07).
 * Tanpa metrik piksel (luma/tepi tidak diketahui) tidak menebak.
 */
export function frameKosongPiksel(s: SceneFrameSignal): boolean {
  const luma = s.luma;
  const edge = s.edgeDensity;
  const center = Math.max(num(s.centerSharpness), 0);
  const hasCenter = typeof s.centerSharpness === 'number';
  if (typeof luma !== 'number' || typeof edge !== 'number' || !hasCenter) {
    return false;
  }
  const motion = num(s.motion);
  const statis = num(s.staticFraction);
  // G19: ambang G18 (luma >=0,80) meloloskan plastik kosong nyata
  // arufi (output 6b05c403 t=10: luma 0,793, tengah 0,074, tepi
  // 0,127, statis 0,994) — crop/zoom render menggeser luma meja
  // putih ke bawah 0,80. Tanda yang membedakan bukan luma semata:
  // tengah frame datar (tidak ada produk/model di tengah), tepi
  // rendah, dan frame nyaris statis. Produk terlipat/kemasan berisi
  // di meja yang sama: tengah >=0,11 atau tepi >=0,19 (produk gelap
  // mengisi tengah), jadi gerbang tengah+tepi+statis ini tidak
  // memakannya. Tanpa sinyal statis/gerak, syarat luma lama tetap.
  const adaSinyalStatis =
    typeof s.staticFraction === 'number' || typeof s.motion === 'number';
  const terangKosong = adaSinyalStatis
    ? luma >= 0.72 &&
      center <= 0.09 &&
      edge <= 0.16 &&
      (statis >= 0.9 || motion <= 0.02)
    : luma >= 0.8 && center <= 0.08 && edge <= 0.18;
  if (terangKosong) return true;
  // G19: ekor demo nyata (ruangan kosong t=87,5: gerak 0,003,
  // statis 1,0, tepi 0,059, tengah 0,072) lolos ambang tengah
  // lama 0,06. Produk statis demo tengahnya >=0,10/tepi >=0,09.
  const datarStatis =
    motion <= 0.012 && statis >= 0.97 && edge <= 0.07 && center <= 0.08;
  return datarStatis;
}

/**
 * Rentang kosong piksel berurutan (>=0,5 dtk, toleransi 1 frame
 * sela) dari sinyal frame satu footage. Rentang diperlebar
 * setengah langkah sampel di kedua sisi agar frame peralihan
 * tidak ikut terpilih.
 */
export function deteksiRentangKosongPiksel(
  signals: SceneFrameSignal[],
  opts: { minDurasiSec?: number } = {}
): Array<{ mulai: number; selesai: number }> {
  const minDur = opts.minDurasiSec ?? 0.34;
  const sorted = [...signals]
    .filter((s) => Number.isFinite(s.t))
    .sort((a, b) => a.t - b.t);
  if (!sorted.length) return [];
  const step =
    sorted.length > 1
      ? Math.max(0.05, sorted[1].t - sorted[0].t)
      : 1 / 6;
  const rentang: Array<{ mulai: number; selesai: number }> = [];
  let runStart: number | null = null;
  let runLast = 0;
  let sela = 0;
  const tutup = () => {
    if (runStart == null) return;
    const mulai = Math.max(0, runStart - step * 0.5);
    const selesai = runLast + step;
    if (selesai - mulai >= minDur) {
      rentang.push({
        mulai: Number(mulai.toFixed(3)),
        selesai: Number(selesai.toFixed(3)),
      });
    }
    runStart = null;
    sela = 0;
  };
  for (const s of sorted) {
    if (frameKosongPiksel(s)) {
      if (runStart == null) runStart = s.t;
      runLast = s.t;
      sela = 0;
    } else if (runStart != null) {
      sela++;
      if (sela > 1) tutup();
    }
  }
  tutup();
  return rentang;
}

/** Frame bernilai informasi: aktivitas bermakna ATAU produk/model jelas. */
export function frameHasInformation(s: SceneFrameSignal): boolean {
  // G18: piksel kosong mengalahkan label produk/aktivitas unit
  // induk yang diterapkan merata ke semua frame unit campuran.
  if (frameKosongPiksel(s)) return false;
  if (s.emptyMomentType && s.emptyMomentType !== 'none') return false;
  if (s.activityPhase === 'exit_winddown') return false;
  const sharp = Math.max(num(s.sharpness), num(s.centerSharpness));
  const blurCollapsed = sharp > 0 && sharp < 0.1;
  if (blurCollapsed) return false;
  if (s.meaningfulActivity === true) return true;
  if (s.productVisible === true && sharp >= 0.16) return true;
  if (s.modelVisible === true && sharp >= 0.16) return true;
  // Tanpa metadata vision: gerak + tajam cukup sebagai bukti aktivitas;
  // statis + buram/kosong tidak.
  if (s.productVisible == null && s.modelVisible == null && s.meaningfulActivity == null) {
    return frameActivity(s) >= 0.22 && sharp >= 0.16;
  }
  return false;
}

function isForbiddenFrame(s: SceneFrameSignal): boolean {
  if (frameKosongPiksel(s)) return true;
  if (s.emptyMomentType && s.emptyMomentType !== 'none') return true;
  if (s.activityPhase === 'exit_winddown') return true;
  const sharp = Math.max(num(s.sharpness), num(s.centerSharpness));
  if (sharp > 0 && sharp < 0.09) return true; // buram transisi runtuh
  const luma = s.luma;
  if (typeof luma === 'number' && (luma < 0.06 || luma > 0.97)) return true;
  return false;
}

/**
 * Segmentasi shot dari sinyal frame: batas pada lonjakan dhash besar
 * (cut nyata) dengan jarak minimum antar-shot. Shot pendek digabung ke
 * tetangga terdekat agar tidak ada serpihan <0,5 dtk.
 */
export function segmentShots(
  signals: SceneFrameSignal[],
  opts: { minShotSec?: number; cutDistance?: number } = {}
): ShotSegment[] {
  const minShot = opts.minShotSec ?? 0.5;
  const cutDist = opts.cutDistance ?? 26;
  const sorted = [...signals].filter((s) => Number.isFinite(s.t)).sort((a, b) => a.t - b.t);
  if (!sorted.length) return [];
  const bounds: number[] = [sorted[0].t];
  for (let i = 1; i < sorted.length; i++) {
    const d = num(sorted[i].dhashDistance);
    if (d >= cutDist && sorted[i].t - bounds[bounds.length - 1] >= minShot) {
      bounds.push(sorted[i].t);
    }
  }
  const lastT = sorted[sorted.length - 1].t;
  const step = sorted.length > 1 ? Math.max(0.05, sorted[1].t - sorted[0].t) : 0.17;
  bounds.push(lastT + step);
  const shots: ShotSegment[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    const start = bounds[i];
    const end = bounds[i + 1];
    if (end - start < 0.2) continue;
    shots.push(analyzeShot(sorted.filter((s) => s.t >= start && s.t < end), start, end));
  }
  return shots;
}

function analyzeShot(frames: SceneFrameSignal[], start: number, end: number): ShotSegment {
  const acts = frames.map(frameActivity);
  let peakIdx = 0;
  acts.forEach((a, i) => {
    if (a > acts[peakIdx]) peakIdx = i;
  });
  const peak = acts[peakIdx] ?? 0;
  const peakSec = frames[peakIdx]?.t ?? start;
  const mean = acts.length ? acts.reduce((x, y) => x + y, 0) / acts.length : 0;
  const meanSharp = frames.length
    ? frames.reduce((x, s) => x + Math.max(num(s.sharpness), num(s.centerSharpness)), 0) / frames.length
    : 0;
  // Ramp-up: mundur dari puncak selama aktivitas masih di atas 35% puncak.
  let rampIdx = peakIdx;
  while (rampIdx > 0 && acts[rampIdx - 1] >= peak * 0.35) rampIdx--;
  // Ekor: sesudah puncak aktivitas runtuh <30% puncak dan tidak pulih.
  let tailStartSec: number | null = null;
  for (let i = peakIdx + 1; i < frames.length; i++) {
    if (acts[i] < peak * 0.3) {
      const rest = acts.slice(i);
      if (!rest.some((a) => a >= peak * 0.55)) {
        tailStartSec = frames[i].t;
        break;
      }
    }
  }
  const forbiddenFrames = frames.filter(isForbiddenFrame).length;
  const infoFrames = frames.filter(frameHasInformation).length;
  const reasons: string[] = [];
  if (frames.length && infoFrames === 0) reasons.push('tanpa produk/model/aktivitas');
  if (frames.length && forbiddenFrames / frames.length >= 0.6) reasons.push('didominasi transisi/buram/ekor');
  if (meanSharp > 0 && meanSharp < 0.1) reasons.push('buram');
  return {
    startSec: start,
    endSec: end,
    peakSec,
    peakActivity: peak,
    meanActivity: mean,
    meanSharpness: meanSharp,
    tailStartSec,
    rampStartSec: frames[rampIdx]?.t ?? start,
    forbidden: reasons.length > 0,
    forbiddenReasons: reasons,
    evidenceScore: evidenceScore(frames),
  };
}

/**
 * Skor bukti visual murah per adegan/jendela 0..1: puncak aktivitas,
 * onset gerak, skala subjek, ketajaman, kehadiran produk/model.
 */
export function evidenceScore(frames: SceneFrameSignal[]): number {
  if (!frames.length) return 0;
  const acts = frames.map(frameActivity);
  const peak = Math.max(...acts);
  const onset = acts.length > 1 ? Math.max(0, acts[1] - acts[0]) : 0;
  const sharp = frames.reduce((x, s) => x + Math.max(num(s.sharpness), num(s.centerSharpness)), 0) / frames.length;
  const scale = Math.max(0, ...frames.map((s) => num(s.subjectScale)));
  const presence =
    frames.filter((s) => s.productVisible === true || s.modelVisible === true).length / frames.length;
  const info = frames.filter(frameHasInformation).length / frames.length;
  return clamp01(
    peak * 0.34 + Math.min(1, onset * 2.2) * 0.12 + clamp01(sharp) * 0.18 +
      clamp01(scale) * 0.14 + presence * 0.12 + info * 0.1
  );
}

/**
 * Bentuk jendela kandidat dari awal aksi menuju puncak.
 * - Ekor sesudah puncak dipotong (sisakan napas visual singkat).
 * - Jendela yang didominasi ekor/kosong/transisi ditolak keras.
 * - Shot statis produk jelas tetap boleh (pengecualian sadar).
 */
export function shapeCandidateWindow(
  startSec: number,
  endSec: number,
  signals: SceneFrameSignal[],
  opts: {
    allowStaticProduct?: boolean;
    breathAfterPeakSec?: number;
    minDurationSec?: number;
  } = {}
): ShapedWindow {
  const breath = opts.breathAfterPeakSec ?? 0.35;
  const minDur = opts.minDurationSec ?? 0.5;
  const frames = signals
    .filter((s) => s.t >= startSec - 0.001 && s.t < endSec)
    .sort((a, b) => a.t - b.t);
  const reject = (reasons: string[], extra: Partial<ShapedWindow> = {}): ShapedWindow => ({
    startSec,
    endSec,
    hardReject: true,
    rejectReasons: reasons,
    peakSec: null,
    peakInsideWindow: false,
    tailRatio: 0,
    emptyRatio: 1,
    evidenceScore: 0,
    trimmedTailSec: 0,
    ...extra,
  });
  if (!frames.length || endSec - startSec < minDur) {
    // Tanpa sinyal frame kita tidak bisa membuktikan kosong; serahkan ke
    // gerbang metadata vision yang sudah ada (jangan tolak membabi buta).
    return {
      startSec,
      endSec,
      hardReject: false,
      rejectReasons: [],
      peakSec: null,
      peakInsideWindow: false,
      tailRatio: 0,
      emptyRatio: 0,
      evidenceScore: 0.35,
      trimmedTailSec: 0,
    };
  }
  const infoRatio = frames.filter(frameHasInformation).length / frames.length;
  const forbiddenRatio = frames.filter(isForbiddenFrame).length / frames.length;
  const acts = frames.map(frameActivity);
  let peakIdx = 0;
  acts.forEach((a, i) => {
    if (a > acts[peakIdx]) peakIdx = i;
  });
  const peak = acts[peakIdx];
  const peakSec = frames[peakIdx].t;
  // G18: pengecualian produk statis hanya dari frame yang benar-benar
  // bernilai informasi; satu frame tajam (teks plastik di pojok meja
  // kosong) tidak menyelamatkan jendela kosong piksel.
  const staticProduct =
    opts.allowStaticProduct !== false &&
    frames.some(
      (s) =>
        frameHasInformation(s) &&
        s.productVisible === true &&
        Math.max(num(s.sharpness), num(s.centerSharpness)) >= 0.22
    );

  if (infoRatio === 0 && !staticProduct) {
    return reject(['tanpa produk/model/aktivitas bermakna'], { peakSec, emptyRatio: 1 });
  }
  if (forbiddenRatio >= 0.6 && !staticProduct) {
    return reject(['didominasi transisi/buram/ekor penutup'], { peakSec, emptyRatio: 1 - infoRatio });
  }

  // Ekor: aktivitas runtuh sesudah puncak dan tidak pulih, atau fase
  // exit_winddown / kosong beruntun di akhir jendela.
  let tailStart: number | null = null;
  for (let i = peakIdx + 1; i < frames.length; i++) {
    const collapsed = peak > 0.12 && acts[i] < peak * 0.3 && !acts.slice(i).some((a) => a >= peak * 0.55);
    if (collapsed || isForbiddenFrame(frames[i])) {
      tailStart = frames[i].t;
      break;
    }
  }
  let newEnd = endSec;
  let trimmed = 0;
  if (tailStart != null) {
    newEnd = Math.min(endSec, Math.max(peakSec + breath, tailStart));
    trimmed = Math.max(0, endSec - newEnd);
  }
  const tailRatio = endSec > startSec ? trimmed / (endSec - startSec) : 0;
  // G18: awal kosong/terlarang (meja kosong sebelum produk masuk)
  // dipotong simetris dengan ekor: jendela mulai di frame pertama
  // yang bernilai informasi.
  let newStart = startSec;
  const firstInfo = frames.find((s) => frameHasInformation(s) && s.t < newEnd);
  if (firstInfo && firstInfo.t > startSec + 0.01) {
    const leadingForbidden = frames.filter(
      (s) => s.t < firstInfo.t && isForbiddenFrame(s)
    ).length;
    if (leadingForbidden > 0) newStart = firstInfo.t;
  }
  // Jendela yang isinya kebanyakan ekor (puncak sudah lewat di awal lalu
  // lama menuju penutup) ditolak bila sesudah dipotong tidak cukup isi.
  if (newEnd - newStart < minDur) {
    return reject(['jendela didominasi ekor sesudah puncak'], {
      peakSec,
      peakInsideWindow: true,
      tailRatio,
      emptyRatio: 1 - infoRatio,
    });
  }
  const kept = frames.filter((s) => s.t >= newStart && s.t < newEnd);
  const keptInfo = kept.length ? kept.filter(frameHasInformation).length / kept.length : 0;
  if (keptInfo < 0.34 && !staticProduct) {
    return reject(['nilai informasi terlalu rendah (kosong/transisi)'], {
      peakSec,
      peakInsideWindow: peakSec >= newStart && peakSec < newEnd,
      tailRatio,
      emptyRatio: 1 - keptInfo,
    });
  }
  return {
    startSec: Number(newStart.toFixed(3)),
    endSec: Number(newEnd.toFixed(3)),
    hardReject: false,
    rejectReasons: [],
    peakSec,
    peakInsideWindow: peakSec >= newStart && peakSec < newEnd,
    tailRatio,
    emptyRatio: 1 - keptInfo,
    evidenceScore: evidenceScore(kept),
    trimmedTailSec: Number(trimmed.toFixed(3)),
  };
}

export type JudgeAnswer = 'ya' | 'sebagian' | 'tidak';

export interface ClauseJudgeInput {
  productVisible?: boolean | null;
  actionMatchesClause?: boolean | null;
  variantCorrect?: boolean | null;
  isTailOrTransitionOrEmpty?: boolean | null;
  peakInsideWindow?: boolean | null;
  evidenceScore?: number | null;
  /** Gelombang 7: bukti maksud klausa (skorBuktiAdegan). */
  maksudKlausa?: string | null;
  buktiMaksudSkor?: number | null;
  buktiMaksudLolos?: boolean | null;
}

export interface ClauseJudgeVerdict {
  answers: Record<'produkTerlihat' | 'aksiSesuaiKlausa' | 'varianBenar' | 'bukanEkorTransisiKosong', JudgeAnswer>;
  /** Skor 0..1 murni fungsi jawaban — bisa dihitung ulang offline. */
  score: number;
  hardGatePass: boolean;
  failures: string[];
}

const answerOf = (v: boolean | null | undefined): JudgeAnswer =>
  v === true ? 'ya' : v === false ? 'tidak' : 'sebagian';
const answerScore = (a: JudgeAnswer) => (a === 'ya' ? 1 : a === 'sebagian' ? 0.5 : 0);

/** Judge QC per klausa bergerbang keras (konsep judge berbobot, tulis ulang). */
export function judgeClauseVisual(input: ClauseJudgeInput): ClauseJudgeVerdict {
  const answers = {
    produkTerlihat: answerOf(input.productVisible),
    aksiSesuaiKlausa: answerOf(input.actionMatchesClause),
    varianBenar: answerOf(input.variantCorrect),
    bukanEkorTransisiKosong:
      input.isTailOrTransitionOrEmpty === true
        ? ('tidak' as JudgeAnswer)
        : input.isTailOrTransitionOrEmpty === false
          ? ('ya' as JudgeAnswer)
          : ('sebagian' as JudgeAnswer),
  };
  const weights = { produkTerlihat: 0.3, aksiSesuaiKlausa: 0.32, varianBenar: 0.18, bukanEkorTransisiKosong: 0.2 };
  let score =
    answerScore(answers.produkTerlihat) * weights.produkTerlihat +
    answerScore(answers.aksiSesuaiKlausa) * weights.aksiSesuaiKlausa +
    answerScore(answers.varianBenar) * weights.varianBenar +
    answerScore(answers.bukanEkorTransisiKosong) * weights.bukanEkorTransisiKosong;
  if (input.peakInsideWindow === true) score = Math.min(1, score + 0.04);
  if (input.peakInsideWindow === false) score = Math.max(0, score - 0.06);
  // Gelombang 7: maksud membuktikan tanpa bukti = gerbang gagal, skor dibatasi.
  if (typeof input.buktiMaksudSkor === 'number') {
    score = score * 0.75 + Math.max(0, Math.min(1, input.buktiMaksudSkor)) * 0.25;
  }
  if (input.buktiMaksudLolos === false) score = Math.min(score, 0.45);
  const failures: string[] = [];
  if (answers.produkTerlihat === 'tidak') failures.push('produk tidak terlihat');
  if (answers.aksiSesuaiKlausa === 'tidak') failures.push('aksi tidak sesuai klausa');
  if (answers.varianBenar === 'tidak') failures.push('varian/warna salah');
  if (answers.bukanEkorTransisiKosong === 'tidak') failures.push('ekor/transisi/kosong');
  if (input.buktiMaksudLolos === false) {
    failures.push(`bukti maksud klausa belum ada${input.maksudKlausa ? ` (${input.maksudKlausa})` : ''}`);
  }
  return {
    answers,
    score: Number(score.toFixed(4)),
    hardGatePass: failures.length === 0,
    failures,
  };
}
