import fs from "node:fs";
import path from "node:path";
import {
  EKSTENSI_AUDIO,
  EKSTENSI_SKRIP,
  EKSTENSI_VIDEO,
  EKSTENSI_VIDEO_MASUK,
  FOLDER_UTAMA,
  PRESET_KATEGORI_PRODUK,
  VERSI_SKEMA_RENCANA,
  resolusiOutputDefault,
  resolusiWorkspaceDefault,
} from "./config.ts";
import {
  deteksiInfoVideo,
  durasiFile,
  ensureRenderableVideoFile,
  hasValidVideoStream,
  probeVideoFastSummary,
} from "./ffmpeg.ts";
import type {
  GagaswaraScriptBlueprint,
  InfoProyek,
  InfoVideo,
  KonfigurasiData,
  OverlayInfo,
  Rencana,
  SlotRencana,
} from "./types.ts";
import { atomicWriteJsonSync } from "./utils/fs_safe.ts";
import {
  antiUlangAktif,
  auditJendelaFinal,
  bentukKekuranganAdeganUnik,
  cariJendelaBebas,
  hitungFlagPakaiUlang,
  pesanKekuranganAdeganUnik,
  type JendelaSumber,
} from "../../shared/clipcutAntiUlangAdegan.ts";

const ABAIKAN_FOLDER = new Set([
  "editor",
  "bgm",
  "client",
  "node_modules",
  "tests",
  "frames",
  "src",
  "dist",
  "public",
  "workspace",
  "output",
]);

export function daftarFolderProyek(folderUtama?: string | null): string[] {
  const akar = path.resolve(folderUtama || resolusiWorkspaceDefault());
  if (!fs.existsSync(akar)) return [];
  return fs
    .readdirSync(akar)
    .filter((d) => {
      if (d.startsWith(".") || d.startsWith("_") || ABAIKAN_FOLDER.has(d)) return false;
      const full = path.join(akar, d);
      return fs.existsSync(full) && fs.statSync(full).isDirectory();
    })
    .sort((a, b) => a.localeCompare(b));
}

export function namaProyekBerikutnya(folderWorkspace?: string | null): string {
  const daftar = daftarFolderProyek(folderWorkspace);
  let maks = 0;
  for (const d of daftar) {
    const m = d.trim().match(/^projek_(\d+)$/i);
    if (m) {
      maks = Math.max(maks, parseInt(m[1], 10));
    }
  }
  return `projek_${String(maks + 1).padStart(3, "0")}`;
}

export function pastikanProyekAwal(
  folderWorkspace?: string | null,
  proyekAwal?: string | null
): string {
  const akar = path.resolve(folderWorkspace || resolusiWorkspaceDefault());
  fs.mkdirSync(akar, { recursive: true });
  const daftar = daftarFolderProyek(akar);
  if (proyekAwal && daftar.includes(proyekAwal)) return proyekAwal;
  if (!daftar.length) {
    const awal = "projek_001";
    fs.mkdirSync(path.join(akar, awal), { recursive: true });
    return awal;
  }
  return daftar[0];
}

export function selesaikanFolderProyek(
  namaAtauPath: string,
  folderUtama?: string | null
): string {
  const kandidat = namaAtauPath.trim();
  const akarWs = path.resolve(folderUtama || resolusiWorkspaceDefault());
  const paths = [kandidat, path.join(akarWs, kandidat)];
  if (path.resolve(FOLDER_UTAMA) !== akarWs) {
    paths.push(path.join(FOLDER_UTAMA, kandidat));
  }
  for (const p of paths) {
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
      return path.resolve(p);
    }
  }
  throw new Error(`Folder proyek '${namaAtauPath}' tidak ditemukan.`);
}

export function pathOutputProyek(
  namaProyek: string,
  folderProyek: string,
  outputDir?: string | null,
  outputKustom?: string | null,
  campaignSubdir?: string | null
): string {
  if (outputKustom && path.isAbsolute(outputKustom)) {
    const outAbs = path.resolve(outputKustom);
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    return outAbs;
  }
  const targetDir = outputDir !== undefined && outputDir !== null ? outputDir : resolusiOutputDefault();
  if (targetDir) {
    const dirAbs = campaignSubdir
      ? path.resolve(targetDir, campaignSubdir)
      : path.resolve(targetDir);
    fs.mkdirSync(dirAbs, { recursive: true });
    const fileName = outputKustom
      ? path.basename(outputKustom)
      : campaignSubdir
        ? `${namaProyek}.mp4`
        : `hasil_${namaProyek}.mp4`;
    return path.join(dirAbs, fileName);
  }
  const fallbackName = outputKustom ? path.basename(outputKustom) : `hasil_${namaProyek}.mp4`;
  return path.join(path.resolve(folderProyek), fallbackName);
}

export function bacaNamaProdukTxt(folder: string): string | null {
  const p = path.join(folder, "produk.txt");
  if (fs.existsSync(p)) {
    const first = fs.readFileSync(p, "utf8").split(/\r?\n/)[0]?.trim();
    if (first) return first;
  }
  return null;
}

export function bacaGagaswaraBlueprint(folder: string): GagaswaraScriptBlueprint | null {
  const p = path.join(folder, "gagaswara_blueprint.json");
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(p, "utf8")) as GagaswaraScriptBlueprint;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.segments)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function bacaSkripNarasi(folder: string): { path: string | null; teks: string } {
  const prioritas = ["skrip.srt", "skrip.txt", "narasi.txt", "script.txt"];
  for (const nama of prioritas) {
    const p = path.join(folder, nama);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      try {
        return { path: path.resolve(p), teks: fs.readFileSync(p, "utf8").trim() };
      } catch {
        return { path: path.resolve(p), teks: "" };
      }
    }
  }
  const abaikanTxt = new Set(["produk.txt", "requirements.txt", "laporan_lingkungan.txt"]);
  for (const nama of fs.readdirSync(folder).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))) {
    if (nama.startsWith(".") || abaikanTxt.has(nama.toLowerCase())) continue;
    if (EKSTENSI_SKRIP.has(path.extname(nama.toLowerCase()))) {
      const p = path.join(folder, nama);
      if (fs.statSync(p).isFile()) {
        try {
          return { path: path.resolve(p), teks: fs.readFileSync(p, "utf8").trim() };
        } catch {
          return { path: path.resolve(p), teks: "" };
        }
      }
    }
  }
  return { path: null, teks: "" };
}

