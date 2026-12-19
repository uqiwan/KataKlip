/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  PresetVoiceOption,
  PresetVoiceId,
  VoiceStyleOption,
  VoiceStyleId,
  VoicePaceOption,
  VoicePaceId,
  VoiceAccentOption,
  VoiceAccentId,
  VoiceOverSettings,
} from '../types/voiceOver';

export const VOICE_TEST_SAMPLE_TEXT =
  'Jujur awalnya aku juga ragu pas lihat produk ini lewat di beranda. Tapi begitu dicoba sendiri di rumah, eh ternyata senyaman itu dipakai harian dan hasilnya langsung kelihatan rapi! Buat kamu yang penasaran, langsung cek detail variannya sekarang ya.';

export const VOICE_REFERENCE_SAMPLE_TEXT =
  'Jujur awalnya aku ragu banget pas lihat produk ini lewat di beranda. Tapi setelah aku coba sendiri selama tiga hari, ternyata hasilnya bikin aktivitas harian jauh lebih praktis! Buat kamu yang masih mikir-mikir, langsung cek detail dan pilih variannya di keranjang kiri bawah ya.';

export const PRESET_VOICES: PresetVoiceOption[] = [
  {
    id: 'Puck',
    label: 'Pria Energik & Cerah',
    gender: 'Pria',
    characterTag: 'Energik • Cerah',
    description: 'Vokal pria muda yang bersemangat, ceria, dan cepat menarik perhatian di 3 detik pertama.',
    prosodyInstruction:
      'Lively young Indonesian male creator voice with dynamic melodic pitch lifts, upbeat playful inflection, expressive emphasis on exciting words, and crisp natural breath cadence.',
    previewText: 'Halo semuanya! Ini dia produk praktis yang bikin aktivitas harian kamu jauh lebih gampang dan hemat waktu!',
  },
  {
    id: 'Fenrir',
    label: 'Pria Antusias & Kuat',
    gender: 'Pria',
    characterTag: 'Antusias • Kuat',
    description: 'Vokal pria bertenaga penuh, cocok untuk promo flash sale, hype, dan hook yang menghentak.',
    prosodyInstruction:
      'Bold, passionate Indonesian male voice with sweeping dynamic intonation waves, punchy rhythmic contrast between exciting highs and grounded warm lows, and spontaneous human energy.',
    previewText: 'Jangan sampai kelewatan! Promo spesialnya lagi jalan hari ini dan stoknya cepat banget habis!',
  },
  {
    id: 'Charon',
    label: 'Pria Dewasa & Berwibawa',
    gender: 'Pria',
    characterTag: 'Dewasa • Berwibawa',
    description: 'Vokal pria matang dengan nada rendah mantap yang membangun kepercayaan dan otoritas produk.',
    prosodyInstruction:
      'Rich, mature Indonesian baritone voice with dignified melodic modulation, smooth resonant pitch curves, thoughtful pauses, and persuasive human warmth rather than flat reading.',
    previewText: 'Kualitas materialnya terasa solid sejak pertama kali dipegang. Pilihan tepat untuk pemakaian jangka panjang.',
  },
  {
    id: 'Orus',
    label: 'Pria Persuasif & Meyakinkan',
    gender: 'Pria',
    characterTag: 'Persuasif • Meyakinkan',
    description: 'Vokal pria komunikatif dengan penekanan kata yang kuat untuk mengarahkan penonton ke CTA.',
    prosodyInstruction:
      'Charismatic, persuasive Indonesian male host with dynamic melodic rise-and-fall inflection, expressive tonal contrast to hold listener attention, warm conversational phrasing, and confident closing cadence.',
    previewText: 'Bandingin sendiri kualitas dan harganya. Dengan fitur selengkap ini, langsung amankan variannya sekarang juga.',
  },
  {
    id: 'Kore',
    label: 'Wanita Tegas & Jelas',
    gender: 'Wanita',
    characterTag: 'Tegas • Artikulasi Jelas',
    description: 'Vokal wanita modern yang lugas, terstruktur, dan meyakinkan untuk review & demo produk.',
    prosodyInstruction:
      'Confident modern Indonesian female narrator with graceful melodic pitch contours, warm expressive rise-and-fall phrasing (mendayu lembut namun tegas), natural breath pauses, and persuasive clarity.',
    previewText: 'Kalau kamu cari produk yang awet dan fungsinya benar-benar kepakai tiap hari, ini jawabannya. Yuk lihat detailnya!',
  },
  {
    id: 'Aoede',
    label: 'Wanita Ramah & Hangat',
    gender: 'Wanita',
    characterTag: 'Ramah • Hangat',
    description: 'Vokal wanita lembut, dekat, dan tulus, ideal untuk storytelling akrab serta soft selling empatik.',
    prosodyInstruction:
      'Warm, tender Indonesian female storyteller with soothing melodic cadence (mendayu halus dan tulus), gentle rising-and-falling intonation arcs, soft breathy warmth, and intimate friend-to-friend rhythm.',
    previewText: 'Aku mau cerita sedikit nih, ternyata hal kecil kayak gini bisa bikin rutinitas rumah jadi jauh lebih nyaman.',
  },
  {
    id: 'Zephyr',
    label: 'Wanita Ceria & Lincah',
    gender: 'Wanita',
    characterTag: 'Ceria • Lincah',
    description: 'Vokal wanita ekspresif, dinamis, dan segar, pas untuk konten lifestyle, beauty, dan daily hacks.',
    prosodyInstruction:
      'Sparkling, highly expressive Indonesian female voice with bouncy melodic lilt, fluid pitch swings of genuine delight, playful lengthening on key adjectives, and vivid conversational flow.',
    previewText: 'Seriusan deh, ini gemas banget dan super berguna! Sekali coba langsung jatuh cinta sama hasilnya!',
  },
  {
    id: 'Leda',
    label: 'Wanita Muda & Kekinian',
    gender: 'Wanita',
    characterTag: 'Muda • Kekinian',
    description: 'Vokal wanita Gen-Z yang santai, natural, dan relatable seperti ngobrol langsung dengan teman.',
    prosodyInstruction:
      'Authentic Gen-Z Indonesian female voice with effortless melodic sway (mendayu santai ala obrolan teman), candid pitch drops and upbeat lifts, natural micro-hesitations, and zero scripted stiffness.',
    previewText: 'Spill dikit ya guys, ini barang yang paling sering aku pakai minggu ini karena beneran sepraktis itu.',
  },
];

