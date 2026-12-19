/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ProductBrief, ScriptItem, TeleprompterKeywordSection } from '../types';

export type { TeleprompterKeywordSection };

export interface PrompterLine {
  id: string;
  rawText: string;
  tokens: PrompterToken[];
}

export interface PrompterToken {
  text: string;
  type: 'normal' | 'emphasis' | 'pause-short' | 'pause-long' | 'cta' | 'promo';
}

export interface PrompterConcept {
  id: string;
  conceptNumber: number;
  title: string;
  angle: string;
  estimatedDuration: number;
  wordCount: number;
  lines: PrompterLine[];
  keywordSections: TeleprompterKeywordSection[];
}

// Kata benda/generik yang TIDAK boleh ditebalkan sendirian tanpa frasa konteksnya
const GENERIC_NOUNS_NEVER_ALONE = new Set([
  'bahan', 'ukuran', 'model', 'warna', 'produk', 'barang', 'desain',
  'lampu', 'baju', 'celana', 'meja', 'kamar', 'wajah', 'kulit', 'rambut',
  'orang', 'kita', 'kamu', 'aku', 'saya', 'yang', 'untuk', 'dengan',
]);

// Pola frasa semantik multi-kata (masalah, spesifikasi, keunggulan, manfaat, angka, CTA)
const SEMANTIC_PHRASE_PATTERNS: Array<{
  regex: RegExp;
  type: 'emphasis' | 'promo' | 'cta';
  priority: number;
}> = [
  // CTA Multi-platform & ajakan aksi spesifik
  {
    regex: /\b(?:klik\s+)?keranjang\s+(?:kiri\s+bawah|kanan\s+bawah|bawah(?:\s+video(?:\s+ini)?)?|kuning)\b/gi,
    type: 'cta',
    priority: 10,
  },
  {
    regex: /\b(?:klik\s+link\s+di\s+bio|cek\s+link\s+di\s+bio|checkout\s+sekarang|co\s+sekarang|beli\s+sekarang|ambil\s+promonya|pesan\s+sekarang|langsung\s+cek)\b/gi,
    type: 'cta',
    priority: 9,
  },
  // Harga, diskon & angka spesifik dengan satuan
  {
    regex: /\bRp\.?\s*[\d.,]+(?:\s*(?:ribuan|ribu|rb|juta|jt))?\b/gi,
    type: 'promo',
    priority: 9,
  },
  {
    regex: /\b\d+(?:[.,]\d+)?\s*(?:%|ribuan|ribu|rb|detik|menit|jam|hari|minggu|bulan|mAh|watt|w|volt|v|derajat|cm|mm|m|ml|liter|l|gram|gr|kg|tingkat|mode|warna|varian|ukuran|lapis|kali|x)\b(?:\s+[a-zA-Z0-9-]{2,18})?/gi,
    type: 'emphasis',
    priority: 9,
  },
  {
    regex: /\b(?:diskon|promo|cashback|potongan\s+harga|gratis\s+ongkir|harga\s+(?:terjangkau|spesial|promo|miring)|stok\s+terbatas)\b(?:\s+\d+%?)?/gi,
    type: 'promo',
    priority: 9,
  },
  // Masalah audiens / pain points spesifik (frasa bermakna)
  {
    regex: /\b(?:bahan(?:nya)?\s+(?:gampang|mudah|cepat)\s+(?:banget\s+)?kusut|(?:gampang|mudah|cepat)\s+(?:banget\s+)?kusut)\b/gi,
    type: 'emphasis',
    priority: 10,
  },
  {
    regex: /\b(?:penampilan\s+(?:jadi\s+|kelihatan\s+|terlihat\s+)?kucel|(?:kelihatan|terlihat)\s+kucel)\b/gi,
    type: 'emphasis',
    priority: 9,
  },
  {
    regex: /\b(?:sering\s+(?:pusing|lelah|pegel|pegal|ribet|sebel|kesel|repot|rusak|redup|macet|bocor|luntur)|kurang\s+terang|terlalu\s+remang|cepat\s+(?:redup|rusak|habis|panas|luntur|pudar)|meja\s+(?:kost\s+)?sempit|kabel\s+melintang)\b/gi,
    type: 'emphasis',
    priority: 9,
  },
  // Spesifikasi & keunggulan produk bermakna
  {
    regex: /\b(?:ukuran\s+khusus\s+jumbo|khusus\s+ukuran\s+(?:besar|jumbo)|potongan\s+slimfit|jahitan\s+rapi|kualitas\s+premium|desain(?:nya)?\s+(?:ringkas|lipat|ergonomis|minimalis|elegan))\b/gi,
    type: 'emphasis',
    priority: 10,
  },
  {
    regex: /\b(?:isi\s+ulang\s+(?:pakai\s+)?USB-?C|baterai(?:nya)?\s+isi\s+ulang|bisa\s+ditekuk\s+sesuka\s+kita|leher\s+lampunya\s+lentur|tahan\s+lama|anti\s+(?:air|slip|kusut|karat|luntur|bau)|ramah\s+di\s+kantong|aman\s+pas\s+mati\s+lampu)\b/gi,
    type: 'emphasis',
    priority: 9,
  },
  // Manfaat & payoff emosional
  {
    regex: /\b(?:adem\s+di\s+mata|nggak\s+bikin\s+(?:silau|sakit|gerah|sesak|begah|ribet)|tidak\s+bikin\s+silau|jauh\s+lebih\s+(?:fokus|nyaman|rapi|hemat|awet|praktis|percaya\s+diri)|mata\s+(?:tetap\s+)?nyaman|(?:tetap\s+)?kelihatan\s+rapi|praktis\s+banget|beneran\s+awet|hemat\s+tempat|hemat\s+waktu|hemat\s+listrik)\b/gi,
    type: 'emphasis',
    priority: 9,
  },
];

// Kata pengisi pembuka kalimat yang dibuang saat membuat pemicu ingatan singkat (Kata Kunci)
const FILLER_OPENER_REGEX =
  /^(?:siapa\s+di\s+sini\s+yang(?:\s+kalau)?|pernah\s+nggak\s+sih(?:\s+kamu)?|sering\s+(?:sebel|kesel|nggak)\s+nggak\s+sih,?|awalnya\s+(?:aku|saya|gue)?\s*ragu\s+(?:ada|kalau)?|jujur\s+(?:aja\s+)?|tau\s+nggak\s+sih,?|nah,?\s*|jadi,?\s*|soalnya\s+|pas\s+dicoba,?\s*|buat\s+(?:kalian\s+|kamu\s+)?yang(?:\s+lagi)?\s+|kalau\s+(?:kamu|kalian)\s+|bayangin\s+deh,?\s*|yuk\s+|ini\s+(?:dia|nih)\s+)/i;

