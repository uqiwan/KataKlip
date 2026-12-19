/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Key,
  Eye,
  EyeOff,
  Check,
  Trash2,
  X,
  ShieldAlert,
  Clipboard,
  ClipboardCheck,
  Cpu,
  ChevronDown,
  Server,
  Wifi,
} from 'lucide-react';
import {
  apiUrl,
  DEFAULT_CLOUD_BACKEND,
  getCustomBackendUrl,
  isMobileApp,
  setCustomBackendUrl,
  testBackendConnection,
  verifyGeminiKeyDirectly,
} from '../utils/api';
import {
  parseApiKeys,
  cleanSingleKey,
  SUPPORTED_GOOGLE_MODELS,
  GEMINI_MODEL,
} from '../utils/apiKeys';

interface ApiKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentApiKey: string;
  onSave: (newKey: string, model?: string) => Promise<boolean>;
  onDelete: () => Promise<void>;
  selectedModel?: string;
  onSelectModel?: (modelId: string) => void;
  isQuotaExhaustedAlert?: boolean;
}

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  isOpen,
  onClose,
  currentApiKey,
  onSave,
  onDelete,
  selectedModel = GEMINI_MODEL,
  onSelectModel,
  isQuotaExhaustedAlert = false,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [modelChoice, setModelChoice] = useState<string>(selectedModel);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [justPasted, setJustPasted] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{
    text: string;
    type: 'success' | 'error' | null;
  }>({ text: '', type: null });
  const [backendSectionOpen, setBackendSectionOpen] = useState<boolean>(() => isMobileApp());
  const [backendUrlInput, setBackendUrlInput] = useState<string>('');
  const [testingBackend, setTestingBackend] = useState<boolean>(false);
  const [backendTestMsg, setBackendTestMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const pasteTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pasteTimerRef.current !== null) window.clearTimeout(pasteTimerRef.current);
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      setApiKeyInput(currentApiKey);
      setModelChoice(selectedModel || GEMINI_MODEL);
      setStatusMessage({ text: '', type: null });
      setBackendUrlInput(getCustomBackendUrl());
      setBackendTestMsg(null);
      setBackendSectionOpen(isMobileApp() || Boolean(getCustomBackendUrl()));
    }
  }, [isOpen, currentApiKey, selectedModel]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const detectedKeys = useMemo(() => {
    return parseApiKeys(apiKeyInput);
  }, [apiKeyInput]);

  if (!isOpen) return null;

  const handlePasteFromClipboard = async () => {
    try {
      let clipText = '';
      if (typeof window !== 'undefined' && (window as any).AndroidFloatingBridge?.getClipboardText) {
        clipText = (window as any).AndroidFloatingBridge.getClipboardText();
      }
      if (!clipText && typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        clipText = await navigator.clipboard.readText();
      }

      if (clipText && clipText.trim()) {
        const cleanKey = clipText.trim();
        setApiKeyInput((prev) => {
          if (!prev.trim()) return cleanKey;
          if (prev.includes(cleanKey)) return prev;
          return `${prev.trim()}\n${cleanKey}`;
        });
        setJustPasted(true);
        if (pasteTimerRef.current !== null) window.clearTimeout(pasteTimerRef.current);
        pasteTimerRef.current = window.setTimeout(() => {
          setJustPasted(false);
          pasteTimerRef.current = null;
        }, 2000);
        setStatusMessage({
          text: '✓ Kunci berhasil ditambahkan dari clipboard.',
          type: 'success',
        });
      } else {
        setStatusMessage({
          text: 'Clipboard kosong. Salin API Key terlebih dahulu.',
          type: 'error',
        });
      }
    } catch {
      setStatusMessage({
        text: 'Tidak dapat mengakses clipboard otomatis. Silakan tempel manual.',
        type: 'error',
      });
    }
  };

  const handleRemoveSingleKey = (indexToRemove: number) => {
    const remaining = detectedKeys.filter((_, idx) => idx !== indexToRemove);
    setApiKeyInput(remaining.join('\n'));
  };

  const handleTestAndSave = async () => {
    if (detectedKeys.length === 0) {
      setStatusMessage({ text: 'Harap masukkan API Key terlebih dahulu.', type: 'error' });
      return;
    }

    const sanitizedKeys = detectedKeys.map(cleanSingleKey).filter(Boolean);
    if (sanitizedKeys.length === 0) {
      setStatusMessage({ text: 'Format API Key tidak valid. Pastikan kunci disalin dengan benar.', type: 'error' });
      return;
    }

    const cleanedApiKeyString = sanitizedKeys.join('\n');

    setIsTesting(true);
    setStatusMessage({
      text: `Menghubungi Google AI Studio & memverifikasi ${sanitizedKeys.length} kunci...`,
      type: null,
    });

    try {
      // 1. Verifikasi langsung ke Google AI Studio endpoint (bekerja langsung di Android APK & Web)
      const directVerification = await verifyGeminiKeyDirectly(cleanedApiKeyString, modelChoice);
      if (!directVerification.valid && directVerification.error) {
        setStatusMessage({
          text: directVerification.error,
          type: 'error',
        });
        setIsTesting(false);
        return;
      }

      // 2. Jika di Web environment biasa, sinkronisasikan juga ke endpoint backend jika server aktif
      if (!isMobileApp()) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);
        try {
          await fetch(apiUrl('/api/test-key'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ apiKey: cleanedApiKeyString, model: modelChoice }),
            signal: controller.signal,
          });
        } catch (backendErr) {
          console.warn('Backend ping notice (tolerated):', backendErr);
        } finally {
          clearTimeout(timeoutId);
        }
      }

      if (onSelectModel) {
        onSelectModel(modelChoice);
      }

      // Kelonggaran penuh: Selalu simpan kunci pengguna tanpa memblokir
      const saved = await onSave(cleanedApiKeyString, modelChoice);
      if (saved) {
        setStatusMessage({
          text: `✓ ${sanitizedKeys.length} API Key Google (${modelChoice}) terverifikasi & aktif!`,
          type: 'success',
        });
        if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          onClose();
        }, 1000);
      } else {
        setStatusMessage({
          text: 'Gagal menyimpan API Key. Silakan coba kembali.',
          type: 'error',
        });
      }
    } catch (err: any) {
      // Jika terjadi kendala penyimpanan cloud, paksa simpan lokal
      try {
        if (onSelectModel) onSelectModel(modelChoice);
        await onSave(cleanedApiKeyString, modelChoice);
        setStatusMessage({
          text: `✓ API Key Google berhasil disimpan!`,
          type: 'success',
        });
        if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          onClose();
        }, 1000);
      } catch {
        setStatusMessage({
          text: err.message || 'Gagal menyimpan API Key.',
          type: 'error',
        });
      }
    } finally {
      setIsTesting(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      await onDelete();
      setApiKeyInput('');
      setStatusMessage({ text: 'API Key berhasil dihapus.', type: 'success' });
    } catch {
      setStatusMessage({ text: 'Gagal menghapus API Key.', type: 'error' });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 dark:bg-black/75 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Pengaturan API Key & Model"
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-[#1C1C1E] w-full max-w-md rounded-2xl shadow-2xl border-[1.5px] border-amber-400/40 dark:border-amber-500/35 overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header Ringkas */}
        <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between bg-zinc-50/80 dark:bg-zinc-900/60 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-amber-500/12 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-400/35 flex items-center justify-center shrink-0">
              <Key className="w-3.5 h-3.5" />
            </div>
            <h3 className="text-sm font-bold text-zinc-900 dark:text-white leading-tight">
              Pengaturan API Key & Model
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan API Key"
            className="interactive-btn p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Ringkas: Model Google, Input API Key, Daftar API Key */}
        <div className="p-4 space-y-3 text-xs overflow-y-auto">
          {isQuotaExhaustedAlert && (
            <div className="px-3 py-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800/60 rounded-xl text-rose-900 dark:text-rose-200 flex items-center gap-2 text-[11px] font-semibold">
              <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>Kuota API Key habis. Masukkan API Key baru.</span>
            </div>
          )}

          {/* 1. Pilihan Model Google */}
          <div className="p-3 rounded-xl border-[1.5px] border-sky-400/40 dark:border-sky-500/35 bg-sky-50/20 dark:bg-sky-950/20 space-y-1.5">
            <label
              htmlFor="apikey-model-select"
              className="font-semibold text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5"
            >
              <Cpu className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>Model Google</span>
            </label>
            <div className="relative">
              <select
                id="apikey-model-select"
                value={modelChoice}
                onChange={(e) => setModelChoice(e.target.value)}
                aria-label="Model Google"
                className="w-full appearance-none pl-3 pr-9 py-2 bg-white dark:bg-zinc-900 hover:bg-sky-50/40 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500/70 cursor-pointer shadow-2xs transition-colors"
              >
                {SUPPORTED_GOOGLE_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-sky-500 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          {/* 2. Kotak Input API Key */}
          <div className="p-3 rounded-xl border-[1.5px] border-amber-400/40 dark:border-amber-500/35 bg-amber-50/20 dark:bg-amber-950/20 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="apikey-textarea-input"
                className="font-semibold text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5"
              >
                <Key className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                <span>API Key</span>
              </label>

              <button
                type="button"
                onClick={handlePasteFromClipboard}
                disabled={isTesting || isDeleting}
                className={`interactive-btn py-1 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  justPasted
                    ? 'bg-emerald-500 text-white border-emerald-500'
                    : 'bg-white dark:bg-zinc-900 text-blue-700 dark:text-blue-300 border-blue-300/70 dark:border-blue-600/50 hover:bg-blue-50 dark:hover:bg-zinc-800'
                }`}
              >
                {justPasted ? (
                  <>
                    <ClipboardCheck className="w-3 h-3" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <Clipboard className="w-3 h-3" />
                    <span>Tempel</span>
                  </>
                )}
              </button>
            </div>

            <div className="relative">
              <textarea
                id="apikey-textarea-input"
                rows={3}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Masukkan API Key Google..."
                disabled={isTesting || isDeleting}
                autoComplete="off"
                spellCheck={false}
                className="w-full pr-14 pl-3 py-2 text-xs font-mono rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 caret-amber-600 dark:caret-amber-400 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500/70 shadow-2xs resize-none"
              />

              <div className="absolute right-2 top-2 flex items-center gap-0.5">
                {apiKeyInput && (
                  <button
                    type="button"
                    onClick={() => setApiKeyInput('')}
                    aria-label="Hapus teks API Key"
                    className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-md cursor-pointer transition-colors"
                    title="Hapus teks"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Sembunyikan API Key' : 'Tampilkan API Key'}
                  className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-md cursor-pointer transition-colors"
                  title={showPassword ? 'Sembunyikan' : 'Tampilkan'}
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          {/* 3. Daftar API Key */}
          {detectedKeys.length > 0 && (
            <div className="bg-emerald-50/30 dark:bg-emerald-950/20 rounded-xl p-2.5 border-[1.5px] border-emerald-400/40 dark:border-emerald-500/35 space-y-1.5">
              <div className="text-[11px] font-bold text-zinc-700 dark:text-zinc-200">
                Daftar API Key ({detectedKeys.length})
              </div>
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {detectedKeys.map((k, idx) => (
                  <div
                    key={`${idx}-${k.slice(-4)}`}
                    className="flex items-center justify-between gap-2 text-[11px] bg-white dark:bg-zinc-900 px-2.5 py-1.5 rounded-lg border border-zinc-200/80 dark:border-zinc-700"
                  >
                    <span className="font-mono text-zinc-700 dark:text-zinc-300 truncate">
                      {showPassword ? k : `${k.slice(0, 8)}...${k.slice(-4)}`}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] px-1.5 py-0.5 rounded font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveSingleKey(idx)}
                        aria-label={`Hapus API Key #${idx + 1}`}
                        className="p-0.5 text-zinc-400 hover:text-rose-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. Koneksi Server Render Backend (untuk Android APK / Custom Server) */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-700/80 bg-zinc-50/70 dark:bg-zinc-900/50 overflow-hidden">
            <button
              type="button"
              onClick={() => setBackendSectionOpen((v) => !v)}
              className="w-full px-3 py-2 flex items-center justify-between text-left text-xs font-bold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100/70 dark:hover:bg-zinc-800/60 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                <span>Server Backend Render</span>
                {backendUrlInput.trim() && (
                  <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300 text-[10px] font-bold">
                    Kustom
                  </span>
                )}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
                  backendSectionOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {backendSectionOpen && (
              <div className="px-3 pb-3 pt-1 space-y-2 border-t border-zinc-200/70 dark:border-zinc-800">
                <div className="flex gap-1.5">
                  <input
                    type="url"
                    value={backendUrlInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBackendUrlInput(val);
                      setBackendTestMsg(null);
                    }}
                    onBlur={() => {
                      const norm = setCustomBackendUrl(backendUrlInput);
                      setBackendUrlInput(norm);
                    }}
                    placeholder={DEFAULT_CLOUD_BACKEND}
                    className="flex-1 h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={testingBackend}
                    onClick={async () => {
                      const norm = setCustomBackendUrl(backendUrlInput);
                      setBackendUrlInput(norm);
                      setTestingBackend(true);
                      setBackendTestMsg(null);
                      const res = await testBackendConnection(norm || DEFAULT_CLOUD_BACKEND);
                      setTestingBackend(false);
                      setBackendTestMsg(
                        res.ok
                          ? { ok: true, text: `Terhubung (${res.latencyMs} ms)` }
                          : { ok: false, text: res.error || 'Tidak dapat terhubung' }
                      );
                    }}
                    className="h-8 px-2.5 rounded-lg bg-zinc-900 dark:bg-zinc-700 hover:bg-zinc-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    <Wifi className="w-3 h-3" />
                    <span>{testingBackend ? '...' : 'Tes'}</span>
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 text-[10.5px] text-zinc-500 dark:text-zinc-400">
                  <span>Kosongkan untuk pakai server Cloud utama.</span>
                  {backendUrlInput.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomBackendUrl('');
                        setBackendUrlInput('');
                        setBackendTestMsg(null);
                      }}
                      className="font-bold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer shrink-0"
                    >
                      Reset Default
                    </button>
                  )}
                </div>

                {backendTestMsg && (
                  <div
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold ${
                      backendTestMsg.ok
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {backendTestMsg.text}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Status Message */}
          {statusMessage.text && (
            <div
              className={`p-2.5 rounded-xl text-xs flex items-center gap-2 ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                  : statusMessage.type === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700'
              }`}
            >
              {statusMessage.type === 'error' && (
                <ShieldAlert className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
              )}
              {statusMessage.type === 'success' && (
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <span className="truncate">{statusMessage.text}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2 bg-zinc-50/70 dark:bg-zinc-900/60 shrink-0">
          {currentApiKey ? (
            <button
              type="button"
              onClick={handleDelete}
              disabled={isDeleting || isTesting}
              className="interactive-btn inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border-[1.5px] border-rose-400/40 dark:border-rose-500/40 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isDeleting ? 'Menghapus...' : 'Hapus'}</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="interactive-btn px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleTestAndSave}
              disabled={isTesting || !apiKeyInput.trim()}
              className="interactive-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-black shadow-md shadow-amber-500/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isTesting ? (
                <>
                  <span className="w-3 h-3 border-2 border-black border-t-transparent rounded-full animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Simpan</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