export const VOICE_STYLES: VoiceStyleOption[] = [
  {
    id: 'personal_signature',
    label: 'Gaya Suara Personal',
    description: 'Mengikuti karakter nada, warna vokal, intonasi, dan ritme dari profil suara rekaman Anda.',
    directionPrompt:
      'Authentic personal creator voice-over matching the speaker profile vocal timbre, pitch register, natural breathing cadence, dynamic pitch variation, and expressive melodic conversational intonation (mendayu alami seperti berbicara langsung).',
  },
  {
    id: 'promo_hype',
    label: 'Promo / Hype',
    description: 'Antusias tinggi, vokal cerah, penekanan kuat pada keunggulan dan penawaran.',
    directionPrompt:
      'Enthusiastic, upbeat Indonesian affiliate promo narrator; bright energetic tone, vivid sweeping pitch modulation, lively melodic upward-and-downward inflection on key benefits and call-to-action, sounding genuinely excited like a real human host.',
  },
  {
    id: 'urgensi_fomo',
    label: 'Urgensi / FOMO',
    description: 'Tegas, penuh dorongan waktu terbatas, menjaga ritme tegang yang tetap natural.',
    directionPrompt:
      'Urgent, persuasive Indonesian narrator creating FOMO; crisp articulation, dynamic pitch swells and expressive tonal stress on time-sensitive phrases and scarcity cues, gripping yet natural human rhythm.',
  },
  {
    id: 'storytelling_akrab',
    label: 'Storytelling Akrab',
    description: 'Seperti bercerita santai ke sahabat, ekspresif dengan jeda emosional yang hangat.',
    directionPrompt:
      'Warm, conversational Indonesian storyteller talking to a close friend; rich melodic rise-and-fall intonation (intonasi mendayu hangat & berirama), genuine emotional pauses, natural breath sighs, and heartfelt human phrasing.',
  },
  {
    id: 'soft_selling_empatik',
    label: 'Soft Selling Empatik',
    description: 'Lembut, menenangkan, memahami masalah penonton sebelum menawarkan solusi.',
    directionPrompt:
      'Empathetic, gentle, reassuring Indonesian narrator; soft warm melodic timbre (lembut mendayu penuh empati), caring tonal drops on relatable frustrations, and smooth flowing pitch arcs into helpful recommendation.',
  },
  {
    id: 'review_jujur_ekspresif',
    label: 'Review Jujur Ekspresif',
    description: 'Apa adanya, spontan, meyakinkan dengan intonasi heran, kagum, dan objektif.',
    directionPrompt:
      'Authentic, expressive Indonesian UGC product reviewer; candid spontaneous inflections, dynamic melodic pitch shifts showing genuine surprise and satisfaction, natural conversational pauses, completely indistinguishable from a real human speaker.',
  },
];