const VISUAL_DEMO_VERBS_REGEX =
  /\b(tunjuk|tunjukkan|perlihatkan|sorot|dekat|close[\s-]?up|pegang|genggam|lipat|buka|tekuk|sentuh|pencet|tekan|colok|pakai|kenakan|oles|tuang|putar|geser|arahkan|tampilkan|coba|uji|demo|zoom|shot|angle|framing|adegan|ekspresi|banding|before|after|usap|semprot|sapu|rekam|shoot|pose|ambil|cek|tampak|lihat|fokus|detail|kamera)\b/i;

/**
 * Membersihkan elemen non-skrip seperti arahan visual, petunjuk kamera, dan label bagian.
 */
export function cleanNonScriptDirectives(text: string): string {
  let cleaned = text;

  // Lindungi arahan jeda [JEDA...] atau (JEDA...) sebelum menghapus bracket lain
  cleaned = cleaned.replace(/\[\s*(jeda|pause)[^\]]*\]/gi, (match) => {
    const content = match.replace(/[\[\]]/g, '').trim();
    return ` __PAUSE_DIRECTIVE_${content}__ `;
  });
  cleaned = cleaned.replace(/\(\s*(jeda|pause)[^)]*\)/gi, (match) => {
    const content = match.replace(/[()]/g, '').trim();
    return ` __PAUSE_DIRECTIVE_${content}__ `;
  });

  // Hapus arahan [Visual: ...] atau (Visual: ...) atau [Audio: ...] dsb
  cleaned = cleaned.replace(/\[\s*(visual|audio|musik|sfx|b-roll|scene|arahan|kamera|tampilan)[^\]]*\]/gi, ' ');
  cleaned = cleaned.replace(/\(\s*(visual|audio|musik|sfx|b-roll|scene|arahan|kamera|tampilan)[^)]*\)/gi, ' ');

  // Hapus tag bracket umum seperti [Visual] atau [B-roll], tanpa menyentuh penanda frasa [[...]]
  cleaned = cleaned.replace(/(?<!\[)\[(?!\[)[^\]\[]{3,50}\](?!\])/g, ' ');

  // Hapus label segmen seperti "Hook:", "Problem:", "Demo:", "CTA:", "Voiceover:"
  cleaned = cleaned.replace(/^(hook|problem|masalah|demo|solusi|value|nilai|cta|call to action|voiceover|narasi|dialog|skrip):\s*/gim, ' ');
  cleaned = cleaned.replace(/\b(hook|problem|masalah|demo|solusi|value|cta|voiceover|narasi):\s*/gi, ' ');

  // Hapus tanda kutip luar
  cleaned = cleaned.replace(/^["'“‘]+|["'”’]+$/g, '').trim();

  // Bersihkan spasi ganda
  cleaned = cleaned.replace(/[ \t]+/g, ' ').trim();

  return cleaned;
}

/**
 * Menghasilkan hash ringan yang stabil dari dialog & arahan visual skrip
 * untuk menandai apakah format teleprompter AI masih valid setelah edit/refine.
 */
export function computeScriptDialogueHash(script: Pick<ScriptItem, 'segments' | 'voiceoverOnly'>): string {
  const segText = (script.segments || [])
    .map((s) => `${(s.spokenDialogue || '').trim()}::${(s.visualDirection || '').trim()}`)
    .join('|');
  const base = segText || (script.voiceoverOnly || '').trim();
  let hash = 2166136261;
  for (let i = 0; i < base.length; i++) {
    hash ^= base.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `tp_${(hash >>> 0).toString(36)}`;
}

/**
 * Mengambil gabungan teks dialog asli skrip tanpa mengubah isi/urutan.
 */
export function getScriptDialogueBlocks(script: Pick<ScriptItem, 'segments' | 'voiceoverOnly'>): string[] {
  const dialogueBlocks: string[] = [];
  if (script.segments && script.segments.length > 0) {
    for (const seg of script.segments) {
      if (seg.spokenDialogue && seg.spokenDialogue.trim()) {
        dialogueBlocks.push(seg.spokenDialogue.trim());
      }
    }
  }
  if (dialogueBlocks.length === 0 && script.voiceoverOnly) {
    return script.voiceoverOnly
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
  }
  return dialogueBlocks;
}

/**
 * Ekstrak kata-kata kunci produk untuk membantu deteksi frasa fallback.
 */
export function extractProductKeywords(productName?: string): string[] {
  if (!productName) return [];
  const stopWords = new Set(['dan', 'atau', 'yang', 'untuk', 'dengan', 'dari', 'bisa', 'buat', 'pada', 'ini', 'itu']);
  return productName
    .replace(/[^\w\s]/gi, ' ')
    .split(/\s+/)
    .map((w) => w.trim().toUpperCase())
    .filter((w) => w.length >= 3 && !stopWords.has(w.toLowerCase()));
}

/**
 * Memecah teks narasi menjadi baris-baris per kalimat secara cerdas.
 */
export function splitIntoSentences(text: string): string[] {
  const cleaned = cleanNonScriptDirectives(text);
  if (!cleaned) return [];

  // Lindungi singkatan umum dan format harga agar tidak terpotong sembarangan
  const protectedText = cleaned
    .replace(/Rp\.\s*/gi, 'Rp_')
    .replace(/\bdll\./gi, 'dll_')
    .replace(/\bdsb\./gi, 'dsb_')
    .replace(/\bs\/d\b/gi, 's_d')
    .replace(/\bno\./gi, 'no_');

  // Pisahkan berdasarkan titik, tanda seru, tanda tanya, atau baris baru
  const rawParts = protectedText.split(/(?<=[.!?\n])\s+/);

  const sentences: string[] = [];

  for (const part of rawParts) {
    const restored = part
      .replace(/Rp_/g, 'Rp. ')
      .replace(/dll_/g, 'dll.')
      .replace(/dsb_/g, 'dsb.')
      .replace(/s_d/g, 's/d')
      .replace(/no_/g, 'no.')
      .trim();

    if (restored.length > 0) {
      sentences.push(restored);
    }
  }

  return sentences;
}

function classifyPhraseType(phrase: string): 'emphasis' | 'promo' | 'cta' {
  const upper = phrase.toUpperCase();
  if (/\b(KERANJANG|CHECKOUT|LINK DI BIO|CO SEKARANG|BELI SEKARANG|PESAN SEKARANG)\b/.test(upper)) {
    return 'cta';
  }
  if (/\b(DISKON|PROMO|CASHBACK|ONGKIR|VOUCHER|RP|RIBU|TERJANGKAU|SPESIAL|BONUS)\b/.test(upper)) {
    return 'promo';
  }
  return 'emphasis';
}

/**
 * Memvalidasi bahwa teks intonasi AI 100% mempertahankan kata-kata dan urutan skrip asli
 * (tidak meringkas, menambah, atau mengubah gaya bahasa).
 */
export function verifyIntonationWordingPreserved(
  annotatedText: string,
  expectedOriginalText: string
): boolean {
  const normalizeForComparison = (src: string) =>
    cleanNonScriptDirectives(src)
      .replace(/\[\[|\]\]/g, '')
      .replace(/\s*\/\/\s*/g, ' ')
      .replace(/\s*\/\s*/g, ' ')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);

  const expectedWords = normalizeForComparison(expectedOriginalText);
  const actualWords = normalizeForComparison(annotatedText);

  if (expectedWords.length === 0 || actualWords.length === 0) return false;
  if (expectedWords.length !== actualWords.length) return false;

  for (let i = 0; i < expectedWords.length; i++) {
    if (expectedWords[i] !== actualWords[i]) return false;
  }
  return true;
}

/**
 * Mem-parse satu kalimat beranotasi AI (`[[frasa penting]]`, `/`, `//`) menjadi rawText asli + PrompterToken[].
 */
export function parseAnnotatedSentenceTokens(annotatedSentence: string): {
  rawText: string;
  tokens: PrompterToken[];
} {
  const trimmed = annotatedSentence.trim();
  const cleanRaw = trimmed
    .replace(/\[\[|\]\]/g, '')
    .replace(/\s*\/\/\s*/g, ' ')
    .replace(/\s*\/\s*/g, ' ')
    .replace(/\s+([.,!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const tokens: PrompterToken[] = [];
  // Tokenisasi berurutan untuk [[frasa]], //, /, atau teks biasa
  const markerRegex = /\[\[([^\]]+)\]\]|(\/\/)|(\/)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const pushPlainChunk = (chunk: string) => {
    const parts = chunk.trim().split(/\s+/).filter(Boolean);
    for (const part of parts) {
      tokens.push({ text: part, type: 'normal' });
    }
  };

  while ((match = markerRegex.exec(trimmed)) !== null) {
    if (match.index > lastIndex) {
      pushPlainChunk(trimmed.slice(lastIndex, match.index));
    }

    if (match[1] !== undefined) {
      const phraseText = match[1].trim();
      if (phraseText) {
        // Cek apakah tepat setelah ]] ada tanda baca menempel (mis. "]]?" atau "]],")
        let attachedPunct = '';
        const afterChar = trimmed[markerRegex.lastIndex];
        if (afterChar && /^[.,!?]$/.test(afterChar)) {
          attachedPunct = afterChar;
          markerRegex.lastIndex += 1;
        }
        tokens.push({
          text: `${phraseText}${attachedPunct}`,
          type: classifyPhraseType(phraseText),
        });
      }
    } else if (match[2] !== undefined) {
      if (tokens.length > 0 && tokens[tokens.length - 1].type !== 'pause-long' && tokens[tokens.length - 1].type !== 'pause-short') {
        tokens.push({ text: '//', type: 'pause-long' });
      }
    } else if (match[3] !== undefined) {
      if (tokens.length > 0 && tokens[tokens.length - 1].type !== 'pause-short' && tokens[tokens.length - 1].type !== 'pause-long') {
        tokens.push({ text: '/', type: 'pause-short' });
      }
    }

    lastIndex = markerRegex.lastIndex;
  }

  if (lastIndex < trimmed.length) {
    pushPlainChunk(trimmed.slice(lastIndex));
  }

  // Pastikan setiap kalimat diakhiri dengan jeda panjang (//)
  if (tokens.length > 0) {
    const last = tokens[tokens.length - 1];
    if (last.type === 'pause-short') {
      last.type = 'pause-long';
      last.text = '//';
    } else if (last.type !== 'pause-long') {
      tokens.push({ text: '//', type: 'pause-long' });
    }
  }

  return { rawText: cleanRaw, tokens };
}

/**
 * Mem-parse seluruh naskah beranotasi AI menjadi PrompterLine[],
 * dengan validasi ketat agar isi, urutan, dan gaya bahasa asli terjaga 100%.
 */
export function parseIntonationAnnotatedText(
  annotatedText: string,
  expectedOriginalText: string,
  scriptIdPrefix: string
): PrompterLine[] | null {
  if (!annotatedText || !annotatedText.trim()) return null;
  if (!verifyIntonationWordingPreserved(annotatedText, expectedOriginalText)) {
    return null;
  }

  // Lindungi titik singkatan & Rp. sebelum pecah kalimat
  const protectedText = annotatedText
    .replace(/Rp\.\s*/gi, 'Rp_')
    .replace(/\bdll\./gi, 'dll_')
    .replace(/\bdsb\./gi, 'dsb_')
    .replace(/\bs\/d\b/gi, 's_d')
    .replace(/\bno\./gi, 'no_');

  // Split kalimat berdasarkan [.!?] (termasuk jika diikuti ]]) atau baris baru
  const rawParts = protectedText.split(/(?<=[.!?](?:\]\])?(?:\s*\/\/)?)\s+|\n+/);
  const lines: PrompterLine[] = [];

  for (const rawPart of rawParts) {
    const restored = rawPart
      .replace(/Rp_/g, 'Rp. ')
      .replace(/dll_/g, 'dll.')
      .replace(/dsb_/g, 'dsb.')
      .replace(/s_d/g, 's/d')
      .replace(/no_/g, 'no.')
      .trim();

    if (!restored) continue;
    const parsed = parseAnnotatedSentenceTokens(restored);
    if (parsed.rawText && parsed.tokens.length > 0) {
      lines.push({
        id: `${scriptIdPrefix}-line-${lines.length}`,
        rawText: parsed.rawText,
        tokens: parsed.tokens,
      });
    }
  }

  return lines.length > 0 ? lines : null;
}

interface SemanticMatchSpan {
  start: number;
  end: number;
  type: 'emphasis' | 'promo' | 'cta';
  priority: number;
}

/**
 * Mencari frasa semantik penting pada satu klausa tanpa over-bolding atau kata benda generik sendirian.
 */
function findSemanticEmphasisSpans(
  clauseText: string,
  productKeywords: string[],
  maxSpansAllowed: number
): SemanticMatchSpan[] {
  const candidates: SemanticMatchSpan[] = [];

  for (const pat of SEMANTIC_PHRASE_PATTERNS) {
    const regex = new RegExp(pat.regex.source, pat.regex.flags);
    let m: RegExpExecArray | null;
    while ((m = regex.exec(clauseText)) !== null) {
      const matched = m[0].trim();
      if (!matched) continue;
      candidates.push({
        start: m.index,
        end: m.index + m[0].length,
        type: pat.type,
        priority: pat.priority,
      });
    }
  }

  // Tambahkan deteksi frasa produk berangkai (2–4 kata mengandung kata kunci produk) jika belum tercover
  if (productKeywords.length > 0) {
    const escapedKws = productKeywords
      .filter((k) => k.length >= 3 && !GENERIC_NOUNS_NEVER_ALONE.has(k.toLowerCase()))
      .slice(0, 6)
      .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

    if (escapedKws.length > 0) {
      const productPhraseRegex = new RegExp(
        `\\b(?:[a-zA-Z0-9-]+\\s+){0,2}(?:${escapedKws.join('|')})(?:\\s+[a-zA-Z0-9-]+){0,2}\\b`,
        'gi'
      );
      let pm: RegExpExecArray | null;
      while ((pm = productPhraseRegex.exec(clauseText)) !== null) {
        const words = pm[0].trim().split(/\s+/);
        // Hindari menangkap kata sambung di pinggir
        const trimEdges = (ws: string[]) => {
          const stop = new Set(['ini', 'itu', 'yang', 'dan', 'atau', 'dengan', 'untuk', 'di', 'ke', 'dari', 'ada', 'jadi', 'pas', 'kalau', 'buat', 'soalnya', 'sama', 'pakai']);
          let s = 0;
          let e = ws.length;
          while (s < e && stop.has(ws[s].toLowerCase())) s++;
          while (e > s && stop.has(ws[e - 1].toLowerCase())) e--;
          return ws.slice(s, e);
        };
        const cleanedWords = trimEdges(words);
        if (cleanedWords.length >= 2) {
          const phraseStr = cleanedWords.join(' ');
          const idx = clauseText.indexOf(phraseStr, pm.index);
          if (idx !== -1) {
            candidates.push({
              start: idx,
              end: idx + phraseStr.length,
              type: 'emphasis',
              priority: 7,
            });
          }
        }
      }
    }
  }

  // Urutkan berdasarkan prioritas tertinggi lalu panjang frasa terpanjang
  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return (b.end - b.start) - (a.end - a.start);
  });

  const selected: SemanticMatchSpan[] = [];
  const totalWords = Math.max(1, clauseText.split(/\s+/).filter(Boolean).length);
  const maxHighlightedWords = Math.max(2, Math.ceil(totalWords * 0.4));
  let usedHighlightedWords = 0;

  for (const cand of candidates) {
    if (selected.length >= maxSpansAllowed) break;
    const spanText = clauseText.slice(cand.start, cand.end).trim();
    const spanWords = spanText.split(/\s+/).filter(Boolean);
    if (spanWords.length === 1 && GENERIC_NOUNS_NEVER_ALONE.has(spanWords[0].toLowerCase())) {
      continue;
    }
    const overlaps = selected.some((s) => !(cand.end <= s.start || cand.start >= s.end));
    if (overlaps) continue;
    if (usedHighlightedWords + spanWords.length > maxHighlightedWords && selected.length > 0) {
      continue;
    }
    selected.push(cand);
    usedHighlightedWords += spanWords.length;
  }

  return selected.sort((a, b) => a.start - b.start);
}