export function muatInfoProyek(folderProyek: string): InfoProyek {
  const absFolder = path.resolve(folderProyek);
  const nama = path.basename(absFolder);
  const proyekJson = path.join(absFolder, "proyek.json");
  let data: Record<string, any> = {};
  let sumber: string | null = null;

  if (fs.existsSync(proyekJson)) {
    data = JSON.parse(fs.readFileSync(proyekJson, "utf8"));
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      throw new Error("Isi proyek.json harus berupa objek JSON.");
    }
    sumber = proyekJson;
  }

  const gagaswaraBlueprint = bacaGagaswaraBlueprint(absFolder);

  let namaProduk: string | null =
    (typeof gagaswaraBlueprint?.product_name === "string" && gagaswaraBlueprint.product_name.trim()
      ? gagaswaraBlueprint.product_name.trim()
      : null) ||
    (typeof data.nama_produk === "string" ? data.nama_produk.trim() || null : null);
  if (!namaProduk) {
    namaProduk = bacaNamaProdukTxt(absFolder);
  }

  const pengaturan: Record<string, any> = { ...(data.pengaturan || {}) };
  if (data.bahasa && !pengaturan.bahasa) {
    pengaturan.bahasa = data.bahasa;
  }

  const kunciMeta = new Set([
    "nama_produk",
    "kategori_produk",
    "daftar_bukti",
    "hook_text",
    "hook_text_override",
    "cta_text",
    "cta_alasan",
    "bahasa",
    "pengaturan",
    "preset",
    "hook_varian",
    "strategi_hook",
    "strategi_cta",
    "social_caption",
    "hashtags",
    "angle",
    "comment_starters",
    "media_roles",
    "larang_pakai_ulang_ketat",
    "pairing_policy",
  ]);
  for (const [k, v] of Object.entries(data)) {
    if (!kunciMeta.has(k)) {
      pengaturan[k] = v;
    }
  }

  const daftarBukti =
    Array.isArray(gagaswaraBlueprint?.daftar_bukti) && gagaswaraBlueprint.daftar_bukti.length > 0
      ? gagaswaraBlueprint.daftar_bukti.map(String).filter(Boolean)
      : Array.isArray(data.daftar_bukti)
        ? data.daftar_bukti.map(String)
        : [];
  const hookVarianRaw = Array.isArray(data.hook_varian)
    ? data.hook_varian
    : data.hook_varian
      ? [String(data.hook_varian)]
      : [];
  const hookVarian = hookVarianRaw.map((x) => String(x).trim()).filter(Boolean);

  const presetNama = String(data.preset || "").trim().toLowerCase() || null;
  let kategori =
    (typeof gagaswaraBlueprint?.product_category === "string" &&
    gagaswaraBlueprint.product_category.trim()
      ? gagaswaraBlueprint.product_category.trim()
      : null) ||
    data.kategori_produk ||
    null;
  let daftarBuktiFinal = [...daftarBukti];

  if (presetNama && PRESET_KATEGORI_PRODUK[presetNama]) {
    const pDef = PRESET_KATEGORI_PRODUK[presetNama];
    if (!kategori) kategori = pDef.kategori_produk;
    if (!daftarBuktiFinal.length) daftarBuktiFinal = [...pDef.daftar_bukti];
  }

  const mediaRoles: Record<string, "detail" | "demo" | "umum"> = {};
  if (data.media_roles && typeof data.media_roles === "object" && !Array.isArray(data.media_roles)) {
    for (const [fName, roleVal] of Object.entries(data.media_roles)) {
      const r = String(roleVal).toLowerCase();
      if (r === "detail" || r === "demo" || r === "umum") {
        mediaRoles[fName] = r;
      }
    }
  }

  const hookOverride =
    typeof data.hook_text_override === "string" && data.hook_text_override.trim()
      ? data.hook_text_override.trim()
      : null;
  const gagaswaraHook =
    typeof gagaswaraBlueprint?.hook_overlay === "string" && gagaswaraBlueprint.hook_overlay.trim()
      ? gagaswaraBlueprint.hook_overlay.trim()
      : null;
  const gagaswaraCta =
    typeof gagaswaraBlueprint?.cta_text === "string" && gagaswaraBlueprint.cta_text.trim()
      ? gagaswaraBlueprint.cta_text.trim()
      : null;

  return {
    folder: absFolder,
    nama,
    nama_produk: namaProduk,
    kategori_produk: kategori,
    daftar_bukti: daftarBuktiFinal,
    hook_text: hookOverride || gagaswaraHook || data.hook_text || null,
    cta_text: gagaswaraCta || data.cta_text || null,
    cta_alasan: data.cta_alasan || null,
    bahasa: data.bahasa || null,
    pengaturan,
    sumber_config: sumber,
    preset: presetNama,
    hook_varian: hookVarian,
    strategi_hook: data.strategi_hook || null,
    strategi_cta: data.strategi_cta || null,
    social_caption: gagaswaraBlueprint?.social_caption || data.social_caption || null,
    hashtags: Array.isArray(gagaswaraBlueprint?.hashtags)
      ? gagaswaraBlueprint!.hashtags
      : Array.isArray(data.hashtags)
        ? data.hashtags
        : null,
    angle: gagaswaraBlueprint?.angle || data.angle || null,
    comment_starters: Array.isArray(gagaswaraBlueprint?.comment_starters)
      ? gagaswaraBlueprint!.comment_starters
      : Array.isArray(data.comment_starters)
        ? data.comment_starters
        : null,
    media_roles: mediaRoles,
    larang_pakai_ulang_ketat:
      data.pairing_policy !== undefined
        ? data.pairing_policy === "strict_unique"
        : Boolean(data.larang_pakai_ulang_ketat),
    pairing_policy:
      data.pairing_policy === "strict_unique" || data.pairing_policy === "share_pool"
        ? data.pairing_policy
        : data.larang_pakai_ulang_ketat
          ? "strict_unique"
          : "share_pool",
    gagaswara_blueprint: gagaswaraBlueprint,
  };
}

export function terapkanPresetProyek(infoProyek: InfoProyek, preset?: string | null): InfoProyek {
  if (!preset) return infoProyek;
  const k = preset.trim().toLowerCase();
  if (!PRESET_KATEGORI_PRODUK[k]) {
    throw new Error(`Preset '${preset}' tidak dikenal.`);
  }
  const pDef = PRESET_KATEGORI_PRODUK[k];
  infoProyek.preset = k;
  if (!infoProyek.kategori_produk) infoProyek.kategori_produk = pDef.kategori_produk;
  if (!infoProyek.daftar_bukti.length) infoProyek.daftar_bukti = [...pDef.daftar_bukti];
  return infoProyek;
}

export function cariFileMedia(folderProyek: string): { audio: string[]; video: string[] } {
  const audio: string[] = [];
  const video: string[] = [];
  if (!fs.existsSync(folderProyek)) return { audio, video };

  const folderBaseLower = path.basename(path.resolve(folderProyek)).toLowerCase();
  const legacyOutputLower = `hasil_${folderBaseLower}.mp4`;
  const registeredFootage = new Set<string>();
  let registeredVoLower: string | null = null;
  let renderedOutputLower: string | null = null;

  const metaPath = path.join(folderProyek, "_video_meta.json");
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as Record<string, any>;
      for (const arrKey of ["detail_files", "demo_files", "umum_files"]) {
        if (Array.isArray(meta[arrKey])) {
          for (const f of meta[arrKey]) {
            const base = path.basename(String(f || "")).trim().toLowerCase();
            if (base) registeredFootage.add(base);
          }
        }
      }
      if (typeof meta.vo_file === "string" && meta.vo_file.trim()) {
        registeredVoLower = path.basename(meta.vo_file).trim().toLowerCase();
      }
      if (typeof meta.output_file === "string" && meta.output_file.trim()) {
        renderedOutputLower = path.basename(meta.output_file).trim().toLowerCase();
      }
    } catch {
      // ignore unreadable _video_meta.json
    }
  }

  for (const nama of fs
    .readdirSync(folderProyek)
    .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))) {
    const namaLower = nama.toLowerCase();
    if (nama.startsWith(".")) continue;
    const isRegisteredFoot = registeredFootage.has(namaLower);
    const isRegisteredVo = registeredVoLower === namaLower;
    if (!isRegisteredFoot && !isRegisteredVo) {
      if (namaLower.startsWith("sfx_")) continue;
      if (namaLower === legacyOutputLower) continue;
      if (renderedOutputLower && namaLower === renderedOutputLower) continue;
      if (namaLower === "preview_cepat.mp4" || namaLower === "preview.mp4") continue;
    }

    const p = path.join(folderProyek, nama);
    if (!fs.statSync(p).isFile()) continue;
    const ext = path.extname(nama).toLowerCase();
    if (EKSTENSI_AUDIO.has(ext)) {
      audio.push(p);
    } else if (EKSTENSI_VIDEO.has(ext) || EKSTENSI_VIDEO_MASUK.has(ext)) {
      video.push(p);
    }
  }
  return { audio, video };
}

export function selesaikanAudio(
  audioList: string[],
  folderProyek: string,
  pilihanAudio?: string | null
): string {
  if (!audioList.length) {
    throw new Error("Tidak ada file audio (mp3/wav/m4a/aac/ogg/flac) di folder proyek.");
  }
  if (pilihanAudio) {
    for (const p of [pilihanAudio, path.join(folderProyek, pilihanAudio)]) {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return path.resolve(p);
    }
    const match = audioList.find((a) => path.basename(a) === pilihanAudio);
    if (match) return match;
    throw new Error(`File audio '${pilihanAudio}' tidak ditemukan di proyek.`);
  }
  if (audioList.length === 1) return audioList[0];
  return audioList[0];
}