export const VOICE_PACES: VoicePaceOption[] = [
  {
    id: 'rapid_fire',
    label: 'Rapid Fire (Cepat & Padat)',
    shortDesc: 'Super ringkas, minim jeda, cocok untuk hook agresif 15-20 detik.',
    directionPrompt:
      'Speak in a rapid-fire, brisk, tightly paced tempo with snappy melodic pitch shifts and expressive emphasis so every Indonesian syllable stays crisp, dynamic, and alive.',
  },
  {
    id: 'cepat_dinamis',
    label: 'Cepat & Dinamis',
    shortDesc: 'Ritme cepat berenergi yang menjaga retensi penonton.',
    directionPrompt:
      'Speak at a lively, brisk, dynamic pace with elastic tempo variations—speeding up slightly in excitement and leaning into key words with melodic inflection.',
  },
  {
    id: 'normal_natural',
    label: 'Normal / Natural',
    shortDesc: 'Kecepatan bicara manusia sehari-hari yang nyaman diikuti.',
    directionPrompt:
      'Speak at a natural everyday Indonesian conversational speed with fluid cadence, gentle melodic vowel lengthening where natural, and realistic breath pauses at commas and periods.',
  },
  {
    id: 'santai_mengalir',
    label: 'Santai & Mengalir',
    shortDesc: 'Tempo tenang, lembut, memberi ruang napas di tiap kalimat.',
    directionPrompt:
      'Speak at a relaxed, unhurried, flowing tempo with warm melodic rise-and-fall intonation (mendayu santai mengalir) and gentle breath pauses so each point lands naturally.',
  },
];

