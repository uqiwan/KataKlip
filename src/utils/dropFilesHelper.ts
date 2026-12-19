/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

async function readAllDirectoryEntries(reader: any): Promise<any[]> {
  const all: any[] = [];
  while (true) {
    const batch: any[] = await new Promise((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (!batch || batch.length === 0) break;
    all.push(...batch);
  }
  return all;
}

async function collectFilesFromEntry(entry: any): Promise<File[]> {
  if (!entry) return [];
  if (entry.isFile) {
    return new Promise((resolve) => {
      entry.file(
        (file: File) => resolve([file]),
        () => resolve([])
      );
    });
  }
  if (entry.isDirectory) {
    try {
      const reader = entry.createReader();
      const children = await readAllDirectoryEntries(reader);
      const nested = await Promise.all(children.map((child) => collectFilesFromEntry(child)));
      return nested.flat();
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Extracts all dropped files, recursively traversing dropped macOS/Windows folders
 * via webkitGetAsEntry() when available so dragging a folder works in 1 step.
 */
export async function extractFilesFromDataTransfer(dt: DataTransfer | null): Promise<File[]> {
  if (!dt) return [];
  const items = dt.items ? Array.from(dt.items) : [];
  const entries = items
    .map((item) => (typeof (item as any).webkitGetAsEntry === 'function' ? (item as any).webkitGetAsEntry() : null))
    .filter(Boolean);

  if (entries.length > 0 && entries.some((e) => e.isDirectory)) {
    const nested = await Promise.all(entries.map((entry) => collectFilesFromEntry(entry)));
    const flat = nested.flat();
    if (flat.length > 0) return flat;
  }

  return Array.from(dt.files || []);
}