export async function validasiVideo(
  videoList: string[]
): Promise<{ videoSah: string[]; durasiVideo: number[]; peringatan: string[] }> {
  type HasilSatu =
    | { sah: true; currentPath: string; durasi: number }
    | { sah: false; peringatan: string };

  const prosesSatu = async (v: string): Promise<HasilSatu> => {
    let currentPath = v;
    try {
      const stat = fs.statSync(currentPath);
      if (!stat.isFile() || stat.size < 256) {
        return {
          sah: false,
          peringatan: `${path.basename(currentPath)} berukuran kosong/terlalu kecil, dilewati`,
        };
      }

      const ext = path.extname(currentPath).toLowerCase();
      let d: number | null = null;
      let hasStream = false;
      let iv: InfoVideo | null = null;

      if (EKSTENSI_VIDEO.has(ext)) {
        // Satu probe ringkas menggantikan durasiFile + hasValidVideoStream
        // + deteksiInfoVideo (tiga spawn ffprobe) untuk file yang sehat.
        // Fallback lama hanya dijalankan untuk bagian yang tidak terbaca,
        // persis seperti pola di ensureRenderableVideoFile, agar keputusan
        // perbaikan tidak berubah.
        const fast = await probeVideoFastSummary(currentPath);
        d = fast.durasi;
        hasStream = fast.validStream;
        iv = fast.info;
        if (d === null || !Number.isFinite(d)) {
          try {
            d = await durasiFile(currentPath);
          } catch {
            d = null;
          }
        }
        if (!hasStream) {
          hasStream = await hasValidVideoStream(currentPath);
          if (hasStream && !iv) {
            try {
              iv = await deteksiInfoVideo(currentPath);
            } catch {
              iv = null;
            }
          }
        }
      }

      const needsAutoRepair =
        !EKSTENSI_VIDEO.has(ext) ||
        d === null ||
        !Number.isFinite(d) ||
        d < 0.15 ||
        !hasStream ||
        !iv ||
        iv.lebar < 16 ||
        iv.tinggi < 16;

      if (needsAutoRepair) {
        try {
          const repaired = await ensureRenderableVideoFile(currentPath, {
            stripAudio: false,
            forceNormalize: true,
          });
          currentPath = repaired.finalPath;
          d = repaired.durasi;
          hasStream = true;
          const fastSesudah = await probeVideoFastSummary(currentPath);
          iv = fastSesudah.info ?? (await deteksiInfoVideo(currentPath));
        } catch (repairErr: any) {
          return {
            sah: false,
            peringatan: `${path.basename(v)} tidak valid (${repairErr?.message || "codec/header rusak"})`,
          };
        }
      }

      if (!Number.isFinite(d) || Number(d) < 0.15) {
        return {
          sah: false,
          peringatan: `${path.basename(currentPath)} berdurasi tidak valid, dilewati`,
        };
      }
      if (!hasStream || !iv || iv.lebar < 16 || iv.tinggi < 16) {
        return {
          sah: false,
          peringatan: `${path.basename(currentPath)} tidak memiliki stream video yang valid, dilewati`,
        };
      }
      return { sah: true, currentPath, durasi: Number(d) };
    } catch (err: any) {
      return {
        sah: false,
        peringatan: `${path.basename(currentPath)} tidak bisa dibaca atau rusak (${err?.message || "error"}), dilewati`,
      };
    }
  };

  // Paralel terbatas: probe ffprobe memang dibatasi semaphore ffmpeg,
  // tetapi perbaikan (normalisasi) menulis file, jadi konkurensi dijaga
  // kecil. Path duplikat diproses berurutan agar dua perbaikan file yang
  // sama tidak balapan menulis target yang sama. Urutan hasil/peringatan
  // selalu mengikuti urutan masukan.
  // Stem sama di folder sama (a.mp4 + a.mov) juga berurutan: target
  // normalisasi keduanya sama-sama a.mp4.
  const kunciStem = videoList.map((v) => {
    const abs = path.resolve(v);
    return path.join(path.dirname(abs), path.basename(abs, path.extname(abs))).toLowerCase();
  });
  const adaDuplikat = new Set(kunciStem).size !== videoList.length;
  const batasParalel = adaDuplikat ? 1 : 3;
  const hasil: HasilSatu[] = new Array(videoList.length);
  let indeksBerikut = 0;
  const pekerja = async (): Promise<void> => {
    while (indeksBerikut < videoList.length) {
      const i = indeksBerikut++;
      hasil[i] = await prosesSatu(videoList[i]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(batasParalel, videoList.length) }, () => pekerja())
  );

  const videoSah: string[] = [];
  const durasiVideo: number[] = [];
  const peringatan: string[] = [];
  for (const h of hasil) {
    if (h.sah) {
      videoSah.push(h.currentPath);
      durasiVideo.push(h.durasi);
    } else {
      peringatan.push(h.peringatan);
    }
  }
  if (!videoSah.length) {
    const detail = peringatan.length
      ? ` Detail: ${peringatan.slice(0, 3).join("; ")}`
      : " Folder video belum berisi berkas klip video.";
    throw new Error(
      `Tidak ada file video yang valid (mp4/mov/mkv/avi/webm/m4v) di folder proyek.${detail}`
    );
  }
  return { videoSah, durasiVideo, peringatan };
}
export function simpanRencana(rencana: Rencana, rencanaPath: string): string {
  atomicWriteJsonSync(rencanaPath, rencana);
  return rencanaPath;
}

export function muatRencana(rencanaPath: string): Rencana {
  if (!fs.existsSync(rencanaPath)) {
    throw new Error(`File rencana tidak ditemukan: ${rencanaPath}`);
  }
  const data = JSON.parse(fs.readFileSync(rencanaPath, "utf8")) as Rencana;
  if (!data || !Array.isArray(data.slot) || !data.slot.length) {
    throw new Error("Format rencana.json tidak valid atau slot kosong.");
  }

  const folderProyek = path.dirname(path.resolve(rencanaPath));
  const mediaProyek = cariFileMedia(folderProyek);
  let repaired = false;

  const isExistingFile = (p?: string | null): p is string => {
    if (!p) return false;
    try {
      return fs.existsSync(p) && fs.statSync(p).isFile() && fs.statSync(p).size > 0;
    } catch {
      return false;
    }
  };

  // Auto-repair missing or stale audio path (e.g., if _cache/vo_rapi_*.wav was cleaned or moved)
  if (!isExistingFile(data.audio)) {
    const audioBasename = data.audio ? path.basename(data.audio) : "";
    const candidates = [
      audioBasename ? path.join(folderProyek, audioBasename) : "",
      audioBasename ? path.join(folderProyek, "_cache", audioBasename) : "",
      ...mediaProyek.audio,
    ];
    const resolvedAudio = candidates.find((c) => isExistingFile(c));
    if (!resolvedAudio) {
      throw new Error(`File audio pada rencana.json tidak ditemukan: ${data.audio}`);
    }
    data.audio = path.resolve(resolvedAudio);
    repaired = true;
  }

  const resolveSlotVideoPath = (item: SlotRencana): string | null => {
    if (isExistingFile(item.video_path)) return path.resolve(item.video_path);
    const byFile = item.video_file ? path.basename(item.video_file) : "";
    const byPathBase = item.video_path ? path.basename(item.video_path) : "";
    const candidates: string[] = [];
    if (byFile) {
      candidates.push(path.join(folderProyek, byFile));
    }
    if (byPathBase && byPathBase !== byFile) {
      candidates.push(path.join(folderProyek, byPathBase));
    }
    if (Array.isArray(data.video_sumber)) {
      const byId = data.video_sumber.find((v) => Number(v.id) === Number(item.video_id));
      if (byId?.path) candidates.push(byId.path);
      if (byId?.file) candidates.push(path.join(folderProyek, path.basename(byId.file)));
    }
    for (const mv of mediaProyek.video) {
      const b = path.basename(mv);
      if (b === byFile || b === byPathBase) {
        candidates.unshift(mv);
      }
    }
    const found = candidates.find((c) => isExistingFile(c));
    if (found) return path.resolve(found);
    // Final fallback if the project only has valid video(s) in folderProyek
    const firstValid = mediaProyek.video.find((v) => isExistingFile(v));
    return firstValid ? path.resolve(firstValid) : null;
  };

  if (Array.isArray(data.video_sumber)) {
    for (const vs of data.video_sumber) {
      if (!isExistingFile(vs.path)) {
        const candidate = vs.file ? path.join(folderProyek, path.basename(vs.file)) : "";
        const found = isExistingFile(candidate)
          ? candidate
          : mediaProyek.video.find((v) => path.basename(v) === path.basename(vs.file || "")) ||
            mediaProyek.video[0];
        if (found && isExistingFile(found)) {
          vs.path = path.resolve(found);
          vs.file = path.basename(vs.path);
          repaired = true;
        }
      }
    }
  }

  const jendelaProyek = (item: any, idx: number): JendelaSumber => ({
    videoId: item?.video_id ?? null,
    kunciSumber: item?.source_sha256 || null,
    mulai: Number(item?.sumber_mulai || 0),
    durasi: Number(item?.sumber_durasi || item?.durasi || 0),
    unitId: item?.unit ?? null,
    sceneKey:
      item?.sceneKey ||
      (item?.rangkaian_lengkap ? `unboxing:${item?.video_id}:${item?.unit || "full"}` : null),
    dhash: item?.visual_dhash || item?.dhash || null,
    slotIndeks: idx,
    terkunci: Boolean(item?.terkunci),
    holdGroupId: item?.visual_hold_group_id || null,
    callbackEksplisit: Boolean(item?.callback_eksplisit),
  });
  for (let idxSlot = 0; idxSlot < data.slot.length; idxSlot++) {
    const item = data.slot[idxSlot];
    const resolvedVid = resolveSlotVideoPath(item);
    if (!resolvedVid) {
      throw new Error(`Video sumber pada slot ${item.indeks} tidak ditemukan: ${item.video_path}`);
    }
    if (path.resolve(item.video_path || "") !== resolvedVid) {
      item.video_path = resolvedVid;
      item.video_file = path.basename(resolvedVid);
      repaired = true;
    }
    if (!Number.isFinite(Number(item.sumber_mulai)) || Number(item.sumber_mulai) < 0) {
      const durSumber =
        Number((data.video_sumber || []).find((v: any) => Number(v.id) === Number(item.video_id))?.durasi || 0) ||
        Math.max(0.5, Number(item.sumber_durasi || item.durasi || 1));
      const durJendela = Math.max(0.3, Math.min(Number(item.sumber_durasi || item.durasi || 1), durSumber));
      const rentang =
        Number.isFinite(Number((item as any).event_mulai)) && Number.isFinite(Number((item as any).event_akhir))
          ? { mulai: Number((item as any).event_mulai), akhir: Number((item as any).event_akhir), sceneKey: (item as any).sceneKey || null, dhash: (item as any).visual_dhash || null }
          : { mulai: 0, akhir: durSumber, sceneKey: (item as any).sceneKey || null, dhash: (item as any).visual_dhash || null };
      const bebas = antiUlangAktif()
        ? cariJendelaBebas({
            videoId: item.video_id,
            kunciSumber: (item as any).source_sha256 || null,
            rentangEvent: rentang,
            durasi: Math.min(durJendela, rentang.akhir - rentang.mulai),
            terpakai: data.slot.map((lain: any, j: number) => (j === idxSlot ? null : jendelaProyek(lain, j))).filter(Boolean) as JendelaSumber[],
            mulaiDiinginkan: rentang.mulai,
            slotIndeks: idxSlot,
          })
        : { mulai: rentang.mulai, durasi: durJendela };
      item.sumber_mulai = bebas ? Number(bebas.mulai.toFixed(3)) : rentang.mulai;
      if (!bebas) {
        (item as any).footage_kurang = true;
        (item as any).missing_reason =
          "Offset sumber tidak valid dan tidak ada jendela bebas dari adegan slot lain — tambah footage adegan lain.";
        (item as any).suggested_shot_to_record =
          "Tambahkan footage adegan lain (shot berbeda dari produk yang sama).";
      }
      repaired = true;
    }
    if (!Number.isFinite(Number(item.sumber_durasi)) || Number(item.sumber_durasi) < 0.15) {
      item.sumber_durasi = Math.max(0.5, Number(item.durasi) || 1.0);
      repaired = true;
    }
    if (!Number.isFinite(Number(item.faktor_slowmo)) || Number(item.faktor_slowmo) <= 0.2) {
      item.faktor_slowmo = 1;
      repaired = true;
    }
  }

  if (antiUlangAktif() && Array.isArray(data.slot)) {
    const jendela = data.slot.map((item: any, idx: number) => jendelaProyek(item, idx));
    const kekurangan = bentukKekuranganAdeganUnik(auditJendelaFinal(jendela));
    const flags = hitungFlagPakaiUlang(jendela);
    flags.forEach((flag) => {
      const item: any = data.slot[flag.slotIndeks];
      if (!item) return;
      item.pakai_ulang_slot = flag.pakaiUlang;
      item.adegan_berulang_dengan = flag.berulangDengan;
      if (flag.pakaiUlang) {
        item.footage_kurang = true;
        item.missing_reason = item.missing_reason || pesanKekuranganAdeganUnik(kekurangan) || undefined;
        item.suggested_shot_to_record = item.suggested_shot_to_record || kekurangan.saran || undefined;
      }
    });
    data.ringkasan = {
      ...(data.ringkasan || {}),
      kekurangan_adegan_unik: kekurangan,
      ...(pesanKekuranganAdeganUnik(kekurangan)
        ? { kekurangan_adegan_unik_pesan: pesanKekuranganAdeganUnik(kekurangan) }
        : {}),
    } as any;
    if (!kekurangan.ada) delete (data.ringkasan as any).kekurangan_adegan_unik_pesan;
  }

  if (repaired) {
    try {
      simpanRencana(data, rencanaPath);
    } catch {
      // non-fatal if directory is read-only
    }
  }
  return data;
}

