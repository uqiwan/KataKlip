import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const MAX_CHUNK_BYTES = 12 * 1024 * 1024; // 12 MB per chunk (well below 32 MiB proxy cap)
export const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB recommended client chunk size
const CHUNK_SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ChunkUploadMeta {
  uploadId: string;
  scopeKey: string;
  filename: string;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
  createdAt: number;
  fingerprint?: string;
  extra: Record<string, unknown>;
}

export interface ChunkUploadInitResult extends ChunkUploadMeta {
  uploadedChunks: number[];
  resumed: boolean;
}

const activeChunkSessions = new Map<string, { sessionDir: string; meta: ChunkUploadMeta }>();

export function isValidUploadId(id: string): boolean {
  return UUID_RE.test(String(id || "").trim());
}

function getChunkSessionRoot(wsRoot: string): string {
  return path.join(path.resolve(wsRoot), "_tmp_chunk_uploads");
}

function readMetaFromDisk(sessionDir: string): ChunkUploadMeta | null {
  const metaPath = path.join(sessionDir, "meta.json");
  if (!fs.existsSync(metaPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(metaPath, "utf8")) as ChunkUploadMeta;
    if (!parsed || !isValidUploadId(parsed.uploadId)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function listUploadedChunkIndices(sessionDir: string, totalChunks: number): number[] {
  const indices: number[] = [];
  for (let i = 0; i < totalChunks; i++) {
    const p = chunkPartPath(sessionDir, i);
    try {
      if (fs.existsSync(p) && fs.statSync(p).size > 0) {
        indices.push(i);
      }
    } catch {
      // ignore
    }
  }
  return indices;
}

function findResumableChunkSession(params: {
  wsRoot: string;
  scopeKey: string;
  fingerprint: string;
  totalSize: number;
  chunkSize: number;
  batchId?: unknown;
}): { sessionDir: string; meta: ChunkUploadMeta } | null {
  const now = Date.now();
  const matches = (meta: ChunkUploadMeta) => {
    if (now - meta.createdAt > CHUNK_SESSION_TTL_MS) return false;
    if (meta.scopeKey !== params.scopeKey) return false;
    if (meta.fingerprint !== params.fingerprint) return false;
    if (meta.totalSize !== params.totalSize) return false;
    if (meta.chunkSize !== params.chunkSize) return false;
    if (params.batchId && meta.extra?.batch_id !== params.batchId) return false;
    return true;
  };

  for (const entry of activeChunkSessions.values()) {
    if (fs.existsSync(entry.sessionDir) && matches(entry.meta)) {
      return entry;
    }
  }

  const root = getChunkSessionRoot(params.wsRoot);
  if (!fs.existsSync(root)) return null;
  try {
    for (const dirName of fs.readdirSync(root)) {
      const sDir = path.join(root, dirName);
      const meta = readMetaFromDisk(sDir);
      if (meta && matches(meta)) {
        const entry = { sessionDir: sDir, meta };
        activeChunkSessions.set(meta.uploadId, entry);
        return entry;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export function cleanupStaleChunkSessions(wsRoot: string, maxAgeMs = CHUNK_SESSION_TTL_MS): number {
  const now = Date.now();
  let removed = 0;

  for (const [id, entry] of activeChunkSessions.entries()) {
    if (now - entry.meta.createdAt > maxAgeMs) {
      activeChunkSessions.delete(id);
      try {
        fs.rmSync(entry.sessionDir, { recursive: true, force: true });
        removed++;
      } catch {
        // ignore
      }
    }
  }

  const root = getChunkSessionRoot(wsRoot);
  if (!fs.existsSync(root)) return removed;
  try {
    for (const dirName of fs.readdirSync(root)) {
      const sDir = path.join(root, dirName);
      try {
        const st = fs.statSync(sDir);
        if (st.isDirectory() && now - st.mtimeMs > maxAgeMs) {
          fs.rmSync(sDir, { recursive: true, force: true });
          activeChunkSessions.delete(dirName);
          removed++;
        }
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  return removed;
}

export function initChunkUploadSession(params: {
  wsRoot: string;
  scopeKey: string;
  filename: string;
  totalSize: number;
  maxTotalBytes: number;
  requestedChunkSize?: number;
  fingerprint?: string;
  extra?: Record<string, unknown>;
}): ChunkUploadInitResult {
  cleanupStaleChunkSessions(params.wsRoot);

  const totalSize = Math.floor(Number(params.totalSize));
  if (!Number.isFinite(totalSize) || totalSize <= 0) {
    throw new Error("Ukuran berkas unggahan tidak valid atau kosong.");
  }
  if (totalSize > params.maxTotalBytes) {
    throw new Error(
      `Ukuran berkas melebihi batas ${Math.round(params.maxTotalBytes / (1024 * 1024))}MB.`
    );
  }

  const reqChunk = Number(params.requestedChunkSize || DEFAULT_CHUNK_BYTES);
  const chunkSize = Math.max(
    256 * 1024,
    Math.min(MAX_CHUNK_BYTES, Number.isFinite(reqChunk) ? Math.floor(reqChunk) : DEFAULT_CHUNK_BYTES)
  );
  const totalChunks = Math.ceil(totalSize / chunkSize);
  if (totalChunks < 1 || totalChunks > 4096) {
    throw new Error("Jumlah potongan unggahan tidak valid.");
  }

  const cleanFingerprint = typeof params.fingerprint === "string" ? params.fingerprint.trim() : "";
  if (cleanFingerprint) {
    const existing = findResumableChunkSession({
      wsRoot: params.wsRoot,
      scopeKey: params.scopeKey,
      fingerprint: cleanFingerprint,
      totalSize,
      chunkSize,
      batchId: params.extra?.batch_id,
    });
    if (existing) {
      const uploadedChunks = listUploadedChunkIndices(
        existing.sessionDir,
        existing.meta.totalChunks
      );
      return {
        ...existing.meta,
        uploadedChunks,
        resumed: true,
      };
    }
  }

  const uploadId = crypto.randomUUID();
  const sessionDir = path.join(getChunkSessionRoot(params.wsRoot), uploadId);
  fs.mkdirSync(sessionDir, { recursive: true });

  const meta: ChunkUploadMeta = {
    uploadId,
    scopeKey: params.scopeKey,
    filename: params.filename,
    totalSize,
    chunkSize,
    totalChunks,
    createdAt: Date.now(),
    ...(cleanFingerprint ? { fingerprint: cleanFingerprint } : {}),
    extra: params.extra || {},
  };
  fs.writeFileSync(path.join(sessionDir, "meta.json"), JSON.stringify(meta, null, 2), "utf8");
  activeChunkSessions.set(uploadId, { sessionDir, meta });
  return {
    ...meta,
    uploadedChunks: [],
    resumed: false,
  };
}

export function getChunkUploadSession(
  wsRoot: string,
  uploadId: string,
  expectedScopeKey?: string
): { sessionDir: string; meta: ChunkUploadMeta } {
  const cleanId = String(uploadId || "").trim();
  if (!isValidUploadId(cleanId)) {
    throw new Error("ID sesi unggahan tidak valid.");
  }

  let entry = activeChunkSessions.get(cleanId);
  if (!entry) {
    const sessionDir = path.join(getChunkSessionRoot(wsRoot), cleanId);
    const meta = readMetaFromDisk(sessionDir);
    if (meta) {
      entry = { sessionDir, meta };
      activeChunkSessions.set(cleanId, entry);
    }
  }
  if (!entry || !fs.existsSync(entry.sessionDir)) {
    throw new Error("Sesi unggahan tidak ditemukan atau sudah kedaluwarsa. Silakan ulangi unggah.");
  }
  if (expectedScopeKey && entry.meta.scopeKey !== expectedScopeKey) {
    throw new Error("Sesi unggahan tidak cocok dengan target proyek.");
  }
  return entry;
}

export function chunkPartPath(sessionDir: string, index: number): string {
  return path.join(sessionDir, `part_${String(index).padStart(6, "0")}.bin`);
}

export function abortChunkUploadSession(wsRoot: string, uploadId: string): void {
  const cleanId = String(uploadId || "").trim();
  if (!isValidUploadId(cleanId)) return;
  const entry = activeChunkSessions.get(cleanId);
  activeChunkSessions.delete(cleanId);
  const sessionDir = entry?.sessionDir || path.join(getChunkSessionRoot(wsRoot), cleanId);
  try {
    if (fs.existsSync(sessionDir)) {
      fs.rmSync(sessionDir, { recursive: true, force: true });
    }
  } catch {
    // ignore
  }
}

export async function assembleChunkSessionToFile(params: {
  wsRoot: string;
  uploadId: string;
  destTempPath: string;
  expectedScopeKey?: string;
}): Promise<{
  meta: ChunkUploadMeta;
  tempPath: string;
  sizeBytes: number;
  sha256: string;
}> {
  const { sessionDir, meta } = getChunkUploadSession(
    params.wsRoot,
    params.uploadId,
    params.expectedScopeKey
  );

  for (let i = 0; i < meta.totalChunks; i++) {
    const p = chunkPartPath(sessionDir, i);
    if (!fs.existsSync(p)) {
      throw new Error(
        `Potongan berkas ke-${i + 1} dari ${meta.totalChunks} belum diterima server. Silakan ulangi unggah.`
      );
    }
  }

  const absDest = path.resolve(params.destTempPath);
  await fs.promises.mkdir(path.dirname(absDest), { recursive: true });

  const hash = crypto.createHash("sha256");
  const out = fs.createWriteStream(absDest);
  let sizeBytes = 0;

  try {
    for (let i = 0; i < meta.totalChunks; i++) {
      const partFile = chunkPartPath(sessionDir, i);
      await new Promise<void>((resolve, reject) => {
        const rs = fs.createReadStream(partFile);
        rs.on("data", (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          sizeBytes += buf.length;
          hash.update(buf);
          if (!out.write(buf)) {
            rs.pause();
            out.once("drain", () => rs.resume());
          }
        });
        rs.on("end", () => resolve());
        rs.on("error", (err) => reject(err));
      });
    }

    await new Promise<void>((resolve, reject) => {
      out.on("error", reject);
      out.end(() => resolve());
    });

    if (sizeBytes !== meta.totalSize) {
      throw new Error(
        `Ukuran berkas hasil penggabungan (${sizeBytes} byte) tidak sesuai ukuran asli (${meta.totalSize} byte).`
      );
    }

    const sha256 = hash.digest("hex");
    abortChunkUploadSession(params.wsRoot, meta.uploadId);

    return {
      meta,
      tempPath: absDest,
      sizeBytes,
      sha256,
    };
  } catch (err) {
    try {
      out.destroy();
    } catch {
      // ignore
    }
    try {
      if (fs.existsSync(absDest)) fs.unlinkSync(absDest);
    } catch {
      // ignore
    }
    throw err;
  }
}
