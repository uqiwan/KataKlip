/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CreatorBrief, CreatorInputSource } from '../types/creator.ts';
import {
  createDefaultCreatorBrief,
  normalizeCreatorContentKind,
} from './creatorHelpers.ts';
import { cleanJsonString, parseJsonObjectSafe } from './scriptHelpers.ts';

/**
 * Strips internal technical IDs (e.g. [ID:src-123], src-173...-abc, cr-173...-xyz)
 * so users never see system identifiers in summaries, references, or warnings.
 */
export function stripTechnicalSourceIds(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/\[(?:ID|id)\s*:\s*[^\]]+\]/g, '')
    .replace(/\((?:ID|id)\s*:\s*[^)]+\)/g, '')
    .replace(/\b(?:src|cr|proj|ver|cscript)-\d{6,}-[a-z0-9]{3,}\b/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

function cleanTextArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => stripTechnicalSourceIds(String(item ?? '')))
    .filter(Boolean);
}

export const CREATOR_BRIEF_SYSTEM_PROMPT = `Kamu adalah Arsitek Strategi Konten & Riset Editorial untuk Konten Kreator (YouTube, TikTok, Instagram Reels, Podcast, Facebook, dll).
Tugasmu menyusun BRIEF KONTEN terstruktur di halaman "Racik Brief" dari bahan yang dikumpulkan kreator (teks ide, artikel, dokumen, transkrip audio/video, atau gambar).

ATURAN KETAT ANALISIS & ANTI-DUPLIKASI:
1. Brief BUKAN skrip final. Setiap menu (A sampai E) harus memiliki fungsi dan informasi berbeda — hindari pengulangan kalimat antar-menu dan antar-kolom.
2. JANGAN pernah mengarang fakta, angka, tanggal, kutipan, atau referensi sumber. Fakta & angka ("factsAndNumbers") dan kutipan ("relevantQuotes") HANYA boleh diisi jika benar-benar tertulis/didukung sumber; jika tidak ada, kembalikan array kosong [].
3. Bedakan dengan tegas:
   - Fakta yang didukung sumber -> masuk ke "factsAndNumbers" / "relevantQuotes" / "perSource".
   - Ilustrasi atau analogi pendukung yang membantu pemahaman -> masuk ke "supportingExamples" (beri penanda singkat jika bersifat contoh ilustratif, jangan diklaim sebagai fakta sumber).
   - Klaim yang belum terverifikasi -> masuk ke "unverifiedMarkers".
   - Informasi bertentangan antar/dalam sumber -> catat jujur pada "conflictWarnings".
   - Sumber yang kurang relevan atau melenceng dari topik utama -> catat jujur pada "lowRelevanceWarnings".
4. RAHASIAKAN ID TEKNIS: Jangan pernah menuliskan ID teknis sistem (seperti "src-...", "cr-...", "[ID:...]") di ringkasan, peringatan, maupun referensi sumber. Selalu sebut nama sumber yang terbaca oleh pengguna.
5. TARGET AUDIENS TANPA ASUMSI TANPA DASAR:
   - Jangan menebak usia, gender, atau lokasi jika tidak ada petunjuk di bahan. Kolom yang tidak relevan atau tidak diketahui boleh dikosongkan ("").
   - Bedakan dengan jelas pada "audienceOrigin":
     * "Berdasarkan informasi input" / "Berdasarkan referensi sumber" / "Berdasarkan kombinasi beberapa sumber" jika memang tertulis/tercermin di sumber.
     * "Berdasarkan asumsi AI" jika sebagian karakter audiens diperkirakan secara wajar (jelaskan secara transparan pada "assumptionNotes" mana fakta sumber dan mana perkiraan AI).
     * "Belum diketahui" jika bahan sama sekali tidak memberi petunjuk target audiens.
6. KATEGORI & JENIS KONTEN: Pilih "category", "subNiche", dan "contentType" (Edukasi, Inspirasi, Hiburan, Tutorial, Storytelling, Review, Promosi, Opini) yang paling tepat mencerminkan isi bahan serta tujuan konten — bukan memilih secara acak.
7. Seluruh output harus berbahasa Indonesia yang jelas, rapi, dan berbentuk JSON valid.`;