/**
 * Memformat kalimat tunggal secara deterministik dengan jeda intonasi (/ dan //)
 * serta penekanan frasa bermakna (menghindari over-bolding dan kata generik terisolasi).
 */
export function formatSentenceTokens(sentence: string, productKeywords: string[] = []): PrompterToken[] {
  let text = cleanNonScriptDirectives(sentence);
  if (!text) return [];

  // Jika sudah beranotasi [[...]] dari AI, langsung parse
  if (text.includes('[[')) {
    return parseAnnotatedSentenceTokens(text).tokens;
  }

  // Sisipkan penanda jeda pendek (/) pada koma dan konjungsi alami bila kalimat panjang
  text = text.replace(/\s*,\s*/g, ' / ');

  const wordsCount = text.replace(/\s*\/\s*/g, ' ').split(/\s+/).filter(Boolean).length;
  const maxSentenceSpans = Math.max(1, Math.min(3, Math.ceil(wordsCount / 6)));

  // Bagi berdasarkan jeda '/' agar frasa penekanan tidak menyeberangi batas jeda
  const clauses = text.split(/\s+\/\s+/);
  const tokens: PrompterToken[] = [];
  let remainingSpanBudget = maxSentenceSpans;

  clauses.forEach((clause, cIdx) => {
    const cleanClause = clause.trim();
    if (!cleanClause) return;

    const clauseBudget = Math.max(1, Math.min(remainingSpanBudget, 2));
    const spans = remainingSpanBudget > 0
      ? findSemanticEmphasisSpans(cleanClause, productKeywords, clauseBudget)
      : [];
    remainingSpanBudget = Math.max(0, remainingSpanBudget - spans.length);

    let cursor = 0;
    const pushNormalWords = (segment: string) => {
      const ws = segment.trim().split(/\s+/).filter(Boolean);
      for (const w of ws) {
        if (w.startsWith('__PAUSE_DIRECTIVE_') && w.endsWith('__')) {
          tokens.push({ text: '//', type: 'pause-long' });
        } else {
          tokens.push({ text: w, type: 'normal' });
        }
      }
    };

    for (const span of spans) {
      if (span.start > cursor) {
        pushNormalWords(cleanClause.slice(cursor, span.start));
      }
      let endIdx = span.end;
      // Serap tanda baca yang langsung menempel setelah frasa
      while (endIdx < cleanClause.length && /^[.,!?]$/.test(cleanClause[endIdx])) {
        endIdx++;
      }
      const phraseText = cleanClause.slice(span.start, endIdx).trim();
      if (phraseText) {
        tokens.push({ text: phraseText, type: span.type });
      }
      cursor = endIdx;
    }

    if (cursor < cleanClause.length) {
      pushNormalWords(cleanClause.slice(cursor));
    }

    if (cIdx < clauses.length - 1) {
      tokens.push({ text: '/', type: 'pause-short' });
    }
  });

  if (tokens.length > 0 && tokens[tokens.length - 1].type !== 'pause-long') {
    tokens.push({ text: '//', type: 'pause-long' });
  }

  return tokens;
}