/**
 * Gelombang 12: versi logika pemilihan klip yang menghasilkan rencana.
 * Naikkan setiap kali aturan pemilihan berubah material (pool reveal,
 * kontrak pengenalan, anti-ulang) agar render_only tidak diam-diam
 * merender ulang susunan lama yang dibuat logika usang. G12: tier
 * reveal terbungkus-bermerek setara full-bermerek, unit jendela awal
 * terbungkus, guard mutasi/reroll/anti-freeze tier-aware.
 * G13: kata kunci visual-audio keras (bahan/jahitan/merek/kaki
 * jenjang) hanya dijawab adegan pembukti selama tersedia, pool
 * kedua sisi pasangan, guard mutasi bukti kata kunci, QC jujur.
 * G14: saklar mesin perencana lama/baru (dihapuskan di G16).
 * G16: perencana baru satu-satunya; rencana mesin lama / versi <16
 * wajib replanning, permintaan "lama" dari klien lama diabaikan.
 * G19: putar-mundur dihapus total, plastik kosong terlarang,
 * anti-ulang berbasis jendela. G20: tempo kalimat — reveal satu
 * unboxing berkesinambungan panjang, satu kalimat satu potongan,
 * pecahan hanya di batas frasa/kalimat VO. Rencana versi <20
 * (potongan fragmen 1-1,5 dtk, reveal terpisah-pisah) wajib
 * replanning, tidak boleh render_only.
 */
export const VERSI_LOGIKA_PEMILIHAN = 21; // G21 rombak pakem: gerbang reveal kemasan + keseimbangan demo/detail

export interface KeputusanRenderOnly {
  aksi: "render_only" | "replanning";
  versiRencana: number | null;
  versiKini: number;
  alasan: string;
}

/**
 * Keputusan render_only vs replanning dari versi logika rencana.
 * Rencana tanpa versi (dibuat sebelum Gelombang 11) atau versi lebih
 * tua wajib replanning full pipeline; slot terkunci tetap dipertahankan
 * pipeline. Versi lebih baru (rollback aplikasi) tetap render_only agar
 * tidak memaksa downgrade susunan.
 */
export function keputusanRenderOnly(
  rencana:
    | {
        versi_logika_pemilihan?: unknown;
        pengaturan?: Record<string, any> | null;
        ringkasan?: Record<string, any> | null;
      }
    | null
    | undefined,
  mesinDiminta?: "lama" | "baru" | null
): KeputusanRenderOnly {
  // Gelombang 16: mesin baru satu-satunya. Rencana yang bukan hasil
  // mesin baru wajib replanning walau versinya tampak kini; nilai
  // mesinDiminta ("lama" dari klien lama) tidak lagi memilih apa pun.
  void mesinDiminta;
  {
    const mesinRencana =
      rencana?.pengaturan?.mesin_perencana === "baru" ||
      rencana?.ringkasan?.mesin_perencana === "baru"
        ? "baru"
        : "lama";
    if (mesinRencana !== "baru") {
      const mentahMesin = Number(rencana?.versi_logika_pemilihan);
      return {
        aksi: "replanning",
        versiRencana:
          Number.isFinite(mentahMesin) && mentahMesin > 0 ? mentahMesin : null,
        versiKini: VERSI_LOGIKA_PEMILIHAN,
        alasan: `rencana dibuat mesin ${mesinRencana}; susunan disusun ulang dengan perencana baru, slot terkunci dipertahankan.`,
      };
    }
  }
  const mentah = Number(rencana?.versi_logika_pemilihan);
  const versiRencana = Number.isFinite(mentah) && mentah > 0 ? mentah : null;
  if (versiRencana == null) {
    return {
      aksi: "replanning",
      versiRencana: null,
      versiKini: VERSI_LOGIKA_PEMILIHAN,
      alasan:
        "rencana.json belum membawa versi logika pemilihan (dibuat sebelum Gelombang 11); susunan disusun ulang dengan logika kini, slot terkunci dipertahankan.",
    };
  }
  if (versiRencana < VERSI_LOGIKA_PEMILIHAN) {
    return {
      aksi: "replanning",
      versiRencana,
      versiKini: VERSI_LOGIKA_PEMILIHAN,
      alasan: `rencana.json dibuat logika pemilihan v${versiRencana}, kini v${VERSI_LOGIKA_PEMILIHAN}; susunan disusun ulang, slot terkunci dipertahankan.`,
    };
  }
  return {
    aksi: "render_only",
    versiRencana,
    versiKini: VERSI_LOGIKA_PEMILIHAN,
    alasan: `rencana.json sudah memakai logika pemilihan v${versiRencana}.`,
  };
}

/**
 * Gelombang 12 — tier reveal utama satu kandidat/slot/alternatif
 * (server, selaras tier shared yang berubah di G12):
 * 3 = terbungkus bermerek (kemasan utuh, teks merek pada bungkus
 *     terbaca cocok) ATAU rangkaian unboxing lengkap bermerek;
 * 2 = baru dibuka, nametag/merek ditunjukkan bermerek, terbungkus
 *     tanpa merek terbaca, atau rangkaian lengkap tanpa merek;
 * 1 = lolos pengenalan lain (dikeluarkan, merek ditunjukkan tanpa
 *     merek cocok, pengenalan lolos tanpa keadaan tegas);
 * 0 = tidak lolos / dipakai / detail / merek beda / tidak diketahui.
 *
 * Guard lama menyamakan terbungkus-bermerek, baru dibuka, dan nametag
 * sebagai "lolos lemah" yang sama, sehingga swap/rescue/re-pick/QC
 * bisa mengganti kemasan utuh bermerek dengan nametag produk yang
 * sudah dikeluarkan tanpa terdeteksi penurunan. Tier ini membedakannya.
 *
 * Bentuk kandidat yang diterima beragam (kandidat beam, alternatif
 * rencana, slot rencana): pengenalan_lolos boleh tidak ada pada
 * alternatif lama — keadaan pengenalan tegas + merek tidak beda +
 * tidak sedang dipakai cukup untuk menurunkan lolosnya. Tier numerik
 * tersimpan (pengenalan_tier) hanya cadangan bila tidak ada bukti
 * keadaan/rangkaian sama sekali, agar tier warisan pada jendela yang
 * sudah diganti tidak menutupi bukti kini.
 */