export function buildCreatorBriefUserPrompt(params: {
  sources: CreatorInputSource[];
  combinedContext: string;
}): string {
  const sourceManifest = params.sources
    .map(
      (s, i) =>
        `Sumber ${i + 1}: Jenis=${s.type} | Nama="${stripTechnicalSourceIds(s.sourceName)}" | Status=${s.status}${
          s.metadata?.limitations ? ` | Keterbatasan="${s.metadata.limitations}"` : ''
        }${s.errorMessage ? ` | Error="${s.errorMessage}"` : ''}`
    )
    .join('\n');

  return `Susunlah BRIEF KONTEN terstruktur dari bahan-bahan di bawah ini.

DAFTAR SUMBER (JANGAN tampilkan ID teknis apa pun ke output):
${sourceManifest}

ISI BAHAN VALID YANG BERHASIL DIEKSTRAK:
${params.combinedContext}

PANDUAN PEMBEDAAN KOLOM BAGIAN B (JANGAN MENGULANG KALIMAT YANG SAMA):
- "mainTopic": Nama objek/tema pokok yang dibahas (singkat, 3–8 kata).
- "workingTitle": Ide judul konten yang kuat dan menarik.
- "appUnderstandingSummary": Konteks faktual bagaimana sistem memahami latar belakang bahan (2–3 kalimat).
- "coreMessage": Satu gagasan inti/kesimpulan utama yang ingin ditanamkan ke penonton.
- "angle": Sudut pandang penyajian atau pendekatan unik agar konten menarik.
- "valueProposition": Manfaat atau janji nilai yang langsung diperoleh penonton dari konten ini.
- "contentGoal": Hasil atau tindakan konkret yang diharapkan dilakukan audiens setelah menonton konten.

Kembalikan JSON VALID dengan struktur EXACT berikut:
{
  "inputSummary": {
    "combinedSummary": "ringkasan gabungan inti dari seluruh sumber valid",
    "importantExtractedInfo": ["info penting yang berhasil diekstrak"],
    "conflictWarnings": ["peringatan jika ada informasi yang saling bertentangan atau tidak konsisten, atau [] jika tidak ada"],
    "lowRelevanceWarnings": ["peringatan jika ada sumber yang kurang relevan dengan topik utama, atau [] jika semua relevan"],
    "limitationNotes": ["catatan keterbatasan analisis secara jujur bila ada, atau []"],
    "perSource": [
      {
        "sourceName": "Nama sumber sesuai daftar di atas",
        "sourceType": "text|url|file|audio|video|image",
        "status": "success|attention|error",
        "summary": "ringkasan 1-2 kalimat isi sumber ini",
        "keyFacts": ["poin/fakta kunci dari sumber ini"],
        "limitations": "opsional jika ada keterbatasan"
      }
    ]
  },
  "topicAndCore": {
    "mainTopic": "Topik utama singkat",
    "subTopics": ["subtopik pendukung 1", "subtopik pendukung 2"],
    "workingTitle": "Judul kerja konten",
    "appUnderstandingSummary": "Konteks pemahaman bahan (2-3 kalimat, tidak mengulang coreMessage/angle)",
    "coreMessage": "Pesan utama yang ingin ditanamkan",
    "angle": "Sudut pandang (angle) penyajian",
    "valueProposition": "Janji manfaat nyata bagi penonton",
    "contentGoal": "Hasil atau tindakan yang diharapkan dari audiens setelah melihat konten"
  },
  "keyPoints": {
    "points": ["daftar poin kunci pembahasan"],
    "discussionOrder": ["urutan alur pembahasan langkah 1", "langkah 2"],
    "factsAndNumbers": ["HANYA fakta atau angka yang benar-benar didukung sumber; [] jika tidak ada"],
    "supportingExamples": ["contoh kasus, analogi, pengalaman, atau situasi nyata pendukung; tandai bila berupa ilustrasi AI; [] jika tidak relevan"],
    "relevantQuotes": ["HANYA kutipan langsung asli dari sumber; [] jika tidak ada"],
    "sourceReferences": ["nama/judul/tautan sumber terbaca tanpa ID teknis; [] jika tidak ada"],
    "depthLevel": "Ringkas|Menengah|Mendalam",
    "pointsToExpand": ["poin yang layak diperdalam saat membuat skrip"],
    "pointsToOmit": ["poin kurang relevan yang sebaiknya dilewati"],
    "unverifiedMarkers": ["informasi/klaim yang belum terverifikasi dan perlu dicek kreator; [] jika tidak ada"]
  },
  "targetAudience": {
    "audienceOrigin": "Berdasarkan informasi input|Berdasarkan referensi sumber|Berdasarkan asumsi AI|Berdasarkan kombinasi beberapa sumber|Belum diketahui",
    "ageRange": "isi jika didukung sumber/relevan, atau '' jika tidak diketahui",
    "gender": "isi jika relevan/didukung sumber, atau '' jika tidak diketahui",
    "location": "isi jika relevan/didukung sumber, atau '' jika tidak diketahui",
    "knowledgeLevel": "Pemula|Menengah|Lanjutan atau '' jika belum diketahui",
    "audienceSituation": "kondisi atau situasi nyata yang sedang dialami audiens",
    "expectedOutcome": "hasil atau perubahan yang diharapkan audiens untuk dirinya sendiri",
    "interests": ["minat audiens jika relevan"],
    "mainProblems": ["masalah utama audiens"],
    "needs": ["kebutuhan audiens"],
    "motivations": ["motivasi audiens menonton"],
    "consumptionHabits": "kebiasaan konsumsi konten audiens jika diketahui/relevan, atau ''",
    "assumptionNotes": "jelaskan secara jujur mana informasi dari sumber, mana asumsi AI, dan mana yang belum diketahui"
  },
  "categoryAndNiche": {
    "category": "kategori besar konten yang paling akurat",
    "subNiche": "sub-niche spesifik",
    "contentType": "Edukasi|Inspirasi|Hiburan|Tutorial|Storytelling|Review|Promosi|Opini"
  }
}`;
}