/**
 * Mengubah segmentName mentah menjadi judul bagian Kata Kunci yang bersih dan berurutan.
 */
function mapSegmentNameToSectionTitle(segmentName: string, index: number, total: number): string {
  const upper = (segmentName || '').toUpperCase();
  if (upper.includes('PROBLEM') || upper.includes('MASALAH') || upper.includes('AGITATE')) {
    return 'MASALAH AUDIENS';
  }
  if (upper.includes('HOOK') || upper.includes('TEASER')) {
    return index === 0 ? 'PEMBUKA / HOOK' : 'PEMICU PERHATIAN';
  }
  if (upper.includes('SOLUSI') || upper.includes('SOLUTION') || upper.includes('REVEAL')) {
    return 'SOLUSI & PRODUK';
  }
  if (upper.includes('FEATURE') || upper.includes('KEUNGGULAN') || upper.includes('PROOF') || upper.includes('REASON')) {
    return 'KEUNGGULAN PRODUK';
  }
  if (upper.includes('DEMO')) {
    return 'DEMONSTRASI PRODUK';
  }
  if (upper.includes('BENEFIT') || upper.includes('DESIRE') || upper.includes('PAYOFF') || upper.includes('VALUE')) {
    return 'MANFAAT UTAMA';
  }
  if (upper.includes('CTA') || index === total - 1) {
    return 'AJAKAN / CTA';
  }
  const cleaned = upper.replace(/[^A-Z0-9\s+&]/g, '').trim();
  return cleaned || `POIN ${index + 1}`;
}

