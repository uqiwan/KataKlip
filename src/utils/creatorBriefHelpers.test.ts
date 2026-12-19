import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCreatorBriefUserPrompt,
  parseCreatorBriefFromRaw,
  stripTechnicalSourceIds,
} from './creatorBriefHelpers.ts';
import {
  CREATOR_CONTENT_KINDS,
  createDefaultCreatorBrief,
  createEmptyCreatorProject,
  normalizeCreatorContentKind,
  normalizeCreatorProject,
} from './creatorHelpers.ts';
import { formatCreatorBriefForScriptPrompt } from './creatorScriptEngine.ts';
import type { CreatorInputSource } from '../types/creator.ts';

test('stripTechnicalSourceIds hides internal technical IDs while preserving readable source names', () => {
  const input =
    'Berdasarkan [ID:src-1733000000-abcde] Artikel Riset Produktivitas (ID: cr-98765432-xyz12) dan file src-1733001122-k9m2p, hasil utama valid.';
  const cleaned = stripTechnicalSourceIds(input);
  assert.equal(cleaned.includes('src-1733000000'), false);
  assert.equal(cleaned.includes('cr-98765432'), false);
  assert.equal(cleaned.includes('src-1733001122'), false);
  assert.match(cleaned, /Artikel Riset Produktivitas/);
  assert.match(cleaned, /hasil utama valid\./);
});

test('buildCreatorBriefUserPrompt omits technical IDs and specifies all Racik Brief A-E fields', () => {
  const sources: CreatorInputSource[] = [
    {
      id: 'src-1733000000-secret1',
      type: 'text',
      sourceName: 'Catatan Ide Utama',
      extractedContent: 'Ide membahas manajemen waktu kerja kreator.',
      status: 'success',
      createdAt: 1733000000,
    },
  ];
  const prompt = buildCreatorBriefUserPrompt({
    sources,
    combinedContext: 'Ide membahas manajemen waktu kerja kreator.',
  });

  assert.equal(prompt.includes('src-1733000000-secret1'), false);
  assert.match(prompt, /Sumber 1: Jenis=text \| Nama="Catatan Ide Utama"/);
  assert.match(prompt, /"conflictWarnings"/);
  assert.match(prompt, /"lowRelevanceWarnings"/);
  assert.match(prompt, /"contentGoal"/);
  assert.match(prompt, /"supportingExamples"/);
  assert.match(prompt, /"audienceSituation"/);
  assert.match(prompt, /"expectedOutcome"/);
  assert.match(
    prompt,
    /Edukasi\|Inspirasi\|Hiburan\|Tutorial\|Storytelling\|Review\|Promosi\|Opini/
  );
  assert.equal(prompt.includes('creatorCloseness'), false);
});