export const VOICE_ACCENTS: VoiceAccentOption[] = [
  {
    id: 'netral_indonesia',
    label: 'Netral Indonesia',
    shortDesc: 'Pelafalan bahasa Indonesia standar yang natural dan modern.',
    directionPrompt:
      'Speak fluent, natural modern Bahasa Indonesia with warm Jakarta/national conversational pronunciation and expressive melodic sentence endings.',
  },
  {
    id: 'jawa_tegal_ngapak',
    label: 'Logat Jawa Tegal / Ngapak',
    shortDesc: 'Pelafalan tegas dengan konsonan jelas dan intonasi khas Banyumas/Tegal.',
    directionPrompt:
      'Speak Bahasa Indonesia with an authentic Javanese Tegal/Ngapak regional cadence—crisp open vowels, firm consonant articulation, expressive upbeat-downbeat melodic sway, and warm down-to-earth rhythm.',
  },
  {
    id: 'jawa_medok_halus',
    label: 'Logat Jawa Medok Halus',
    shortDesc: 'Intonasi halus, ramah, dengan sentuhan medok Jawa Tengah/Timur yang hangat.',
    directionPrompt:
      'Speak Bahasa Indonesia with a warm, gentle Javanese medok intonation—soft rounded consonants, soothing melodic polite cadence (mendayu halus berirama Jawa), and friendly warmth.',
  },
  {
    id: 'betawi_jakarta',
    label: 'Logat Betawi / Jakarta',
    shortDesc: 'Gaya ceplas-ceplos khas Jakarta yang santai, lugas, dan ekspresif.',
    directionPrompt:
      'Speak Bahasa Indonesia with a lively Jakarta/Betawi conversational flavor—casual expressive ending inflections, dynamic melodic pitch rises, and street-smart friendly rhythm.',
  },
  {
    id: 'sunda',
    label: 'Logat Sunda',
    shortDesc: 'Nada lembut, mendayu ramah, dan ceria khas Priangan.',
    directionPrompt:
      'Speak Bahasa Indonesia with a gentle, melodic Sundanese regional lilt—soft friendly rising-falling pitch contours (mendayu khas Priangan yang ramah dan merdu) and warm hospitality.',
  },
  {
    id: 'melayu_sumatera',
    label: 'Logat Melayu / Sumatera',
    shortDesc: 'Artikulasi tegas namun berirama khas Melayu & Sumatera.',
    directionPrompt:
      'Speak Bahasa Indonesia with a natural Sumatran/Malay cadence—clear vowel endings, expressive melodic rhythmic stress, and confident approachable delivery.',
  },
  {
    id: 'indonesia_timur',
    label: 'Logat Indonesia Timur',
    shortDesc: 'Irama vokal cepat-berayun yang hangat, terbuka, dan penuh semangat.',
    directionPrompt:
      'Speak Bahasa Indonesia with an Eastern Indonesian melodic rhythm—expressive musical pitch swings, upbeat warm openness, and vibrant conversational energy.',
  },
];

export const VOICE_PRONUNCIATION_QUICK_SUGGESTIONS: ReadonlyArray<{
  term: string;
  spokenAs: string;
}> = [
  { term: 'Skincare', spokenAs: 'skinker' },
  { term: 'Glow', spokenAs: 'glou' },
  { term: 'COD', spokenAs: 'si o di' },
  { term: 'CO', spokenAs: 'si o' },
  { term: 'Free Ongkir', spokenAs: 'fri ongkir' },
];

export const DEFAULT_VOICE_OVER_SETTINGS: VoiceOverSettings = {
  voiceMode: 'preset',
  selectedPresetVoice: 'Puck',
  hasExplicitPresetSelection: false,
  selectedPersonalProfileId: null,
  style: 'review_jujur_ekspresif',
  pace: 'normal_natural',
  accent: 'netral_indonesia',
  pronunciationRules: [],
};

export function getPresetVoiceById(id?: string): PresetVoiceOption {
  return PRESET_VOICES.find((v) => v.id === id) || PRESET_VOICES[0];
}

export function getVoiceStyleById(id?: string): VoiceStyleOption {
  return (
    VOICE_STYLES.find((s) => s.id === id) ||
    VOICE_STYLES.find((s) => s.id === 'review_jujur_ekspresif') ||
    VOICE_STYLES[0]
  );
}

export function getVoicePaceById(id?: string): VoicePaceOption {
  return VOICE_PACES.find((p) => p.id === id) || VOICE_PACES[2];
}

export function getVoiceAccentById(id?: string): VoiceAccentOption {
  return VOICE_ACCENTS.find((a) => a.id === id) || VOICE_ACCENTS[0];
}

export function isValidPresetVoiceId(id: string): id is PresetVoiceId {
  return PRESET_VOICES.some((v) => v.id === id);
}

export function isValidVoiceStyleId(id: string): id is VoiceStyleId {
  return VOICE_STYLES.some((s) => s.id === id);
}

export function isValidVoicePaceId(id: string): id is VoicePaceId {
  return VOICE_PACES.some((p) => p.id === id);
}

export function isValidVoiceAccentId(id: string): id is VoiceAccentId {
  return VOICE_ACCENTS.some((a) => a.id === id);
}
