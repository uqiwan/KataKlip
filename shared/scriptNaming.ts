const NOISE_PREFIXES = /^(?:gagaswara|clipcut|project|proyek|kampanye|campaign)[\s_:-]+/i;
const LEADING_CODE_RE = /^(?:skrip\s*|video\s*|script\s*|s)?0*(\d{1,3})(?:\s*[-_]\s*([A-Z]))?(?:\s*[·:._-]\s*|\s+)/i;
const CONCEPT_CODE_RE = /^(?:konsep|concept)\s*#?\s*0*(\d{1,3})?(?:\s*[·:._-]+\s*|\s+|$)/i;
const HOOK_BRACKET_RE = /\s*\[hook\s+([a-z0-9]+)\]\s*$/i;
const TRAILING_RANDOM_TAG_RE = /[_-](?=[a-z0-9]*\d)[a-z0-9]{4}$/i;

const GENERIC_PROJECT_WORDS = new Set([
  'gagaswara',
  'clipcut',
  'project',
  'proyek',
  'video',
  'skrip',
  'script',
  'konten',
  'content',
]);

function normalizeWords(raw: string): string[] {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function toTitleWord(word: string): string {
  if (!word) return '';
  if (/^[A-Z0-9]{2,4}$/.test(word)) return word;
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

export function buildProjectTag(projectName?: string | null, fallback = 'Proyek'): string {
  const cleaned = String(projectName || '').replace(NOISE_PREFIXES, '').trim();
  const words = normalizeWords(cleaned).filter((w) => !GENERIC_PROJECT_WORDS.has(w.toLowerCase()));
  const chosen = (words.length > 0 ? words : normalizeWords(cleaned)).slice(0, 3);
  if (!chosen.length) return fallback;

  let out = '';
  for (const w of chosen) {
    const piece = toTitleWord(w);
    if (!out) {
      out = piece.slice(0, 14);
    } else if (out.length + piece.length <= 14) {
      out += piece;
    } else {
      break;
    }
  }
  return out || fallback;
}

export function extractScriptCodeInfo(
  rawTitle?: string | null,
  fallbackOrder = 1
): { order: number; variantTag: string | null } {
  const src = String(rawTitle || '').trim();
  let order = Math.max(1, Math.round(Number(fallbackOrder) || 1));
  let variantTag: string | null = null;

  const hookMatch = src.match(HOOK_BRACKET_RE);
  if (hookMatch?.[1]) {
    variantTag = hookMatch[1].toUpperCase();
  }

  const leadMatch = src.match(LEADING_CODE_RE);
  if (leadMatch?.[1]) {
    const parsedNum = parseInt(leadMatch[1], 10);
    if (Number.isFinite(parsedNum) && parsedNum >= 1 && parsedNum <= 999) {
      order = parsedNum;
    }
    if (!variantTag && leadMatch[2]) {
      variantTag = leadMatch[2].toUpperCase();
    }
  } else {
    const conceptMatch = src.match(CONCEPT_CODE_RE);
    if (conceptMatch?.[1]) {
      const parsedNum = parseInt(conceptMatch[1], 10);
      if (Number.isFinite(parsedNum) && parsedNum >= 1 && parsedNum <= 999) {
        order = parsedNum;
      }
    }
  }

  return { order, variantTag };
}

export function formatScriptCode(order: number, variantTag?: string | null): string {
  const safeOrder = Math.max(1, Math.round(Number(order) || 1));
  const code = `S${String(safeOrder).padStart(2, '0')}`;
  const cleanVar = String(variantTag || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return cleanVar ? `${code}-${cleanVar}` : code;
}

export function cleanConceptTitle(rawTitle?: string | null, fallback = 'Video'): string {
  let s = String(rawTitle || '').trim();
  if (!s) return fallback;

  s = s.replace(/\.(?:wav|mp3|m4a|aac|ogg|flac|mp4|mov|mkv|webm|srt|txt|blueprint\.json)$/i, '');
  s = s.replace(HOOK_BRACKET_RE, '');
  s = s.replace(/^v\d{3}_/i, '');
  s = s.replace(TRAILING_RANDOM_TAG_RE, '').trim();

  for (let i = 0; i < 4; i++) {
    const before = s;
    s = s.replace(NOISE_PREFIXES, '').trim();
    s = s.replace(LEADING_CODE_RE, '').trim();
    s = s.replace(CONCEPT_CODE_RE, '').trim();
    if (s === before) break;
  }

  s = s.replace(TRAILING_RANDOM_TAG_RE, '').trim();
  s = s.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:konsep|concept)\s*#?\s*\d*\s*[:._-]?\s*/i, '').trim();

  if (!s || /^(?:konsep|concept)\s*\d*$/i.test(s)) return fallback;

  const lettersOnly = s.replace(/[^a-zA-Z]/g, '');
  const isAllLowerOrSlug = lettersOnly.length > 0 && lettersOnly === lettersOnly.toLowerCase();
  if (isAllLowerOrSlug) {
    s = s
      .split(/\s+/)
      .map((w) => toTitleWord(w))
      .join(' ');
  }

  const MAX_LEN = 34;
  if (s.length <= MAX_LEN) return s;

  const sliced = s.slice(0, MAX_LEN);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = lastSpace >= 14 ? sliced.slice(0, lastSpace) : sliced;
  return trimmed.trim();
}

export function formatConsistentScriptTitle(params: {
  order: number;
  rawTitle?: string | null;
  variantTag?: string | null;
  fallbackConcept?: string;
}): string {
  const parsed = extractScriptCodeInfo(params.rawTitle, params.order);
  const order = Math.max(1, Math.round(Number(params.order) || parsed.order || 1));
  const variantTag = params.variantTag ?? parsed.variantTag;
  const code = formatScriptCode(order, variantTag);
  const concept = cleanConceptTitle(params.rawTitle, params.fallbackConcept || `Video ${order}`);
  return `${code}_${concept}`;
}

export function toPascalSlug(rawText?: string | null, maxLen = 24, fallback = 'Video'): string {
  const concept = cleanConceptTitle(rawText, fallback);
  const words = normalizeWords(concept);
  if (!words.length) return fallback;

  let out = '';
  for (const w of words) {
    const piece = toTitleWord(w);
    if (!out) {
      out = piece.slice(0, maxLen);
    } else if (out.length + piece.length <= maxLen) {
      out += piece;
    } else {
      break;
    }
  }
  return out || fallback;
}

function toSafeConceptWordsSlug(rawText?: string | null, maxLen = 30, fallback = 'Video'): string {
  const concept = cleanConceptTitle(rawText, fallback);
  const words = normalizeWords(concept);
  if (!words.length) return fallback;

  const pieces: string[] = [];
  let totalLen = 0;
  for (const w of words) {
    const piece = toTitleWord(w);
    const addLen = pieces.length === 0 ? piece.length : piece.length + 1;
    if (pieces.length === 0) {
      pieces.push(piece.slice(0, maxLen));
      totalLen = pieces[0].length;
    } else if (totalLen + addLen <= maxLen) {
      pieces.push(piece);
      totalLen += addLen;
    } else {
      break;
    }
  }
  return pieces.join('_') || fallback;
}

export function formatBatchDateTag(dateInput?: string | number | Date | null): string {
  if (dateInput === null || dateInput === undefined || dateInput === '') return '';
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (!Number.isFinite(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

export function sanitizeBatchTag(rawTag?: string | null): string {
  const cleaned = String(rawTag || '')
    .trim()
    .replace(/[^a-zA-Z0-9-]+/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 14);
  return cleaned;
}

export function buildProductTag(
  productName?: string | null,
  projectName?: string | null,
  fallback = 'Produk'
): string {
  const cleanedProd = String(productName || '').replace(NOISE_PREFIXES, '').trim();
  const projectWords = new Set(
    normalizeWords(String(projectName || '').replace(NOISE_PREFIXES, '').trim()).map((w) =>
      w.toLowerCase()
    )
  );
  const stopWords = new Set(['dan', 'yang', 'untuk', 'dengan', 'di', 'ke', 'dari', 'ukuran', 'model', 'tipe', 'seri', 'original', 'terbaru']);
  const prodWords = normalizeWords(cleanedProd).filter(
    (w) => !GENERIC_PROJECT_WORDS.has(w.toLowerCase()) && !stopWords.has(w.toLowerCase())
  );
  const distinct = prodWords.filter((w) => !projectWords.has(w.toLowerCase()));
  const chosen = (distinct.length > 0 ? distinct : prodWords.length > 0 ? prodWords : normalizeWords(cleanedProd)).slice(0, 3);
  if (!chosen.length) return fallback;

  let out = '';
  for (const w of chosen) {
    const piece = toTitleWord(w);
    if (!out) {
      out = piece.slice(0, 16);
    } else if (out.length + piece.length <= 16) {
      out += piece;
    } else {
      break;
    }
  }
  return out || fallback;
}

export function formatWaveCode(waveNumber?: number | null): string {
  const safe = Math.max(1, Math.round(Number(waveNumber) || 1));
  const width = safe >= 100 ? 3 : 2;
  return `G${String(safe).padStart(width, '0')}`;
}

export function sanitizeAngleTag(rawAngle?: string | null, fallback = ''): string {
  const src = String(rawAngle || '').trim();
  if (!src) return fallback;
  const map: Array<[RegExp, string]> = [
    [/\b(problem|masalah|solusi|pain)\b/i, 'Problem'],
    [/\bugc\b|user\s*generated|testimoni/i, 'UGC'],
    [/\bpov\b/i, 'POV'],
    [/\bunbox/i, 'Unboxing'],
    [/\b(komparasi|banding|vs|versus)\b/i, 'Komparasi'],
    [/\b(edukasi|tips|tutorial|cara)\b/i, 'Edukasi'],
    [/\b(story|cerita|pengalaman)\b/i, 'Story'],
    [/\b(review|ulasan)\b/i, 'Review'],
    [/\b(promo|diskon|flash|hemat)\b/i, 'Promo'],
    [/\b(before|after)\b/i, 'BeforeAfter'],
    [/\b(soft\s*sell)\b/i, 'SoftSell'],
    [/\b(hard\s*sell|persuasif|scarcity|fomo)\b/i, 'HardSell'],
    [/\b(demo|bukti|uji)\b/i, 'Demo'],
  ];
  for (const [re, tag] of map) {
    if (re.test(src)) return tag;
  }
  const words = normalizeWords(src);
  if (!words.length) return fallback;
  let out = '';
  for (const w of words.slice(0, 2)) {
    const piece = toTitleWord(w);
    if (!out) out = piece.slice(0, 12);
    else if (out.length + piece.length <= 12) out += piece;
    else break;
  }
  return out || fallback;
}

export function sanitizeFilenameStemSafe(stem: string, maxLen = 92): string {
  const cleaned = String(stem || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.\s-]+|[_.\s-]+$/g, '');
  if (cleaned.length <= maxLen) return cleaned || 'Video';
  return cleaned.slice(0, maxLen).replace(/_+$/, '') || 'Video';
}

/**
 * Full hierarchy filename stem matching:
 * `{ProjectTag}_{ProductTag}_{WaveCode}_{ScriptCode}_{AngleTag}`
 * e.g. `CelanaFormal_JumboPria_G02_S03_Problem`
 */
export function buildHierarchyVideoStem(params: {
  projectName?: string | null;
  productName?: string | null;
  waveNumber?: number | null;
  waveCode?: string | null;
  order: number;
  rawTitle?: string | null;
  angle?: string | null;
  angleTag?: string | null;
  variantTag?: string | null;
  fallbackId?: string;
}): string {
  const projectTag = buildProjectTag(params.projectName || params.productName, 'Proyek');
  const productTag = params.productName
    ? buildProductTag(params.productName, params.projectName || '', 'Produk')
    : '';
  const resolvedWaveCode =
    sanitizeBatchTag(params.waveCode) ||
    (params.waveNumber && params.waveNumber > 0 ? formatWaveCode(params.waveNumber) : '');
  const parsed = extractScriptCodeInfo(params.rawTitle, params.order);
  const order = Math.max(1, Math.round(Number(params.order) || parsed.order || 1));
  const scriptCode = formatScriptCode(order, params.variantTag ?? parsed.variantTag);
  const angleTag = sanitizeAngleTag(
    params.angleTag || params.angle || '',
    toPascalSlug(params.rawTitle || params.fallbackId || 'Video', 14, 'Video')
  );

  const includeProduct =
    productTag && productTag.toLowerCase() !== projectTag.toLowerCase();
  const parts = [
    projectTag,
    includeProduct ? productTag : '',
    resolvedWaveCode,
    scriptCode,
    angleTag,
  ].filter(Boolean);

  return sanitizeFilenameStemSafe(parts.join('_'), 92);
}

export function buildDownloadVideoStem(params: {
  projectName?: string | null;
  productName?: string | null;
  waveNumber?: number | null;
  waveCode?: string | null;
  angle?: string | null;
  angleTag?: string | null;
  order: number;
  rawTitle?: string | null;
  variantTag?: string | null;
  batchTag?: string | null;
  batchDate?: string | number | Date | null;
  fallbackId?: string;
}): string {
  // When wave or explicit hierarchy context is supplied, produce the canonical hierarchy name.
  if (params.waveCode || (params.waveNumber && params.waveNumber > 0)) {
    return buildHierarchyVideoStem({
      projectName: params.projectName,
      productName: params.productName,
      waveNumber: params.waveNumber,
      waveCode: params.waveCode,
      order: params.order,
      rawTitle: params.rawTitle,
      angle: params.angle,
      angleTag: params.angleTag,
      variantTag: params.variantTag,
      fallbackId: params.fallbackId,
    });
  }

  const parsed = extractScriptCodeInfo(params.rawTitle, params.order);
  const order = Math.max(1, Math.round(Number(params.order) || parsed.order || 1));
  const variantTag = params.variantTag ?? parsed.variantTag;
  const scriptCode = formatScriptCode(order, variantTag);
  const fallback = params.fallbackId ? toPascalSlug(params.fallbackId, 16, 'Video') : 'Video';
  const conceptSlug = toSafeConceptWordsSlug(params.rawTitle, 32, fallback);
  const cleanBatchTag = sanitizeBatchTag(params.batchTag);
  const dateTag = formatBatchDateTag(params.batchDate);
  const middleParts = [cleanBatchTag, dateTag].filter(Boolean);
  return middleParts.length > 0
    ? `${scriptCode}_${middleParts.join('_')}_${conceptSlug}`
    : `${scriptCode}_${conceptSlug}`;
}

export function buildOrderConceptDownloadStem(params: {
  order: number;
  rawTitle?: string | null;
  variantTag?: string | null;
  fallbackId?: string;
}): string {
  const parsed = extractScriptCodeInfo(params.rawTitle, params.order);
  const order = Math.max(1, Math.round(Number(params.order) || parsed.order || 1));
  const variantTag = params.variantTag ?? parsed.variantTag;
  const scriptCode = formatScriptCode(order, variantTag);
  const fallback = params.fallbackId ? toPascalSlug(params.fallbackId, 16, 'Video') : 'Video';
  const conceptSlug = toSafeConceptWordsSlug(params.rawTitle, 32, fallback);
  return `${scriptCode}_${conceptSlug}`;
}

export function buildProjectZipFilename(
  projectName?: string | null,
  fallback = 'Proyek',
  options?: {
    productName?: string | null;
    waveNumber?: number | null;
    waveCode?: string | null;
    batchTag?: string | null;
    batchDate?: string | number | Date | null;
  }
): string {
  const tag = buildProjectTag(projectName, fallback);
  const prodTag = options?.productName
    ? buildProductTag(options.productName, projectName || '', '')
    : '';
  const includeProd = prodTag && prodTag.toLowerCase() !== tag.toLowerCase();
  const waveCode =
    sanitizeBatchTag(options?.waveCode) ||
    (options?.waveNumber && options.waveNumber > 0 ? formatWaveCode(options.waveNumber) : '');
  const cleanBatchTag = sanitizeBatchTag(options?.batchTag);
  const dateTag = formatBatchDateTag(options?.batchDate);
  const parts = [
    tag,
    includeProd ? prodTag : '',
    waveCode || cleanBatchTag,
    dateTag,
  ].filter(Boolean);
  const stem = sanitizeFilenameStemSafe(parts.join('_'), 84);
  return waveCode ? `${stem}.zip` : `${stem}_PaketVideo.zip`;
}