const TRAILING_DANGLING_WORDS = new Set([
  'yang', 'dan', 'atau', 'di', 'ke', 'dari', 'untuk', 'buat', 'dengan', 'pakai',
  'adalah', 'kalau', 'pas', 'saat', 'waktu', 'supaya', 'agar', 'biar', 'bisa',
  'lebih', 'paling', 'beneran', 'nggak', 'tidak', 'tak', 'sangat', 'cukup',
  'agak', 'sering', 'masih', 'jadi', 'kayak', 'seperti', 'nya',
]);

/**
 * Meringkas satu kalimat/klausa menjadi frasa pemicu ingatan singkat (2–6 kata), bukan kalimat utuh.
 */
function distillToMemoryTriggerPhrase(clause: string): string {
  let phrase = cleanNonScriptDirectives(clause)
    .replace(/[.!?]+$/g, '')
    .trim();

  // Buang frasa pengisi pembuka berulang kali sampai inti informasi
  for (let i = 0; i < 2; i++) {
    phrase = phrase.replace(FILLER_OPENER_REGEX, '').trim();
  }
  phrase = phrase.replace(/^(?:dan|atau|tapi|karena|jadi|untuk|biar|agar|supaya|yang)\s+/i, '').trim();

  let words = phrase.split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';

  // Buang demonstratif awal ("Ini", "Itu", "Ada") bila masih menyisakan cukup kata inti
  if (words.length >= 4 && /^(?:ini|itu|ada)$/i.test(words[0])) {
    words = words.slice(1);
  }

  let trimmedWords = words;
  if (words.length > 6) {
    // Jika kata ke-6 adalah pre-modifier/negasi (mis. "nggak", "lebih", "beneran"), ikutkan kata ke-7 agar maknanya utuh
    if (
      words.length >= 7 &&
      /^(?:nggak|tidak|tak|lebih|paling|beneran|sangat|cukup|bisa|kurang|gampang|mudah|cepat|makin)$/i.test(words[5])
    ) {
      trimmedWords = words.slice(0, 7);
    } else {
      trimmedWords = words.slice(0, 6);
    }
  }

  // Jangan pernah meninggalkan kata sambung/penghubung menggantung di akhir frasa
  while (
    trimmedWords.length > 2 &&
    TRAILING_DANGLING_WORDS.has(trimmedWords[trimmedWords.length - 1].toLowerCase().replace(/[^a-z0-9]/gi, ''))
  ) {
    trimmedWords = trimmedWords.slice(0, -1);
  }

  const formatted = trimmedWords.join(' ').replace(/[,:;]+$/, '').trim();
  if (formatted.length < 3) return '';
  return formatted.charAt(0).toUpperCase() + formatted.slice(1) + '.';
}

/**
 * Memisahkan petunjuk tindakan demonstrasi visual singkat dari arahan visual segmen.
 */
function distillVisualDemoCues(visualDirection?: string): string[] {
  const raw = (visualDirection || '').trim();
  if (!raw || raw.length < 6 || /^[-–—.]+$/.test(raw)) return [];

  const clauses = raw
    .split(/(?<=[.!])\s+|,\s*(?:lalu|sambil|kemudian)\s+|\s+(?:lalu|sambil|kemudian)\s+/i)
    .map((c) => c.trim().replace(/[.!?]+$/, ''))
    .filter((c) => c.length >= 6);

  const cues: string[] = [];
  for (const clause of clauses) {
    if (!VISUAL_DEMO_VERBS_REGEX.test(clause)) continue;
    const words = clause.split(/\s+/).filter(Boolean);
    const concise = words.slice(0, 6).join(' ');
    if (concise.length >= 5) {
      const normalized = concise.charAt(0).toUpperCase() + concise.slice(1) + '.';
      if (!cues.includes(normalized)) {
        cues.push(normalized);
      }
    }
    if (cues.length >= 2) break;
  }

  // Fallback ringan agar arahan visual deskriptif (mis. tanpa kata kerja aksi eksplisit) tetap muncul di Petunjuk Visual
  if (cues.length === 0) {
    const sourceClauses = clauses.length > 0 ? clauses : [raw.replace(/[.!?]+$/, '')];
    for (const clause of sourceClauses) {
      const words = clause.split(/\s+/).filter(Boolean);
      const concise = words.slice(0, 6).join(' ');
      if (concise.length >= 5) {
        const normalized = concise.charAt(0).toUpperCase() + concise.slice(1) + '.';
        if (!cues.includes(normalized)) {
          cues.push(normalized);
        }
      }
      if (cues.length >= 2) break;
    }
  }

  return cues;
}

/**
 * Fallback deterministik untuk mode "Kata Kunci" ketika hasil AI belum tersedia / offline.
 * Tetap mengikuti urutan skrip, menghindari kalimat penuh, dan memisahkan petunjuk visual.
 */