test('parseCreatorBriefFromRaw parses new A-E fields, strips technical IDs, and keeps unknown demographics empty', () => {
  const sources: CreatorInputSource[] = [
    {
      id: 'src-1733000001-ab12c',
      type: 'url',
      sourceName: 'Laporan Riset Kerja 2026',
      extractedContent: 'Isi laporan produktivitas.',
      status: 'success',
      createdAt: 1733000001,
    },
  ];

  const rawJson = JSON.stringify({
    inputSummary: {
      combinedSummary: 'Ringkasan gabungan dari [ID:src-1733000001-ab12c] Laporan Riset Kerja 2026.',
      importantExtractedInfo: ['Fokus kerja 90 menit'],
      conflictWarnings: ['Sumber A menyebut 2 jam sementara Sumber B (ID: cr-1234567-abc) menyebut 90 menit.'],
      lowRelevanceWarnings: ['Catatan tambahan tentang resep kopi kurang relevan dengan topik utama.'],
      limitationNotes: ['Sebagian data src-1733000001-ab12c hanya berupa ringkasan awal.'],
      perSource: [
        {
          sourceName: 'Laporan Riset Kerja 2026',
          sourceType: 'url',
          status: 'success',
          summary: 'Membahas teknik blok waktu untuk [ID:src-1733000001-ab12c] pekerja kreatif.',
          keyFacts: ['Blok waktu 90 menit'],
        },
      ],
    },
    topicAndCore: {
      mainTopic: 'Teknik Blok Waktu Kreator',
      subTopics: ['Deep work', 'Batching produksi'],
      workingTitle: 'Cara Kerja 90 Menit untuk Kreator Sibuk',
      appUnderstandingSummary: 'Bahan membahas pengaturan blok fokus bagi kreator solo.',
      coreMessage: 'Fokus terstruktur mengalahkan durasi kerja panjang tanpa arah.',
      angle: 'Praktik harian tanpa alat mahal',
      valueProposition: 'Penonton mendapat panduan menyusun jadwal 90 menit.',
      contentGoal: 'Penonton langsung menjadwalkan 1 sesi fokus 90 menit besok pagi.',
    },
    keyPoints: {
      points: ['Batasi distraksi notifikasi', 'Gunakan blok 90 menit'],
      discussionOrder: ['Masalah fokus terpecah', 'Langkah blok 90 menit'],
      factsAndNumbers: ['Durasi blok fokus: 90 menit (Sumber: Laporan Riset Kerja 2026)'],
      supportingExamples: ['Analogi: menyusun balok fokus seperti mengisi gelas besar lebih dulu.'],
      relevantQuotes: ['"Fokus bukan soal waktu luang, melainkan prioritas."'],
      sourceReferences: ['Laporan Riset Kerja 2026 [ID:src-1733000001-ab12c]'],
      depthLevel: 'Menengah',
      pointsToExpand: ['Langkah menjaga ritme fokus'],
      pointsToOmit: ['Detail aplikasi kalender berbayar'],
      unverifiedMarkers: [],
    },
    targetAudience: {
      audienceOrigin: 'Belum diketahui',
      ageRange: '',
      gender: '',
      location: '',
      knowledgeLevel: 'Pemula',
      audienceSituation: 'Sering kewalahan membagi waktu antara riset, syuting, dan editing.',
      expectedOutcome: 'Memiliki ritme kerja harian yang lebih tenang dan selesai tepat waktu.',
      interests: ['Produktivitas'],
      mainProblems: ['Mudah terdistraksi saat membuat naskah'],
      needs: ['Jadwal praktis'],
      motivations: ['Ingin konsisten upload'],
      consumptionHabits: '',
      assumptionNotes: 'Sumber tidak mencantumkan usia, gender, atau lokasi spesifik audiens.',
    },
    categoryAndNiche: {
      category: 'Produktivitas',
      subNiche: 'Manajemen Waktu Kreator',
      contentType: 'Tutorial',
    },
  });

  const parsed = parseCreatorBriefFromRaw(rawJson, sources);

  assert.equal(parsed.inputSummary.conflictWarnings.length, 1);
  assert.equal(parsed.inputSummary.conflictWarnings[0].includes('cr-1234567'), false);
  assert.equal(parsed.inputSummary.lowRelevanceWarnings.length, 1);
  assert.equal(parsed.inputSummary.combinedSummary.includes('src-1733000001'), false);
  assert.equal(parsed.inputSummary.perSource[0].summary.includes('src-1733000001'), false);
  assert.equal(parsed.keyPoints.sourceReferences[0], 'Laporan Riset Kerja 2026');
  assert.deepEqual(parsed.keyPoints.relevantQuotes, ['"Fokus bukan soal waktu luang, melainkan prioritas."']);
  assert.deepEqual(parsed.keyPoints.supportingExamples, [
    'Analogi: menyusun balok fokus seperti mengisi gelas besar lebih dulu.',
  ]);
  assert.equal(
    parsed.topicAndCore.contentGoal,
    'Penonton langsung menjadwalkan 1 sesi fokus 90 menit besok pagi.'
  );
  assert.equal(parsed.targetAudience.audienceOrigin, 'Belum diketahui');
  assert.equal(parsed.targetAudience.ageRange, '');
  assert.equal(parsed.targetAudience.gender, '');
  assert.equal(parsed.targetAudience.location, '');
  assert.equal(
    parsed.targetAudience.audienceSituation,
    'Sering kewalahan membagi waktu antara riset, syuting, dan editing.'
  );
  assert.equal(
    parsed.targetAudience.expectedOutcome,
    'Memiliki ritme kerja harian yang lebih tenang dan selesai tepat waktu.'
  );
  assert.equal(parsed.categoryAndNiche.contentType, 'Tutorial');
});

