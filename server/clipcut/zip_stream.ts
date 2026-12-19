import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Writable } from "node:stream";

export interface ZipEntryInput {
  archiveName: string;
  filePath: string;
  sizeBytes?: number;
  mtime?: Date;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function updateCrc32(crc: number, buf: Buffer): number {
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

async function computeFileCrc32AndSize(filePath: string): Promise<{ crc32: number; size: number }> {
  let crc = 0;
  let size = 0;
  const stream = fs.createReadStream(filePath, { highWaterMark: 256 * 1024 });
  for await (const chunk of stream) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    crc = updateCrc32(crc, b);
    size += b.length;
  }
  return { crc32: crc >>> 0, size };
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const mins = date.getMinutes();
  const secs = Math.floor(date.getSeconds() / 2);
  const dosTime = ((hours & 0x1f) << 11) | ((mins & 0x3f) << 5) | (secs & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

async function writeChunk(dest: Writable, buf: Buffer): Promise<void> {
  if (dest.destroyed) {
    throw new Error("Koneksi unduhan ditutup.");
  }
  const ok = dest.write(buf);
  if (!ok) {
    await new Promise<void>((resolve, reject) => {
      const onDrain = () => {
        cleanup();
        resolve();
      };
      const onErr = (err: Error) => {
        cleanup();
        reject(err);
      };
      const onClose = () => {
        cleanup();
        reject(new Error("Koneksi unduhan dibatalkan."));
      };
      const cleanup = () => {
        dest.off("drain", onDrain);
        dest.off("error", onErr);
        dest.off("close", onClose);
      };
      dest.on("drain", onDrain);
      dest.on("error", onErr);
      dest.on("close", onClose);
    });
  }
}

interface CentralRecord {
  nameBuf: Buffer;
  crc32: number;
  size: number;
  dosTime: number;
  dosDate: number;
  localOffset: number;
}

/**
 * Streams a standard STORE-mode (uncompressed) ZIP archive directly to a Writable stream.
 * Ideal for already-compressed H.264/AAC .mp4 files with minimal CPU and constant memory.
 */
export async function streamZipStoreArchive(
  entries: ZipEntryInput[],
  dest: Writable
): Promise<{ totalBytes: number; fileCount: number }> {
  const centralRecords: CentralRecord[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.archiveName.replace(/^\/+/, "");
    const nameBuf = Buffer.from(cleanName, "utf8");
    const st = fs.statSync(entry.filePath);
    const mtime = entry.mtime || st.mtime || new Date();
    const { dosTime, dosDate } = toDosTimeDate(mtime);
    const { crc32, size } = await computeFileCrc32AndSize(entry.filePath);

    // Local File Header (30 bytes + filename)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0); // signature
    lfh.writeUInt16LE(20, 4); // version needed (2.0)
    lfh.writeUInt16LE(0x0800, 6); // general purpose flag: UTF-8 filename
    lfh.writeUInt16LE(0, 8); // compression method: 0 (STORE)
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(crc32 >>> 0, 14);
    lfh.writeUInt32LE(size >>> 0, 18); // compressed size
    lfh.writeUInt32LE(size >>> 0, 22); // uncompressed size
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28); // extra field length

    const localOffset = offset;
    await writeChunk(dest, lfh);
    await writeChunk(dest, nameBuf);
    offset += lfh.length + nameBuf.length;

    const readStream = fs.createReadStream(entry.filePath, { highWaterMark: 256 * 1024 });
    for await (const chunk of readStream) {
      const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      await writeChunk(dest, b);
      offset += b.length;
    }

    centralRecords.push({
      nameBuf,
      crc32,
      size,
      dosTime,
      dosDate,
      localOffset,
    });
  }

  const cdStartOffset = offset;
  let cdSize = 0;

  for (const rec of centralRecords) {
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0); // central file header signature
    cdh.writeUInt16LE(20, 4); // version made by
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cdh.writeUInt16LE(0, 10); // STORE
    cdh.writeUInt16LE(rec.dosTime, 12);
    cdh.writeUInt16LE(rec.dosDate, 14);
    cdh.writeUInt32LE(rec.crc32 >>> 0, 16);
    cdh.writeUInt32LE(rec.size >>> 0, 20);
    cdh.writeUInt32LE(rec.size >>> 0, 24);
    cdh.writeUInt16LE(rec.nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30); // extra field len
    cdh.writeUInt16LE(0, 32); // file comment len
    cdh.writeUInt16LE(0, 34); // disk number start
    cdh.writeUInt16LE(0, 36); // internal attrs
    cdh.writeUInt32LE(0, 38); // external attrs
    cdh.writeUInt32LE(rec.localOffset >>> 0, 42);

    await writeChunk(dest, cdh);
    await writeChunk(dest, rec.nameBuf);
    cdSize += cdh.length + rec.nameBuf.length;
    offset += cdh.length + rec.nameBuf.length;
  }

  // End of Central Directory Record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // cd start disk
  eocd.writeUInt16LE(centralRecords.length, 8);
  eocd.writeUInt16LE(centralRecords.length, 10);
  eocd.writeUInt32LE(cdSize >>> 0, 12);
  eocd.writeUInt32LE(cdStartOffset >>> 0, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  await writeChunk(dest, eocd);
  offset += eocd.length;

  return { totalBytes: offset, fileCount: centralRecords.length };
}

/**
 * Materializes a deterministic STORE-mode ZIP file in a cache directory so Express can serve it
 * with full Accept-Ranges / 206 Partial Content chunking (< 4 MiB per response).
 */
export async function ensureCachedZipStoreArchive(
  cacheDir: string,
  prefix: string,
  entries: ZipEntryInput[]
): Promise<string> {
  const sigParts = entries.map((e) => {
    const st = fs.statSync(e.filePath);
    return `${e.archiveName}|${e.filePath}|${st.size}|${st.mtimeMs}`;
  });
  const hash = crypto
    .createHash("sha256")
    .update(sigParts.join("\n"))
    .digest("hex")
    .slice(0, 16);

  fs.mkdirSync(cacheDir, { recursive: true });
  const finalZip = path.join(cacheDir, `${prefix}_${hash}.zip`);
  if (fs.existsSync(finalZip) && fs.statSync(finalZip).size >= 22) {
    return finalZip;
  }

  const tmpZip = path.join(
    cacheDir,
    `.${prefix}_${hash}_${process.pid}_${Date.now()}.zip.tmp`
  );
  try {
    const ws = fs.createWriteStream(tmpZip);
    await streamZipStoreArchive(entries, ws);
    await new Promise<void>((resolve, reject) => {
      ws.end(() => resolve());
      ws.on("error", reject);
    });
    fs.renameSync(tmpZip, finalZip);
  } catch (err) {
    try {
      if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip);
    } catch {
      // ignore
    }
    throw err;
  }

  // Keep at most 3 cached zip bundles per prefix
  try {
    const oldFiles = fs
      .readdirSync(cacheDir)
      .filter((f) => f.startsWith(`${prefix}_`) && f.endsWith(".zip") && path.join(cacheDir, f) !== finalZip)
      .map((f) => {
        const fp = path.join(cacheDir, f);
        return { fp, mtimeMs: fs.statSync(fp).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (let i = 2; i < oldFiles.length; i++) {
      try {
        fs.unlinkSync(oldFiles[i].fp);
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore cache sweep failure
  }

  return finalZip;
}