export function buildFallbackKeywordSections(script: ScriptItem): TeleprompterKeywordSection[] {
  const segments =
    script.segments && script.segments.length > 0
      ? script.segments
      : getScriptDialogueBlocks(script).map((text, idx, arr) => ({
          timeRange: '',
          segmentName: idx === 0 ? 'HOOK' : idx === arr.length - 1 ? 'CTA' : 'POIN',
          visualDirection: '',
          spokenDialogue: text,
          overlayText: '',
          strategyNote: '',
        }));

  const sections: TeleprompterKeywordSection[] = [];

  segments.forEach((seg, idx) => {
    const rawDialogue = cleanNonScriptDirectives(seg.spokenDialogue || '');
    if (!rawDialogue) return;

    // Bersihkan frasa pembuka pengisi di awal tiap kalimat terlebih dahulu sebelum memecah klausa
    const dialogue = rawDialogue
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.replace(FILLER_OPENER_REGEX, '').trim())
      .filter(Boolean)
      .join(' ');

    // Pecah berdasarkan tanda baca kalimat, koma, kata hubung utama, dan klausa relatif ("yang")
    const rawClauses = dialogue
      .split(/(?<=[.!?])\s+|\s*,\s*|\s+(?:dan|tapi|soalnya|karena|jadi|biar|bikin|gara-gara|yang)\s+/i)
      .map((c) => c.trim())
      .filter(Boolean);

    const spokenTriggers: string[] = [];
    for (const c of rawClauses) {
      const trigger = distillToMemoryTriggerPhrase(c);
      if (trigger && !spokenTriggers.some((t) => t.toLowerCase() === trigger.toLowerCase())) {
        spokenTriggers.push(trigger);
      }
      if (spokenTriggers.length >= 3) break;
    }

    if (spokenTriggers.length === 0) {
      const fallbackWords = dialogue.split(/\s+/).filter(Boolean).slice(0, 5).join(' ');
      if (fallbackWords) {
        spokenTriggers.push(
          fallbackWords.charAt(0).toUpperCase() + fallbackWords.slice(1).replace(/[.!?]+$/, '') + '.'
        );
      }
    }

    const visualCues = distillVisualDemoCues(seg.visualDirection);
    const numStr = String(sections.length + 1).padStart(2, '0');

    sections.push({
      sectionNumber: numStr,
      sectionTitle: mapSegmentNameToSectionTitle(seg.segmentName, idx, segments.length),
      spokenTriggers,
      visualCues,
    });
  });

  return sections;
}

/**
 * Mengubah daftar TeleprompterKeywordSection menjadi teks terstruktur (untuk PiP / fallback teks).
 */
export function formatKeywordSectionsPlainText(
  sections: TeleprompterKeywordSection[],
  includeVisualCues = true
): string {
  return sections
    .map((sec) => {
      const lines: string[] = [`${sec.sectionNumber}. ${sec.sectionTitle}`];
      for (const trigger of sec.spokenTriggers || []) {
        lines.push(`- ${trigger}`);
      }
      if (includeVisualCues && sec.visualCues && sec.visualCues.length > 0) {
        lines.push('Petunjuk Visual:');
        for (const cue of sec.visualCues) {
          lines.push(`- ${cue}`);
        }
      }
      return lines.join('\n');
    })
    .join('\n\n');
}

/**
 * Menentukan apakah sebuah section Kata Kunci merupakan bagian Hook/Pembuka.
 */
export function isHookKeywordSection(
  section: Pick<TeleprompterKeywordSection, 'sectionTitle' | 'sectionNumber'>,
  sectionIndex: number
): boolean {
  if (sectionIndex === 0) return true;
  return /\b(hook|pembuka|teaser|masalah\s+audiens|pemicu\s+perhatian)\b/i.test(
    section.sectionTitle || ''
  );
}

/**
 * Memformat daftar petunjuk visual menjadi teks siap tempel (tanpa awalan bullet "-").
 */