test('CREATOR_CONTENT_KINDS matches exact 8 types and legacy values normalize safely', () => {
  assert.deepEqual(CREATOR_CONTENT_KINDS, [
    'Edukasi',
    'Inspirasi',
    'Hiburan',
    'Tutorial',
    'Storytelling',
    'Review',
    'Promosi',
    'Opini',
  ]);
  assert.equal(normalizeCreatorContentKind('Dokumenter'), 'Storytelling');
  assert.equal(normalizeCreatorContentKind('Podcast'), 'Opini');
  assert.equal(normalizeCreatorContentKind('Berita atau informasi'), 'Edukasi');
  assert.equal(normalizeCreatorContentKind('Review'), 'Review');
});

test('normalizeCreatorProject migrates legacy brief data cleanly and removes creatorCloseness', () => {
  const legacy = {
    ...createEmptyCreatorProject('Proyek Lama'),
    brief: {
      ...createDefaultCreatorBrief(),
      targetAudience: {
        ageRange: '20-30 tahun',
        gender: '',
        location: 'Jakarta',
        knowledgeLevel: 'Menengah',
        interests: [],
        mainProblems: ['Bingung mulai'],
        needs: ['Panduan'],
        motivations: [],
        consumptionHabits: 'Reels',
        creatorCloseness: 'Teman sebaya',
        audienceOrigin: 'Berdasarkan informasi input',
      } as any,
      categoryAndNiche: {
        category: 'Teknologi',
        subNiche: 'AI',
        contentType: 'Dokumenter' as any,
      },
    },
  };

  const normalized = normalizeCreatorProject(legacy);
  assert.ok(normalized);
  assert.equal('creatorCloseness' in normalized.brief.targetAudience, false);
  assert.deepEqual(normalized.brief.inputSummary.conflictWarnings, []);
  assert.deepEqual(normalized.brief.inputSummary.lowRelevanceWarnings, []);
  assert.equal(normalized.brief.topicAndCore.contentGoal, '');
  assert.deepEqual(normalized.brief.keyPoints.supportingExamples, []);
  assert.equal(normalized.brief.targetAudience.audienceSituation, '');
  assert.equal(normalized.brief.targetAudience.expectedOutcome, '');
  assert.equal(normalized.brief.categoryAndNiche.contentType, 'Storytelling');
});

test('formatCreatorBriefForScriptPrompt forwards all new Racik Brief fields to the script engine', () => {
  const brief = createDefaultCreatorBrief();
  brief.inputSummary.conflictWarnings = ['Ada perbedaan angka antara artikel 1 dan 2'];
  brief.topicAndCore.mainTopic = 'Audit Konten Mingguan';
  brief.topicAndCore.contentGoal = 'Penonton mengunduh template evaluasi konten';
  brief.keyPoints.supportingExamples = ['Contoh kreator yang rutin review retensi 15 detik pertama'];
  brief.keyPoints.relevantQuotes = ['"Konsistensi datang dari evaluasi."'];
  brief.keyPoints.sourceReferences = ['Catatan Riset Kreator'];
  brief.targetAudience.audienceSituation = 'Upload rutin tapi views stagnan';
  brief.targetAudience.expectedOutcome = 'Tahu metrik mana yang harus diperbaiki';

  const summary = formatCreatorBriefForScriptPrompt(brief);
  assert.match(summary, /Konflik Data: Ada perbedaan angka antara artikel 1 dan 2/);
  assert.match(summary, /Tujuan Konten \(Aksi\/Hasil dari Audiens\): Penonton mengunduh template evaluasi konten/);
  assert.match(summary, /Contoh \/ Ilustrasi Pendukung: Contoh kreator yang rutin review retensi 15 detik pertama/);
  assert.match(summary, /Kutipan Asli: "Konsistensi datang dari evaluasi."/);
  assert.match(summary, /Referensi Sumber: Catatan Riset Kreator/);
  assert.match(summary, /Kondisi \/ Situasi Audiens: Upload rutin tapi views stagnan/);
  assert.match(summary, /Hasil yang Diharapkan Audiens: Tahu metrik mana yang harus diperbaiki/);
});