export function parseCreatorBriefFromRaw(
  rawText: string,
  sources: CreatorInputSource[]
): CreatorBrief {
  const parsed = parseJsonObjectSafe(cleanJsonString(rawText || ''));
  const base = createDefaultCreatorBrief();

  if (!parsed || Object.keys(parsed).length === 0) {
    throw new Error('AI gagal menyusun format brief terstruktur. Silakan klik Analisis Input sekali lagi.');
  }

  const validSources = sources.filter(
    (s) => (s.status === 'success' || s.status === 'attention') && s.extractedContent.trim().length > 0
  );
  const failedSources = sources.filter((s) => s.status === 'error');

  const validOrigins = new Set([
    'Berdasarkan informasi input',
    'Berdasarkan referensi sumber',
    'Berdasarkan asumsi AI',
    'Berdasarkan kombinasi beberapa sumber',
    'Belum diketahui',
  ]);

  const rawAudienceOrigin = String(parsed?.targetAudience?.audienceOrigin || '').trim();
  const rawDepth = String(parsed?.keyPoints?.depthLevel || '').trim();

  const limitationSet = new Set<string>(
    cleanTextArray(parsed?.inputSummary?.limitationNotes)
  );
  for (const s of sources) {
    const cleanName = stripTechnicalSourceIds(s.sourceName);
    if (s.metadata?.limitations) {
      limitationSet.add(`${cleanName}: ${stripTechnicalSourceIds(s.metadata.limitations)}`);
    }
    if (s.status === 'error' && s.errorMessage) {
      limitationSet.add(`${cleanName} gagal dibaca: ${stripTechnicalSourceIds(s.errorMessage)}`);
    }
  }

  const perSource = Array.isArray(parsed?.inputSummary?.perSource)
    ? parsed.inputSummary.perSource.map((p: any, idx: number) => {
        const cleanName = stripTechnicalSourceIds(
          String(p?.sourceName || sources[idx]?.sourceName || `Sumber ${idx + 1}`)
        );
        const matchedSource =
          sources.find((s) => stripTechnicalSourceIds(s.sourceName) === cleanName) ||
          sources[idx];
        return {
          sourceId: matchedSource?.id || `src-${idx}`,
          sourceName: cleanName,
          sourceType: p?.sourceType || matchedSource?.type || 'text',
          status: p?.status || matchedSource?.status || 'success',
          summary: stripTechnicalSourceIds(String(p?.summary || '')),
          keyFacts: cleanTextArray(p?.keyFacts),
          limitations: p?.limitations
            ? stripTechnicalSourceIds(String(p.limitations))
            : undefined,
        };
      })
    : validSources.map((s) => ({
        sourceId: s.id,
        sourceName: stripTechnicalSourceIds(s.sourceName),
        sourceType: s.type,
        status: s.status,
        summary: stripTechnicalSourceIds(s.extractedContent.slice(0, 180)),
        keyFacts: [],
        limitations: s.metadata?.limitations
          ? stripTechnicalSourceIds(s.metadata.limitations)
          : undefined,
      }));

  const parseOptionalText = (val: unknown): string => {
    if (val === undefined || val === null) return '';
    return stripTechnicalSourceIds(String(val));
  };

  return {
    inputSummary: {
      totalSources: sources.length,
      analyzedCount: validSources.length,
      failedCount: failedSources.length,
      combinedSummary:
        stripTechnicalSourceIds(String(parsed?.inputSummary?.combinedSummary || '')) ||
        base.inputSummary.combinedSummary,
      importantExtractedInfo: cleanTextArray(parsed?.inputSummary?.importantExtractedInfo),
      failedSources: failedSources.map(
        (s) =>
          `${stripTechnicalSourceIds(s.sourceName)}${
            s.errorMessage ? ` (${stripTechnicalSourceIds(s.errorMessage)})` : ''
          }`
      ),
      conflictWarnings: cleanTextArray(parsed?.inputSummary?.conflictWarnings),
      lowRelevanceWarnings: cleanTextArray(parsed?.inputSummary?.lowRelevanceWarnings),
      limitationNotes: Array.from(limitationSet),
      perSource,
    },
    topicAndCore: {
      mainTopic:
        stripTechnicalSourceIds(String(parsed?.topicAndCore?.mainTopic || '')) ||
        'Topik Konten',
      subTopics: cleanTextArray(parsed?.topicAndCore?.subTopics),
      workingTitle:
        stripTechnicalSourceIds(String(parsed?.topicAndCore?.workingTitle || '')) ||
        stripTechnicalSourceIds(String(parsed?.topicAndCore?.mainTopic || 'Judul Konten')),
      appUnderstandingSummary: parseOptionalText(parsed?.topicAndCore?.appUnderstandingSummary),
      coreMessage: parseOptionalText(parsed?.topicAndCore?.coreMessage),
      angle: parseOptionalText(parsed?.topicAndCore?.angle),
      valueProposition: parseOptionalText(parsed?.topicAndCore?.valueProposition),
      contentGoal: parseOptionalText(parsed?.topicAndCore?.contentGoal),
    },
    keyPoints: {
      points: cleanTextArray(parsed?.keyPoints?.points),
      discussionOrder: cleanTextArray(parsed?.keyPoints?.discussionOrder),
      factsAndNumbers: cleanTextArray(parsed?.keyPoints?.factsAndNumbers),
      supportingExamples: cleanTextArray(parsed?.keyPoints?.supportingExamples),
      relevantQuotes: cleanTextArray(parsed?.keyPoints?.relevantQuotes),
      sourceReferences: cleanTextArray(parsed?.keyPoints?.sourceReferences),
      depthLevel:
        rawDepth === 'Ringkas' || rawDepth === 'Mendalam' ? rawDepth : 'Menengah',
      pointsToExpand: cleanTextArray(parsed?.keyPoints?.pointsToExpand),
      pointsToOmit: cleanTextArray(parsed?.keyPoints?.pointsToOmit),
      unverifiedMarkers: cleanTextArray(parsed?.keyPoints?.unverifiedMarkers),
    },
    targetAudience: {
      ageRange: parseOptionalText(parsed?.targetAudience?.ageRange),
      gender: parseOptionalText(parsed?.targetAudience?.gender),
      location: parseOptionalText(parsed?.targetAudience?.location),
      knowledgeLevel: parseOptionalText(parsed?.targetAudience?.knowledgeLevel),
      interests: cleanTextArray(parsed?.targetAudience?.interests),
      audienceSituation: parseOptionalText(parsed?.targetAudience?.audienceSituation),
      expectedOutcome: parseOptionalText(parsed?.targetAudience?.expectedOutcome),
      mainProblems: cleanTextArray(parsed?.targetAudience?.mainProblems),
      needs: cleanTextArray(parsed?.targetAudience?.needs),
      motivations: cleanTextArray(parsed?.targetAudience?.motivations),
      consumptionHabits: parseOptionalText(parsed?.targetAudience?.consumptionHabits),
      audienceOrigin: validOrigins.has(rawAudienceOrigin)
        ? (rawAudienceOrigin as CreatorBrief['targetAudience']['audienceOrigin'])
        : 'Belum diketahui',
      assumptionNotes: parsed?.targetAudience?.assumptionNotes
        ? stripTechnicalSourceIds(String(parsed.targetAudience.assumptionNotes))
        : '',
    },
    categoryAndNiche: {
      category: parseOptionalText(parsed?.categoryAndNiche?.category) || 'Umum',
      subNiche: parseOptionalText(parsed?.categoryAndNiche?.subNiche),
      contentType: normalizeCreatorContentKind(parsed?.categoryAndNiche?.contentType),
    },
  };
}