export function formatVisualCuesCopyText(visualCues?: string[]): string {
  if (!Array.isArray(visualCues) || visualCues.length === 0) return '';
  return visualCues
    .map((cue) => String(cue || '').replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * Mengambil teks petunjuk visual khusus bagian Hook dari daftar keywordSections.
 */
export function extractHookVisualCueText(sections: TeleprompterKeywordSection[]): string {
  if (!Array.isArray(sections) || sections.length === 0) return '';
  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    if (isHookKeywordSection(sec, i) && sec.visualCues && sec.visualCues.length > 0) {
      const formatted = formatVisualCuesCopyText(sec.visualCues);
      if (formatted) return formatted;
    }
  }
  return '';
}

/**
 * Mengambil seluruh teks petunjuk visual terstruktur dari daftar keywordSections.
 */
export function extractAllVisualCuesText(sections: TeleprompterKeywordSection[]): string {
  if (!Array.isArray(sections) || sections.length === 0) return '';
  return sections
    .map((sec) => {
      const cuesText = formatVisualCuesCopyText(sec.visualCues);
      if (!cuesText) return '';
      return `${sec.sectionNumber}. ${sec.sectionTitle}\n${cuesText}`;
    })
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Mengambil teks petunjuk visual bagian Hook pertama yang tersedia dari daftar konsep prompter.
 */
export function extractConceptsHookVisualCueText(
  concepts: Array<Pick<PrompterConcept, 'keywordSections'>>
): string {
  if (!Array.isArray(concepts) || concepts.length === 0) return '';
  for (const concept of concepts) {
    const hookText = extractHookVisualCueText(concept.keywordSections || []);
    if (hookText) return hookText;
  }
  return '';
}

/**
 * Mengambil seluruh teks petunjuk visual dari daftar konsep prompter (dengan label konsep bila > 1).
 */
export function extractConceptsAllVisualCuesText(
  concepts: Array<Pick<PrompterConcept, 'conceptNumber' | 'title' | 'angle' | 'keywordSections'>>
): string {
  if (!Array.isArray(concepts) || concepts.length === 0) return '';
  return concepts
    .map((concept) => {
      const block = extractAllVisualCuesText(concept.keywordSections || []);
      if (!block) return '';
      return concepts.length > 1
        ? `${formatConceptDisplayParts(concept.conceptNumber, concept.title, concept.angle).line1}\n${block}`
        : block;
    })
    .filter(Boolean)
    .join('\n\n---\n\n');
}

/**
 * Menyalin teks ke clipboard dengan dukungan modern Clipboard API, Android native bridge,
 * dan fallback textarea execCommand untuk browser/WebView terbatas.
 */
export async function copyTextSafely(text: string, toastMessage?: string): Promise<boolean> {
  const clean = String(text || '').trim();
  if (!clean) return false;

  const tryNativeBridge = (bridge: any): boolean => {
    if (!bridge || typeof bridge.copyToClipboard !== 'function') return false;
    try {
      const res = bridge.copyToClipboard(
        clean,
        toastMessage === undefined ? 'Tersalin!' : toastMessage
      );
      if (res === true) return true;
    } catch {
      // Coba signature 1 argumen bila bridge lama hanya menerima 1 parameter
    }
    try {
      const res1 = bridge.copyToClipboard(clean);
      if (res1 === true || bridge.copyToClipboard.length === 1) return true;
    } catch {
      // Lanjut ke fallback berikutnya
    }
    return false;
  };

  try {
    const win = typeof window !== 'undefined' ? (window as any) : null;
    if (tryNativeBridge(win?.AndroidFloatingBridge) || tryNativeBridge(win?.AndroidPrompterBridge)) {
      return true;
    }
  } catch {
    // Lanjut ke Web Clipboard API
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(clean);
      return true;
    } catch {
      // Lanjut ke fallback execCommand
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = clean;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.top = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return Boolean(copied);
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Membangun prompt AI untuk menghasilkan kedua format teleprompter sekaligus:
 * 1) Kode Intonasi (preservasi 100% naskah asli + frasa kunci semantik [[...]] + jeda / & //)
 * 2) Versi Kata Kunci (Memory Triggers terstruktur bernomor + petunjuk tindakan visual terpisah)
 */
export function buildTeleprompterFormatPrompt(params: {
  script: ScriptItem;
  productBrief?: ProductBrief;
}): string {
  const { script, productBrief } = params;
  const dialogueBlocks = getScriptDialogueBlocks(script);
  const fullOriginalScript = dialogueBlocks.join('\n\n');

  const segmentGuide = (script.segments || [])
    .map((seg, idx) => {
      const visual = seg.visualDirection?.trim() ? ` | Visual: ${seg.visualDirection.trim()}` : '';
      return `${idx + 1}. [${seg.segmentName || 'BAGIAN'}]: "${cleanNonScriptDirectives(seg.spokenDialogue || '')}"${visual}`;
    })
    .join('\n');

  const productContext = productBrief?.name
    ? `Produk: ${productBrief.name} (${productBrief.category || 'Umum'})`
    : '';

  return `Kamu adalah pelatih vokal, sutradara teleprompter, dan editor naskah video pendek di Indonesia.
Tugasmu menghasilkan 2 format pembacaan teleprompter dari NASKAH ASLI di bawah ini dalam format JSON valid.

${productContext}
Judul Konsep: ${script.title}
NASKAH ASLI (TIDAK BOLEH DIUBAH KATA/URUTANNYA):
"""
${fullOriginalScript}
"""

RINCIAN SEGMEN & VISUAL PRODUK:
${segmentGuide}

========================================
TUGAS 1 — "intonationText" (Kode Intonasi)
========================================
1. WAJIB PERTAHANKAN 100% ISI, URUTAN KATA, EJAAN, DAN GAYA BAHASA NASKAH ASLI. DILARANG mengubah, menambah, mengurangi, atau meringkas satu kata pun!
2. Sisipkan tanda jeda bicara:
   - \`/\` untuk jeda pendek / ambil napas ringan antar-klausa.
   - \`//\` untuk jeda panjang di akhir kalimat atau perpindahan ide.
3. Pilih frasa kunci untuk ditebalkan dengan pembungkus \`[[frasa penting]]\` berdasarkan MAKNA DAN PESAN PENTING dalam kalimat, BUKAN kata tunggal yang terpisah konteks:
   - Prioritaskan frasa yang memuat inti pesan, masalah audiens, manfaat produk, informasi/angka spesifik, atau penekanan emosional.
   - CONTOH BENAR: jangan hanya \`[[bahan]]\`, tetapi pilih \`[[bahan gampang kusut]]\` atau \`[[ukuran khusus jumbo]]\`.
   - Hindari terlalu banyak penebalan! Cukup 1–3 frasa paling penting per kalimat (sekitar 20%–35% total kata).

========================================
TUGAS 2 — "keywordSections" (Versi Kata Kunci / Memory Trigger)
========================================
Ubah skrip lengkap menjadi catatan singkat terstruktur agar kreator bisa berbicara spontan memakai bahasanya sendiri tanpa menghafal teks:
1. Pahami keseluruhan skrip terlebih dahulu, lalu pecah menjadi bagian bernomor berurutan (\`01\`, \`02\`, \`03\`, ...) mengikuti urutan ide/pembahasan asli (misal: \`MASALAH AUDIENS\`, \`SOLUSI\`, \`KEUNGGULAN\`, \`DEMONSTRASI\`, \`MANFAAT\`, \`AJAKAN / CTA\`).
2. Untuk setiap bagian, isi \`spokenTriggers\` dengan **1–3 frasa pendek** (idealnya **2–6 kata** per butir) sebagai pemicu ingatan spesifik.
   CONTOH:
   - Masalah Audiens: ["Celana jumbo.", "Bahan gampang kusut.", "Penampilan terlihat kucel."]
   - Solusi: ["Nemu produk.", "Riliza Fashion."]
   - Keunggulan: ["Potongan slimfit.", "Khusus ukuran besar."]
3. Jika bagian tersebut membutuhkan demonstrasi produk di kamera (lihat bagian Visual), isi \`visualCues\` secara TERPISAH dengan petunjuk tindakan singkat (contoh: "Tunjukkan keseluruhan produk.", "Perlihatkan tekstur bahan.", "Tunjukkan detail jahitan."). Jika tidak ada demonstrasi fisik di bagian itu, isi \`visualCues: []\`.
4. ATURAN KETAT KATA KUNCI:
   - DILARANG membuat kalimat lengkap di \`spokenTriggers\`.
   - DILARANG menyalin ulang kalimat utuh dari skrip asli.
   - DILARANG menghilangkan informasi penting, angka, atau detail produk yang ada di skrip.
   - DILARANG mengubah urutan pembahasan.
   - DILARANG menambahkan klaim/fakta baru yang tidak ada dalam skrip.
   - Gunakan frasa yang spesifik, jelas, dan langsung memancing ingatan saat dilihat sekilas.

KEMBALIKAN HANYA JSON VALID DENGAN STRUKTUR:
{
  "intonationText": "Naskah utuh dengan tanda / , // , dan [[frasa kunci]]",
  "keywordSections": [
    {
      "sectionNumber": "01",
      "sectionTitle": "NAMA BAGIAN KAPITAL",
      "spokenTriggers": ["Frasa pemicu 1.", "Frasa pemicu 2."],
      "visualCues": ["Petunjuk tindakan visual jika perlu."]
    }
  ]
}`;
}

function parseJsonObjectLenient(rawText: string): any {
  const cleaned = String(rawText || '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {
        return {};
      }
    }
    return {};
  }
}

/**
 * Memvalidasi dan menormalkan respon JSON AI untuk format teleprompter.
 */
export function parseTeleprompterFormatResponse(
  rawResponseText: string,
  script: ScriptItem
): {
  intonationText: string;
  keywordSections: TeleprompterKeywordSection[];
  sourceHash: string;
} {
  const parsed = parseJsonObjectLenient(rawResponseText);
  const originalText = getScriptDialogueBlocks(script).join('\n\n');
  const sourceHash = computeScriptDialogueHash(script);

  let safeIntonationText = '';
  if (typeof parsed?.intonationText === 'string' && parsed.intonationText.trim()) {
    const candidate = parsed.intonationText.trim();
    if (verifyIntonationWordingPreserved(candidate, originalText)) {
      safeIntonationText = candidate;
    }
  }

  let keywordSections: TeleprompterKeywordSection[] = [];
  if (Array.isArray(parsed?.keywordSections)) {
    keywordSections = parsed.keywordSections
      .map((sec: any, idx: number): TeleprompterKeywordSection | null => {
        const rawTriggers = Array.isArray(sec?.spokenTriggers)
          ? sec.spokenTriggers
              .map((t: any) => String(t || '').trim().replace(/^[-•*]\s*/, ''))
              .filter(Boolean)
              .slice(0, 4)
          : [];
        const rawCues = Array.isArray(sec?.visualCues)
          ? sec.visualCues
              .map((c: any) => String(c || '').trim().replace(/^[-•*]\s*/, ''))
              .filter(Boolean)
              .slice(0, 3)
          : [];
        if (rawTriggers.length === 0 && rawCues.length === 0) return null;

        const sectionNum = String(idx + 1).padStart(2, '0');
        const sectionTitle =
          String(sec?.sectionTitle || '')
            .replace(/^\d+\.\s*/, '')
            .trim()
            .toUpperCase() || `POIN ${sectionNum}`;

        return {
          sectionNumber: sectionNum,
          sectionTitle,
          spokenTriggers: rawTriggers,
          visualCues: rawCues,
        };
      })
      .filter((s: TeleprompterKeywordSection | null): s is TeleprompterKeywordSection => s !== null);
  }

  if (keywordSections.length === 0) {
    keywordSections = buildFallbackKeywordSections(script);
  }

  return {
    intonationText: safeIntonationText,
    keywordSections,
    sourceHash,
  };
}

/**
 * Membersihkan dan memformat judul konsep agar jelas dan tidak terulang dua kali.
 */
export function formatScriptCodeLabel(conceptNumber: number): string {
  const safeNum = Math.max(1, Math.floor(Number.isFinite(conceptNumber) ? conceptNumber : 1));
  return `Skrip_${String(safeNum).padStart(2, '0')}`;
}

export function formatConceptDisplayTitle(
  conceptNumber: number,
  title?: string,
  angle?: string
): string {
  let cleanTitle = (title || '').trim();
  const cleanAngle = (angle || '').trim();

  cleanTitle = cleanTitle
    .replace(new RegExp(`^(?:konsep|skrip)[_\\s#]*(?:${conceptNumber}|0*${conceptNumber})?\\s*[:\\-–—]?\\s*`, 'i'), '')
    .trim();
  cleanTitle = cleanTitle.replace(/^(?:konsep|skrip)[_\s#]*\d+\s*[:\-–—]?\s*/i, '').trim();

  if (!cleanTitle && cleanAngle) {
    cleanTitle = cleanAngle;
  }
  if (!cleanTitle) {
    cleanTitle = `Skrip Affiliate`;
  }

  const label = formatScriptCodeLabel(conceptNumber);

  if (
    cleanAngle &&
    cleanAngle.toLowerCase() !== cleanTitle.toLowerCase() &&
    !cleanTitle.toLowerCase().includes(cleanAngle.toLowerCase())
  ) {
    return `${label}: ${cleanTitle} (${cleanAngle})`;
  }

  return `${label}: ${cleanTitle}`;
}

export function formatConceptDisplayParts(
  conceptNumber: number,
  title?: string,
  angle?: string
): { line1: string; line2: string } {
  let cleanTitle = (title || '').trim();
  const cleanAngle = (angle || '').trim();

  cleanTitle = cleanTitle
    .replace(new RegExp(`^(?:konsep|skrip)[_\\s#]*(?:${conceptNumber}|0*${conceptNumber})?\\s*[:\\-–—]?\\s*`, 'i'), '')
    .trim();
  cleanTitle = cleanTitle.replace(/^(?:konsep|skrip)[_\s#]*\d+\s*[:\-–—]?\s*/i, '').trim();

  if (!cleanTitle && cleanAngle) {
    cleanTitle = cleanAngle;
  }
  if (!cleanTitle) {
    cleanTitle = 'Skrip Affiliate';
  }

  let line2 = cleanTitle;
  if (
    cleanAngle &&
    cleanAngle.toLowerCase() !== cleanTitle.toLowerCase() &&
    !cleanTitle.toLowerCase().includes(cleanAngle.toLowerCase())
  ) {
    line2 = `${cleanTitle} (${cleanAngle})`;
  }

  return {
    line1: formatScriptCodeLabel(conceptNumber),
    line2,
  };
}

/**
 * Mengubah ScriptItem menjadi struktur PrompterConcept siap tayang di teleprompter
 * untuk ketiga format: Teks Asli, Kode Intonasi (berbasis frasa semantik), dan Kata Kunci.
 */
export function buildPrompterConcept(
  script: ScriptItem,
  conceptNumber: number,
  productKeywords: string[] = []
): PrompterConcept {
  const dialogueBlocks = getScriptDialogueBlocks(script);
  const rawFullText = dialogueBlocks.join(' ');
  const currentHash = computeScriptDialogueHash(script);
  const hasFreshCache =
    !script.teleprompterSourceHash || script.teleprompterSourceHash === currentHash;

  let lines: PrompterLine[] | null = null;
  if (hasFreshCache && script.teleprompterIntonation && script.teleprompterIntonation.trim()) {
    lines = parseIntonationAnnotatedText(
      script.teleprompterIntonation,
      rawFullText,
      String(script.id || conceptNumber)
    );
  }

  if (!lines) {
    const rawSentences = splitIntoSentences(rawFullText);
    lines = rawSentences.map((sentence, sIdx) => ({
      id: `${script.id || conceptNumber}-line-${sIdx}`,
      rawText: sentence,
      tokens: formatSentenceTokens(sentence, productKeywords),
    }));
  }

  const keywordSections =
    hasFreshCache && Array.isArray(script.teleprompterKeywords) && script.teleprompterKeywords.length > 0
      ? script.teleprompterKeywords
      : buildFallbackKeywordSections(script);

  return {
    id: script.id || `concept-${conceptNumber}`,
    conceptNumber,
    title: script.title || formatScriptCodeLabel(conceptNumber),
    angle: script.angle || 'Affiliate Script',
    estimatedDuration: script.estimatedDurationSeconds || 30,
    wordCount: script.spokenWordCount || 0,
    lines,
    keywordSections,
  };
}