export function tierRevealUtamaServer(c: any): number {
  if (!c || typeof c !== "object") return 0;
  const keadaan = String(c.keadaan_produk || c.keadaanProduk || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  const stage = String(c.unboxing_stage || c.unboxingStage || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  const rangkaian =
    Boolean(c.rangkaian_lengkap ?? c.rangkaianLengkap) ||
    stage === "full_unboxing_sequence" ||
    stage === "full_sequence";
  const merekStatus = String(c.merek_status || c.merekStatus || "")
    .trim()
    .toLowerCase();
  if (merekStatus === "beda") return 0;
  const sedangDipakai =
    c.is_product_in_use === true || c.isProductInUse === true;
  // Rangkaian lengkap adalah satu-satunya pengecualian is_product_in_use:
  // jendela mikro berhenti sesudah reveal, sebelum produk dipakai.
  if (sedangDipakai && !rangkaian) return 0;
  const keadaanPengenalan = [
    "terbungkus",
    "dikeluarkan",
    "baru_dibuka",
    "merek_ditunjukkan",
  ].includes(keadaan);
  const lolosEksplisit =
    typeof c.pengenalan_lolos === "boolean"
      ? c.pengenalan_lolos
      : typeof c.pengenalanLolos === "boolean"
        ? c.pengenalanLolos
        : null;
  if (lolosEksplisit === false) return 0;
  const lolos =
    lolosEksplisit === true ||
    keadaanPengenalan ||
    rangkaian ||
    stage === "sealed_package" ||
    stage === "opening_process" ||
    c.jendela_awal_terbungkus === true;
  if (!lolos) {
    const tierTersimpan = Number(c.pengenalan_tier ?? c.tier_pengenalan);
    return Number.isFinite(tierTersimpan)
      ? Math.max(0, Math.min(3, Math.round(tierTersimpan)))
      : 0;
  }
  const merekDisebut = String(c.merek_disebut || c.merekDisebut || "").trim();
  const merekTerbaca = String(c.merek_terbaca || c.merekTerbaca || "").trim();
  const ocr = Array.isArray(c.visible_text_ocr)
    ? c.visible_text_ocr.map((t: unknown) => String(t || "").trim()).filter(Boolean)
    : [];
  // Bermerek = merek cocok dengan yang disebut VO, atau (tanpa merek
  // disebut) teks merek benar-benar terbaca pada kemasan/nametag.
  // OCR asing tanpa status cocok tidak dihitung bermerek.
  const bermerek =
    merekStatus === "cocok" ||
    (!merekDisebut && merekStatus !== "tidak_terbaca" && Boolean(merekTerbaca || ocr.length));
  const terbungkus =
    keadaan === "terbungkus" ||
    stage === "sealed_package" ||
    c.jendela_awal_terbungkus === true;
  if ((terbungkus || rangkaian) && bermerek) return 3;
  if (
    keadaan === "baru_dibuka" ||
    stage === "opening_process" ||
    terbungkus ||
    rangkaian ||
    (keadaan === "merek_ditunjukkan" && bermerek)
  ) {
    return 2;
  }
  return 1;
}

/**
 * Tingkat kontrak pengenalan kandidat (nama lama, semantik tier G12
 * di atas). Dipertahankan sebagai alias agar pemanggil lama ikut
 * tier-aware tanpa definisi kedua yang bisa menyimpang.
 */
export function tingkatKontrakPengenalanKandidat(c: any): number {
  return tierRevealUtamaServer(c);
}

function slotRevealUtama(kini: any, pengganti: any, peranSlot?: string | null): boolean {
  const peran =
    peranSlot || kini?.pengenalan_peran || pengganti?.pengenalan_peran || null;
  return peran === "pengenalan_utama" || Boolean(kini?.slot_pengenalan_produk);
}

/** Gelombang 13: tingkat bukti kata kunci kandidat (terbukti 2 > pendukung 1 > belum_ada 0). */
export function tingkatBuktiKataKunciKandidat(c: any): number {
  if (!c || typeof c !== "object") return 0;
  const status = String(
    c.kata_kunci_status || c.kataKunciStatus || ""
  ).trim().toLowerCase();
  if (status === "terbukti") return 2;
  if (status === "pendukung") return 1;
  if (status === "belum_ada") return 0;
  const tingkat = Number(c.kata_kunci_tingkat ?? c.kataKunciTingkat);
  return Number.isFinite(tingkat) ? Math.max(0, Math.min(2, Math.round(tingkat))) : 0;
}

function kekuatanKataKunciKandidat(kini: any, pengganti: any): string | null {
  const dari = (c: any) =>
    c?.kata_kunci_kekuatan ||
    c?.kataKunciKekuatan ||
    c?.kata_kunci_utama?.kekuatan ||
    c?.kataKunciUtama?.kekuatan ||
    null;
  return dari(kini) || dari(pengganti);
}

/**
 * Gelombang 13: pengganti slot kata kunci KERAS tidak boleh
 * menurunkan bukti yang sudah dicapai (terbukti -> pendukung/
 * belum_ada dilarang). Slot lunak tidak dibatasi (bonus saja).
 */
export function penggantiMenurunkanBuktiKataKunci(
  kini: any,
  pengganti: any
): boolean {
  if (kekuatanKataKunciKandidat(kini, pengganti) !== "keras") return false;
  return (
    tingkatBuktiKataKunciKandidat(pengganti) <
    tingkatBuktiKataKunciKandidat(kini)
  );
}

/**
 * Guard mutasi pasca-beam: pengganti slot pengenalan_utama tidak boleh
 * menurunkan tier reveal yang sudah dicapai pilihan kini (mis.
 * terbungkus-bermerek/full-bermerek tier 3 diganti nametag tier 2 atau
 * dikeluarkan tier 1 oleh swap/rescue/re-pick/QC/anti-ulang).
 * Gelombang 13: guard yang sama juga melindungi bukti kata kunci
 * keras di slot mana pun, sehingga semua titik mutasi yang sudah
 * memakai guard ini (critique swap, rescue, re-pick verifier,
 * anti-ulang final, auto-QC edl, post-render QC) otomatis terlindungi.
 */
export function penggantiMenurunkanKontrakUtama(
  kini: any,
  pengganti: any,
  peranSlot?: string | null
): boolean {
  if (penggantiMenurunkanBuktiKataKunci(kini, pengganti)) return true;
  if (!slotRevealUtama(kini, pengganti, peranSlot)) return false;
  return tierRevealUtamaServer(pengganti) < tierRevealUtamaServer(kini);
}

/**
 * Guard geser jendela slot utama tier 3 (terbungkus/full bermerek):
 * reroll, anti-ulang, jangkar apex generik, dan anti-freeze tidak
 * boleh menggeser awal jendela terpilih keluar momen kemasan utuh
 * (geser maju melewati kemasan, atau mundur jauh ke sebelum kemasan
 * terlihat). Geser kecil <=0,35 dtk untuk penyesuaian halus tetap
 * boleh. Tier di bawah 3 tidak dibatasi guard ini.
 */
export function geserJendelaMenurunkanRevealUtama(
  kini: any,
  mulaiBaru: number,
  peranSlot?: string | null
): boolean {
  if (!slotRevealUtama(kini, null, peranSlot)) return false;
  if (tierRevealUtamaServer(kini) < 3) return false;
  const mulaiKini = Number(kini?.mulai ?? kini?.sumber_mulai);
  if (!Number.isFinite(mulaiKini) || !Number.isFinite(mulaiBaru)) return false;
  return Math.abs(mulaiBaru - mulaiKini) > 0.35;
}

/**
 * Alternatif separuh kedua split anti-freeze slot utama: hanya
 * kandidat dengan tier reveal sama/lebih tinggi yang boleh mengganti
 * separuh jendela utama; video sumber lain tanpa metadata pengenalan
 * (tier 0) tidak pernah cukup. Mengembalikan alternatif terbaik
 * (tier tertinggi, lalu skor bukti) atau null = jangan split.
 */
export function pilihAlternatifSplitAntiFreezeUtama(
  kini: any,
  alternatif: any[] | null | undefined,
  peranSlot?: string | null
): any | null {
  const utama = slotRevealUtama(kini, null, peranSlot);
  const tierKini = utama ? tierRevealUtamaServer(kini) : 0;
  // Gelombang 13: slot kata kunci keras terbukti juga hanya boleh
  // di-split ke alternatif berbukti setara/lebih tinggi.
  const kerasTerbukti =
    kekuatanKataKunciKandidat(kini, null) === "keras" &&
    tingkatBuktiKataKunciKandidat(kini) >= 2;
  if (tierKini <= 0 && !kerasTerbukti) return null;
  const layak = (Array.isArray(alternatif) ? alternatif : []).filter(
    (alt) =>
      (tierKini <= 0 || tierRevealUtamaServer(alt) >= tierKini) &&
      !penggantiMenurunkanBuktiKataKunci(kini, alt)
  );
  if (!layak.length) return null;
  return [...layak].sort(
    (a, b) =>
      tierRevealUtamaServer(b) - tierRevealUtamaServer(a) ||
      tingkatBuktiKataKunciKandidat(b) - tingkatBuktiKataKunciKandidat(a) ||
      Number(b?.skor_bukti_klaim ?? b?.skor?.total ?? 0) -
        Number(a?.skor_bukti_klaim ?? a?.skor?.total ?? 0)
  )[0];
}

const KATA_UMUM_NAMA_PRODUK = new Set([
  // kategori/jenis produk
  "celana", "kulot", "baju", "kaos", "kemeja", "gamis", "dress", "rok",
  "legging", "hijab", "jilbab", "kerudung", "mukena", "atasan", "bawahan",
  "tunik", "outer", "jaket", "sweater", "hoodie", "blus", "blouse",
  "sepatu", "sandal", "tas", "dompet", "jam", "kacamata", "topi",
  "serum", "sunscreen", "toner", "krim", "cream", "lotion", "sabun",
  "shampoo", "sampo", "parfum", "lipstik", "lipstick", "bedak",
  "foundation", "masker", "moisturizer", "cleanser", "essence", "body",
  "handphone", "hp", "ponsel", "laptop", "tablet", "earphone", "headset",
  "charger", "kabel", "speaker", "kamera", "smartwatch", "powerbank",
  "blender", "rice", "cooker", "air", "fryer", "kompor", "panci", "wajan",
  "botol", "tumbler", "gelas", "piring", "sendok", "garpu",
  "produk", "barang", "item", "paket", "set", "bundle", "original", "ori",
  // sifat/pemasaran
  "premium", "murah", "promo", "terbaru", "best", "seller", "viral",
  "adem", "nyaman", "lembut", "halus", "tebal", "tipis", "panjang",
  "pendek", "besar", "kecil", "wanita", "pria", "anak", "dewasa",
  "muslim", "muslimah", "syari", "casual", "formal", "polos", "motif",
  "kekinian", "elegan", "cantik", "bagus", "berkualitas", "awet", "kuat",
  "ringan", "elastis", "melar", "stretch", "anti", "waterproof", "tahan",
  "untuk", "dan", "dengan", "plus", "free", "gratis", "bonus",
  // bahan
  "katun", "rayon", "linen", "denim", "jeans", "kulit", "canvas", "kanvas",
  "sifon", "ceruty", "crinkle", "jersey", "spandek", "polyester", "satin",
  "brukat", "rajut", "flanel", "corduroy", "twill", "voal", "diamond",
  // warna
  "hitam", "putih", "merah", "biru", "hijau", "kuning", "pink", "ungu",
  "coklat", "cokelat", "abu", "navy", "maroon", "cream", "krem", "beige",
  "mocca", "moka", "olive", "sage", "lilac", "dusty", "muda", "tua",
  // ukuran/satuan
  "ukuran", "size", "allsize", "jumbo", "standar", "standart", "ml", "gr",
  "gram", "kg", "cm", "mm", "inch", "inci", "liter", "pcs", "pack",
]);

/**
 * Ekstrak merek dari nama produk polos, mis. "Riliza" -> "Riliza",
 * "Celana Kulot Riliza" -> "Riliza", "Riliza Celana Kulot" -> "Riliza".
 * Kata kategori/sifat/warna/bahan dibuang; sisa 1-2 token dianggap merek.
 * Nama deskripsi panjang (>6 token) atau sisa >2 token -> null (tidak
 * menebak merek dari kalimat pemasaran).
 */
export function ekstrakMerekDariNamaProduk(
  namaProduk?: string | null
): string | null {
  const nama = String(namaProduk || "")
    .replace(/[()[\]{}|/\\]+/g, " ")
    .trim();
  if (!nama) return null;
  const penandaEksplisit = nama.match(
    /\b(?:dari|by|brand|merek|merk)\s+([\p{L}\p{N}][\p{L}\p{N}&.'-]{1,30})(?:\s+([\p{L}\p{N}][\p{L}\p{N}&.'-]{1,20}))?$/iu
  );
  if (penandaEksplisit) {
    const bagian = [penandaEksplisit[1], penandaEksplisit[2]]
      .filter((t): t is string => Boolean(t))
      .map((t) => t.replace(/^[^\p{L}\p{N}&.'-]+|[^\p{L}\p{N}&.'-]+$/gu, ""))
      .filter((t) => {
        const rendah = t.toLowerCase();
        if (!t || t.length < 2) return false;
        if (KATA_UMUM_NAMA_PRODUK.has(rendah)) return false;
        if (/^(?:merek|merk|brand|toko|store|official|shop|kami|kita|anda|kamu|sini|sana|atas|bawah|dalam|luar|x)$/i.test(rendah)) return false;
        if (/^\d+(?:[.,]\d+)?$/.test(rendah)) return false;
        return /[\p{L}]/u.test(t);
      });
    if (bagian.length >= 1 && bagian.length <= 2) {
      return bagian.join(" ").trim();
    }
  }
  const token = nama
    .split(/\s+/)
    .map((t) => t.replace(/^[^\p{L}\p{N}&.'-]+|[^\p{L}\p{N}&.'-]+$/gu, ""))
    .filter(Boolean);
  if (!token.length || token.length > 6) return null;
  const sisa = token.filter((t) => {
    const rendah = t.toLowerCase();
    if (KATA_UMUM_NAMA_PRODUK.has(rendah)) return false;
    if (/^\d+(?:[.,]\d+)?$/.test(rendah)) return false;
    if (/^(?:xs|s|m|l|xl|xxl|xxxl|all)$/.test(rendah) && token.length > 1) return false;
    return /[\p{L}]/u.test(t);
  });
  if (!sisa.length || sisa.length > 2) return null;
  const merek = sisa.join(" ").trim();
  return merek.length >= 2 ? merek : null;
}

export function susunRencana(params: {
  infoProyek: InfoProyek;
  cfg: KonfigurasiData;
  fileAudio: string;
  durAudio: number;
  videoSah: string[];
  durasiVideo: number[];
  slots: any[];
  pilihan: any[];
  pakaiUlang: number;
  catatanTambahan?: Record<string, any>;
  overlayInfo?: OverlayInfo;
}): Rencana {
  const {
    infoProyek,
    cfg,
    fileAudio,
    durAudio,
    videoSah,
    durasiVideo,
    slots,
    pilihan,
    pakaiUlang,
    catatanTambahan,
    overlayInfo,
  } = params;

  const daftarSlot: SlotRencana[] = slots.map((s, i) => {
    const p = pilihan[i];
    const butuh = Number((s.akhir - s.mulai).toFixed(6));
    const vidIdx = Number(p.video);
    const totalVidDur = Number(durasiVideo[vidIdx] || 0);
    const srcStart = Math.max(0, Number(p.mulai) || 0);
    let srcDur = Math.max(0.25, Number(p.panjang) || 0.5);
    const slowmoCap = Math.min(1.12, Math.max(1.0, Number(cfg.slowmo_maks || 1.12)));
    // Gelombang 14: jendela mesin baru terkunci pada keputusan
    // prototipe; jangan diperpanjang mengejar durasi slot.
    const jendelaTerkunci = Boolean(
      p.jendela_terkunci || s.jendela_terkunci || cfg.mesin_perencana === "baru"
    );
    if (
      !jendelaTerkunci &&
      totalVidDur > srcStart + srcDur + 0.05 &&
      butuh > srcDur * slowmoCap
    ) {
      const availHeadroom = Math.max(srcDur, totalVidDur - srcStart - 0.03);
      srcDur = Math.min(availHeadroom, Math.max(srcDur, butuh));
    }
    const gentleRatio = butuh / Math.max(0.15, srcDur);
    const effSlowmo = Number(Math.min(slowmoCap, Math.max(1.0, gentleRatio)).toFixed(6));
    const arahZoom: "in" | "out" = i % 2 === 0 ? "in" : "out";
    const kekuatanZoom = i === 0 ? cfg.zoom_hook : cfg.zoom_maks;

    const slotOverlay = {
      hook_text: null as string | null,
      cta_text: null as string | null,
      subtitle: null as string | null,
    };
    if (overlayInfo) {
      if (overlayInfo.hook_aktif && s.mulai < overlayInfo.hook_akhir) {
        slotOverlay.hook_text = overlayInfo.hook_text;
      }
      if (
        overlayInfo.cta_aktif &&
        (i === slots.length - 1 || s.fase_pacing === "closing" || s.peran_alur === "CTA")
      ) {
        slotOverlay.cta_text = overlayInfo.cta_text;
      }
      if (overlayInfo.subtitle_aktif) {
        slotOverlay.subtitle = s.teks_asli || null;
      }
    }

    return {
      indeks: i,
      mulai: Number(s.mulai.toFixed(6)),
      akhir: Number(s.akhir.toFixed(6)),
      durasi: butuh,
      teks_asli: s.teks_asli ?? null,
      teks_terjemahan: s.teks_terjemahan || s.teks || "",
      padat: Boolean(s.padat),
      kepadatan_kata: s.kepadatan_kata ?? null,
      kata: s.kata || [],
      video_id: vidIdx,
      video_file: path.basename(videoSah[vidIdx]),
      video_path: videoSah[vidIdx],
      sumber_mulai: Number(srcStart.toFixed(6)),
      sumber_durasi: Number(srcDur.toFixed(6)),
      faktor_slowmo: effSlowmo,
      arah_zoom: arahZoom,
      kekuatan_zoom: kekuatanZoom,
      level: Number(p.level),
      unit: Number(p.unit),
      bin: Number(p.bin),
      frame_tengah: p.frame_tengah ?? null,
      jenis_bidikan: p.jenis_bidikan ?? null,
      isi_utama: p.isi_utama ?? null,
      kategori_bukti_klip: [...(p.kategori_bukti || [])],
      skor: { ...(p.skor_detail || {}) },
      alasan: p.alasan || "",
      peran_alur: s.peran_alur ?? null,
      metode_peran: s.metode_peran ?? null,
      ...(s.segmen_nama ? { segmen_nama: s.segmen_nama } : {}),
      ...(s.segmen_indeks != null ? { segmen_indeks: Number(s.segmen_indeks) } : {}),
      ...(s.arahan_visual ? { arahan_visual: s.arahan_visual } : {}),
      ...(s.overlay_segmen ? { overlay_segmen: s.overlay_segmen } : {}),
      ...(s.fase_pacing ? { fase_pacing: s.fase_pacing } : {}),
      label_bukti: [...(s.label_bukti || [])],
      kandidat_alternatif: [...(p.kandidat_alternatif || [])],
      overlay: slotOverlay,
      terkunci: false,
      pakai_ulang_slot: Boolean(p.pakai_ulang_slot),
      ...(Array.isArray(p.adegan_berulang_dengan) && p.adegan_berulang_dengan.length
        ? { adegan_berulang_dengan: p.adegan_berulang_dengan }
        : {}),
      ...(p.pengenalan_peran && !p.slot_pengenalan_produk
        ? { pengenalan_peran: p.pengenalan_peran }
        : {}),
      ...(p.focus_x != null ? { focus_x: Number(p.focus_x) } : {}),
      ...(p.focus_y != null ? { focus_y: Number(p.focus_y) } : {}),
      ...(p.kecemerlangan != null ? { kecemerlangan: Number(p.kecemerlangan) } : {}),
      ...(p.variasi_ulang ? { variasi_ulang: p.variasi_ulang } : {}),
      ...(p.kategori_media ? { kategori_media: p.kategori_media } : {}),
      ...(p.skor_bukti_klaim != null ? { skor_bukti_klaim: Number(p.skor_bukti_klaim) } : {}),
      ...(p.status_bukti ? { status_bukti: p.status_bukti } : {}),
      ...(p.catatan_bukti ? { catatan_bukti: String(p.catatan_bukti) } : {}),
      ...(p.apex_terdeteksi ? { apex_terdeteksi: true } : {}),
      ...(p.event_label ? { event_label: String(p.event_label) } : {}),
      ...(p.roi_box ? { roi_box: p.roi_box } : {}),
      ...(Array.isArray(p.visible_text_ocr) && p.visible_text_ocr.length
        ? { visible_text_ocr: p.visible_text_ocr }
        : {}),
      ...(typeof p.brand_visibility_score === "number"
        ? { brand_visibility_score: Number(p.brand_visibility_score) }
        : {}),
      // False eksplisit dari vision dipertahankan (bukan dibuang jadi
      // tidak diketahui) agar mutasi/QC tidak mensintesis ulang hero.
      ...(typeof p.is_packaging_hero === "boolean"
        ? { is_packaging_hero: p.is_packaging_hero }
        : {}),
      ...(p.rangkaian_lengkap ? { rangkaian_lengkap: true } : {}),
      ...(p.brand_focus_box ? { brand_focus_box: p.brand_focus_box } : {}),
      ...(p.keadaan_produk ? { keadaan_produk: p.keadaan_produk } : {}),
      // Gelombang 12: bukti pengenalan ikut ke rencana agar guard
      // mutasi/QC sesudah beam menilai tier dari bukti yang sama,
      // bukan menebak ulang dari label keadaan saja.
      ...(Array.isArray(p.visible_objects) && p.visible_objects.length
        ? { visible_objects: p.visible_objects }
        : {}),
      ...(Array.isArray(p.visible_parts) && p.visible_parts.length
        ? { visible_parts: p.visible_parts }
        : {}),
      ...(Array.isArray(p.visible_actions) && p.visible_actions.length
        ? { visible_actions: p.visible_actions }
        : {}),
      ...(Array.isArray(p.visual_tags) && p.visual_tags.length
        ? { visual_tags: p.visual_tags }
        : {}),
      ...(Array.isArray(p.fit_roles) && p.fit_roles.length
        ? { fit_roles: p.fit_roles }
        : {}),
      ...(p.kategori_produk ? { kategori_produk: p.kategori_produk } : {}),
      ...(p.unboxing_stage ? { unboxing_stage: p.unboxing_stage } : {}),
      ...(typeof p.is_unboxing_reveal === "boolean"
        ? { is_unboxing_reveal: p.is_unboxing_reveal }
        : {}),
      ...(typeof p.is_product_in_use === "boolean"
        ? { is_product_in_use: p.is_product_in_use }
        : {}),
      ...(typeof p.pengenalan_tier === "number"
        ? { pengenalan_tier: p.pengenalan_tier }
        : {}),
      ...(p.jendela_awal_terbungkus ? { jendela_awal_terbungkus: true } : {}),
      ...(typeof p.awal_terbungkus === "number"
        ? { awal_terbungkus: p.awal_terbungkus }
        : {}),
      ...(p.keadaan_produk_keyakinan != null
        ? { keadaan_produk_keyakinan: Number(p.keadaan_produk_keyakinan) }
        : {}),
      ...(p.merek_terbaca ? { merek_terbaca: p.merek_terbaca } : {}),
      ...(p.warna_dominan_produk ? { warna_dominan_produk: p.warna_dominan_produk } : {}),
      ...(p.varian_label ? { varian_label: p.varian_label } : {}),
      ...(p.slot_pengenalan_produk
        ? {
            slot_pengenalan_produk: true,
            merek_disebut: p.merek_disebut || null,
            merek_status: p.merek_status || null,
            pengenalan_lolos: p.pengenalan_lolos ?? null,
            pengenalan_skor: p.pengenalan_skor ?? null,
            pengenalan_alasan: p.pengenalan_alasan || null,
            ...(p.pengenalan_fallback ? { pengenalan_fallback: true } : {}),
            ...(p.pengenalan_peran ? { pengenalan_peran: p.pengenalan_peran } : {}),
            ...(p.pengenalan_tingkat ? { pengenalan_tingkat: p.pengenalan_tingkat } : {}),
            ...(p.reveal_qc_flag ? { reveal_qc_flag: p.reveal_qc_flag } : {}),
            ...(p.jangkar_kata ? { jangkar_kata: p.jangkar_kata } : {}),
            ...(p.jangkar_merek ? { jangkar_merek: p.jangkar_merek } : {}),
            ...(typeof p.jangkar_tercapai === "boolean"
              ? { jangkar_tercapai: p.jangkar_tercapai }
              : {}),
          }
        : {}),
      // Gelombang 13: kata kunci slot + status bukti pilihan ikut
      // rencana agar guard mutasi/QC/storyboard menilai bukti sama.
      ...(Array.isArray(s.kata_kunci) && s.kata_kunci.length
        ? { kata_kunci: s.kata_kunci }
        : {}),
      ...(s.kata_kunci_utama ? { kata_kunci_utama: s.kata_kunci_utama } : {}),
      ...(typeof s.kata_kunci_jangkar_detik === "number"
        ? { kata_kunci_jangkar_detik: s.kata_kunci_jangkar_detik }
        : {}),
      ...(s.kata_kunci_flag ? { kata_kunci_flag: s.kata_kunci_flag } : {}),
      ...(p.kata_kunci_id || s.kata_kunci_utama?.id
        ? { kata_kunci_id: p.kata_kunci_id || s.kata_kunci_utama.id }
        : {}),
      ...(p.kata_kunci_kekuatan || s.kata_kunci_utama?.kekuatan
        ? {
            kata_kunci_kekuatan:
              p.kata_kunci_kekuatan || s.kata_kunci_utama.kekuatan,
          }
        : {}),
      ...(p.kata_kunci_status ? { kata_kunci_status: p.kata_kunci_status } : {}),
      ...(typeof p.kata_kunci_tingkat === "number"
        ? { kata_kunci_tingkat: p.kata_kunci_tingkat }
        : {}),
      ...(typeof p.kata_kunci_skor === "number"
        ? { kata_kunci_skor: p.kata_kunci_skor }
        : {}),
      ...(p.kata_kunci_alasan ? { kata_kunci_alasan: p.kata_kunci_alasan } : {}),
      ...(p.kata_kunci_saran
        ? {
            kata_kunci_saran: p.kata_kunci_saran,
            // Alias bentuk klien lokal.
            kata_kunci_saran_shot: p.kata_kunci_saran,
          }
        : {}),
      ...(Array.isArray(p.label_bukti_visual) && p.label_bukti_visual.length
        ? { label_bukti_visual: p.label_bukti_visual }
        : {}),
      // Gelombang 14/19: identitas mesin baru + jendela terkunci
      // ikut rencana agar QC/render menghormatinya.
      ...(jendelaTerkunci ? { jendela_terkunci: true } : {}),
      ...(p.mesin_perencana || s.mesin_perencana
        ? { mesin_perencana: p.mesin_perencana || s.mesin_perencana }
        : {}),
      ...(s.perencana_baru ? { perencana_baru: s.perencana_baru } : {}),
      ...(s.emotion_tone ? { emotion_tone: s.emotion_tone } : {}),
      ...(s.energy_score != null ? { energy_score: Number(s.energy_score) } : {}),
      ...(s.vocal_stress_time != null ? { vocal_stress_time: Number(s.vocal_stress_time) } : {}),
      ...(s.vocal_stress_word ? { vocal_stress_word: String(s.vocal_stress_word) } : {}),
      ...(s.dramatic_pause_after != null ? { dramatic_pause_after: Boolean(s.dramatic_pause_after) } : {}),
      ...(s.pace_feel ? { pace_feel: s.pace_feel } : {}),
      ...(s.visual_metaphor ? { visual_metaphor: String(s.visual_metaphor) } : {}),
      ...(s.narrative_genre ? { narrative_genre: s.narrative_genre } : {}),
      ...(s.contrast_role ? { contrast_role: s.contrast_role } : {}),
      ...(s.transition_in ? { transition_in: s.transition_in } : {}),
      ...(s.j_cut_lead_sec != null ? { j_cut_lead_sec: Number(s.j_cut_lead_sec) } : {}),
      ...(s.l_cut_tail_sec != null ? { l_cut_tail_sec: Number(s.l_cut_tail_sec) } : {}),
      ...(s.visual_lead_sec != null ? { visual_lead_sec: Number(s.visual_lead_sec) } : {}),
      ...(p.has_clean_diegetic_audio != null && cfg.diegetic_audio_aktif !== false && !cfg.bisukan_audio_footage
        ? {
            diegetic_audio_aktif: Boolean(p.has_clean_diegetic_audio),
            diegetic_gain: Number(cfg.diegetic_audio_volume ?? 0.18),
          }
        : {}),
      ...(p.apex_sync_offset_ms != null ? { apex_sync_offset_ms: Number(p.apex_sync_offset_ms) } : {}),
      ...(p.apex_start != null ? { apex_start: Number(p.apex_start) } : {}),
      ...(p.apex_end != null ? { apex_end: Number(p.apex_end) } : {}),
      ...(p.apex_peak_t != null ? { apex_peak_t: Number(p.apex_peak_t) } : {}),
      ...(p.luma_avg != null ? { luma_avg: Number(p.luma_avg) } : {}),
      ...(p.warmth_score != null ? { warmth_score: Number(p.warmth_score) } : {}),
      ...(p.motion_direction ? { motion_direction: p.motion_direction } : {}),
      ...(p.affiliate_pillar || s.affiliate_pillar
        ? { affiliate_pillar: (p.affiliate_pillar || s.affiliate_pillar) as SlotRencana["affiliate_pillar"] }
        : {}),
      ...(p.anchor_type ? { anchor_type: p.anchor_type } : {}),
      ...(p.anchor_status ? { anchor_status: p.anchor_status } : {}),
      ...(p.unmatched_visual_gap ? { unmatched_visual_gap: true } : {}),
      ...(p.gap_hint ? { gap_hint: p.gap_hint } : {}),
      ...(p.footage_kurang ? { footage_kurang: true } : {}),
      ...(p.missing_reason ? { missing_reason: p.missing_reason } : {}),
      ...(p.suggested_shot_to_record ? { suggested_shot_to_record: p.suggested_shot_to_record } : {}),
      ...(p.scene_id ? { scene_id: p.scene_id } : {}),
      ...(p.scene_class ? { scene_class: p.scene_class } : {}),
      ...(p.source_sha256 ? { source_sha256: p.source_sha256 } : {}),
      ...(p.verifier_verdict ? { verifier_verdict: p.verifier_verdict } : {}),
      ...(p.verifier_score != null ? { verifier_score: p.verifier_score } : {}),
      ...(p.verifier_reason ? { verifier_reason: p.verifier_reason } : {}),
      ...(p.qc_verifier_status ? { qc_verifier_status: p.qc_verifier_status } : {}),
      ...(p.qc_verifier_skor != null ? { qc_verifier_skor: p.qc_verifier_skor } : {}),
      ...(p.qc_verifier_alasan ? { qc_verifier_alasan: p.qc_verifier_alasan } : {}),
      availability_status: p.footage_kurang || p.unusable_fallback ? "footage_kurang" : "tersedia",
      ...(s.visual_hold_group_id ? { visual_hold_group_id: String(s.visual_hold_group_id) } : {}),
      ...(s.hold_with_prev ? { hold_with_prev: true } : {}),
      ...(typeof p.has_product_visible === "boolean"
        ? { has_product_visible: p.has_product_visible }
        : {}),
      ...(p.unusable_fallback ? { unusable_fallback: true } : {}),
      ...(typeof s.stt_confidence_high === "boolean"
        ? { stt_confidence_high: s.stt_confidence_high }
        : {}),
      ...(s.required_shot_type ? { required_shot_type: s.required_shot_type } : {}),
      ...(s.required_unboxing_stage ? { required_unboxing_stage: s.required_unboxing_stage } : {}),
      ...(typeof s.must_show_product === "boolean" ? { must_show_product: s.must_show_product } : {}),
      ...(typeof s.target_duration_sec === "number" ? { target_duration_sec: s.target_duration_sec } : {}),
      ...(s.audio_note ? { audio_note: String(s.audio_note) } : {}),
      ...((p.segmen_subtype || s.segmen_subtype)
        ? { segmen_subtype: p.segmen_subtype || s.segmen_subtype }
        : {}),
      ...((p.struktur_asli || s.struktur_asli)
        ? { struktur_asli: p.struktur_asli || s.struktur_asli }
        : {}),
      ...(p.skor_keselarasan ? { skor_keselarasan: p.skor_keselarasan } : {}),
      ...(p.brief_klausa ? { brief_klausa: p.brief_klausa } : {}),
      ...(p.repick_hasil ? { repick_hasil: p.repick_hasil } : {}),
      ...(s.alasan_potong ? { alasan_potong: s.alasan_potong } : {}),
      ...(typeof s.breath_before_sec === "number"
        ? { breath_before_sec: s.breath_before_sec }
        : {}),
      ...(p.skor_keselarasan?.syarat_keras
        ? { syarat_keras: p.skor_keselarasan.syarat_keras }
        : {}),
      ...(typeof s.sentence_complete === "boolean"
        ? { sentence_complete: s.sentence_complete }
        : { sentence_complete: true }),
    };
  });

  const bp = infoProyek.gagaswara_blueprint;
  const hasGagaswara = Boolean(bp && Array.isArray(bp.segments) && bp.segments.length > 0);
  const pengaturan = { ...cfg } as Record<string, any>;
  return {
    versi_skema: VERSI_SKEMA_RENCANA,
    versi_logika_pemilihan: VERSI_LOGIKA_PEMILIHAN,
    proyek: infoProyek.nama,
    dibuat_pada: new Date().toISOString().slice(0, 19),
    algoritma: cfg.algoritma,
    audio: fileAudio,
    durasi_audio: Number(durAudio.toFixed(6)),
    struktur_sumber: hasGagaswara ? "gagaswara" : "manual",
    struktur_id: bp?.structure_id ?? null,
    struktur_nama: bp?.structure_name ?? null,
    produk: {
      nama_produk: infoProyek.nama_produk,
      kategori_produk: infoProyek.kategori_produk,
      daftar_bukti: infoProyek.daftar_bukti,
      hook_text: infoProyek.hook_text,
      cta_text: infoProyek.cta_text,
      cta_alasan: infoProyek.cta_alasan || null,
      preset: infoProyek.preset,
      hook_varian: [...infoProyek.hook_varian],
      ...(infoProyek.strategi_hook ? { strategi_hook: infoProyek.strategi_hook } : {}),
      ...(infoProyek.strategi_cta ? { strategi_cta: infoProyek.strategi_cta } : {}),
      ...(infoProyek.social_caption ? { social_caption: infoProyek.social_caption } : {}),
      ...(infoProyek.hashtags?.length ? { hashtags: infoProyek.hashtags } : {}),
      ...(infoProyek.angle ? { angle: infoProyek.angle } : {}),
      ...(infoProyek.comment_starters?.length
        ? { comment_starters: infoProyek.comment_starters }
        : {}),
    },
    pengaturan,
    ringkasan: {
      jumlah_slot: daftarSlot.length,
      potongan_adegan_dipakai_ulang: pakaiUlang,
      durasi_total: Number(daftarSlot.reduce((acc, x) => acc + x.durasi, 0).toFixed(6)),
      ...(catatanTambahan || {}),
    },
    video_sumber: videoSah.map((v, vi) => ({
      id: vi,
      file: path.basename(v),
      path: v,
      durasi: Number(durasiVideo[vi].toFixed(6)),
      ...(infoProyek.media_roles?.[path.basename(v)]
        ? { role: infoProyek.media_roles[path.basename(v)] }
        : {}),
    })),
    slot: daftarSlot,
    ...(overlayInfo ? { overlay: overlayInfo } : {}),
  };
}

export function bersihkanNamaFile(nama: string, fallback: string): string {
  const dasar = path.basename(nama.trim().replace(/\\/g, "/"));
  const bersih = dasar.replace(/[^A-Za-z0-9._ -]/g, "_").replace(/^[ .]+|[ .]+$/g, "");
  return bersih || fallback;
}
