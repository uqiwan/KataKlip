/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Image as ImageIcon,
  Link as LinkIcon,
  FileText,
  LayoutGrid,
  Upload,
  X,
  AlertCircle,
  Sparkles,
  Check,
  ClipboardPaste,
  Camera,
  Plus,
  CheckCircle2,
} from 'lucide-react';
import { GLOBAL_THEME_SURFACES } from '../utils/globalDesignTokens';
import { optimizeImageForAi } from '../utils/imageOptimizer';
import {
  AFFILIATE_TEXT_TEMPLATES,
  appendAffiliateTextTemplate,
  detectMarketplaceFromUrl,
  getAffiliateScanReadiness,
} from '../utils/affiliateInputHelpers';

export type InputMode = 'images' | 'url' | 'text' | 'mixed';

export interface UploadedImageFile {
  name: string;
  mimeType: string;
  base64Data: string;
  size: number;
  previewUrl: string;
}

interface InputPanelProps {
  onAnalyze: (data: {
    inputMode: InputMode;
    textDescription?: string;
    productUrl?: string;
    images?: Array<{ name: string; mimeType: string; base64Data: string; size: number }>;
  }) => void;
  isAnalyzing: boolean;
  disabled?: boolean;
  onValidityChange?: (isValid: boolean, triggerAnalyze: () => void) => void;
  bottomSection?: React.ReactNode;
  projectHeader?: React.ReactNode;
}

const InputPanelComponent: React.FC<InputPanelProps> = ({
  onAnalyze,
  isAnalyzing,
  disabled = false,
  onValidityChange,
  bottomSection,
  projectHeader,
}) => {
  const [activeTab, setActiveTab] = useState<InputMode>('images');
  const [textDescription, setTextDescription] = useState<string>('');
  const [productUrl, setProductUrl] = useState<string>('');
  const [images, setImages] = useState<UploadedImageFile[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [isProcessingImages, setIsProcessingImages] = useState<boolean>(false);
  const [justPastedLink, setJustPastedLink] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const mixedFileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef<number>(0);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    processFiles(Array.from(e.target.files));
    e.target.value = '';
  };

  const processFiles = async (files: File[]) => {
    setErrorMessage(null);
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

    if (images.length + files.length > 10) {
      setErrorMessage('Maksimal 10 foto produk.');
      return;
    }

    const validFiles: File[] = [];
    for (const file of files) {
      if (!allowedTypes.includes(file.type.toLowerCase())) {
        setErrorMessage(`Format "${file.name}" tidak didukung. Gunakan JPG, PNG, atau WEBP.`);
        return;
      }
      validFiles.push(file);
    }

    if (validFiles.length === 0) return;

    setIsProcessingImages(true);
    try {
      const optimizedResults = await Promise.all(
        validFiles.map((file) => optimizeImageForAi(file, 1280, 0.82))
      );

      setImages((prev) => {
        const next = [...prev, ...optimizedResults];
        return next.slice(0, 10);
      });
    } catch (err: any) {
      setErrorMessage(err?.message || 'Gagal memproses gambar produk.');
    } finally {
      setIsProcessingImages(false);
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    if (disabled || isAnalyzing) return;
    dragDepthRef.current += 1;
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingOver(false);
    if (disabled || isAnalyzing) return;
    if (e.dataTransfer.files) {
      processFiles(Array.from(e.dataTransfer.files));
    }
  };

  const handlePasteEvent = (e: React.ClipboardEvent) => {
    if (disabled || isAnalyzing) return;
    const items = e.clipboardData?.items;
    if (!items) return;

    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }

    if (imageFiles.length > 0 && (activeTab === 'images' || activeTab === 'mixed')) {
      e.preventDefault();
      processFiles(imageFiles);
    }
  };

  const handlePasteImageFromClipboard = async () => {
    setErrorMessage(null);
    if (typeof navigator === 'undefined' || !navigator.clipboard?.read) {
      setErrorMessage('Tempel gambar otomatis belum didukung browser ini. Gunakan Ctrl+V atau pilih dari galeri.');
      return;
    }
    try {
      const clipboardItems = await navigator.clipboard.read();
      const files: File[] = [];
      for (const clipItem of clipboardItems) {
        const imageType = clipItem.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await clipItem.getType(imageType);
          const ext = imageType.split('/')[1] || 'png';
          files.push(new File([blob], `clipboard-${Date.now()}.${ext}`, { type: imageType }));
        }
      }
      if (files.length === 0) {
        setErrorMessage('Tidak ada gambar di clipboard. Salin gambar terlebih dahulu lalu coba lagi.');
        return;
      }
      await processFiles(files);
    } catch {
      setErrorMessage('Izin clipboard tidak tersedia. Gunakan Ctrl+V atau unggah langsung dari galeri.');
    }
  };

  const handlePasteUrlFromClipboard = async () => {
    setErrorMessage(null);
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      setErrorMessage('Tempel otomatis tidak tersedia di perangkat ini. Ketuk tahan pada kolom lalu pilih Tempel.');
      return;
    }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setErrorMessage('Clipboard masih kosong. Salin tautan produk terlebih dahulu.');
        return;
      }
      setProductUrl(text);
      setJustPastedLink(true);
      window.setTimeout(() => setJustPastedLink(false), 1600);
    } catch {
      setErrorMessage('Izin baca clipboard dibatasi. Ketuk kolom tautan lalu tempel manual.');
    }
  };

  const removeImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAnalyzeFromCurrentTab = (mode: InputMode) => {
    setErrorMessage(null);

    if (mode === 'images') {
      if (images.length === 0) {
        setErrorMessage('Harap unggah minimal 1 foto produk.');
        return;
      }
      onAnalyze({
        inputMode: 'images',
        images: images.map((img) => ({
          name: img.name,
          mimeType: img.mimeType,
          base64Data: img.base64Data,
          size: img.size,
        })),
      });
      return;
    }

    if (mode === 'url') {
      const trimmedUrl = productUrl.trim();
      if (!trimmedUrl) {
        setErrorMessage('Harap masukkan tautan produk e-commerce.');
        return;
      }
      onAnalyze({
        inputMode: 'url',
        productUrl: trimmedUrl,
      });
      return;
    }

    if (mode === 'text') {
      const trimmedText = textDescription.trim();
      if (!trimmedText) {
        setErrorMessage('Harap isi deskripsi produk.');
        return;
      }
      onAnalyze({
        inputMode: 'text',
        textDescription: trimmedText,
      });
      return;
    }

    if (mode === 'mixed') {
      const hasText = textDescription.trim().length > 0;
      const hasUrl = productUrl.trim().length > 0;
      const hasImages = images.length > 0;

      if (!hasText && !hasUrl && !hasImages) {
        setErrorMessage('Masukkan minimal salah satu sumber (foto, link, atau teks).');
        return;
      }

      onAnalyze({
        inputMode: 'mixed',
        images: hasImages
          ? images.map((img) => ({
              name: img.name,
              mimeType: img.mimeType,
              base64Data: img.base64Data,
              size: img.size,
            }))
          : undefined,
        productUrl: hasUrl ? productUrl.trim() : undefined,
        textDescription: hasText ? textDescription.trim() : undefined,
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleAnalyzeFromCurrentTab(activeTab);
  };

  const detectedMarketplace = useMemo(
    () => detectMarketplaceFromUrl(productUrl),
    [productUrl]
  );

  const scanReadiness = useMemo(
    () =>
      getAffiliateScanReadiness({
        activeTab,
        imageCount: images.length,
        productUrl,
        textDescription,
      }),
    [activeTab, images.length, productUrl, textDescription]
  );

  const isCurrentTabValid = scanReadiness.isReady;

  const onValidityChangeRef = useRef(onValidityChange);
  onValidityChangeRef.current = onValidityChange;

  useEffect(() => {
    if (onValidityChangeRef.current) {
      onValidityChangeRef.current(isCurrentTabValid, () => handleAnalyzeFromCurrentTab(activeTab));
    }
  }, [isCurrentTabValid, activeTab, images, productUrl, textDescription]);

  const tabItems = [
    {
      id: 'images' as const,
      label: 'Foto',
      Icon: ImageIcon,
      hasData: images.length > 0,
      count: images.length,
    },
    {
      id: 'url' as const,
      label: 'Link',
      Icon: LinkIcon,
      hasData: Boolean(productUrl.trim()),
      count: 0,
    },
    {
      id: 'text' as const,
      label: 'Teks',
      Icon: FileText,
      hasData: Boolean(textDescription.trim()),
      count: 0,
    },
    {
      id: 'mixed' as const,
      label: 'Campuran',
      Icon: LayoutGrid,
      hasData: images.length > 0 || Boolean(productUrl.trim()) || Boolean(textDescription.trim()),
      count: 0,
    },
  ];

  const hasUrlText = Boolean(productUrl.trim());
  const hasDescText = Boolean(textDescription.trim());

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full max-w-5xl mx-auto flex-1 flex flex-col gap-3.5"
      onPaste={handlePasteEvent}
    >
      {projectHeader}
      <div className="space-y-2.5 sm:space-y-3.5">
        {/* Page 5-Style Segmented Mode Switcher (Choices without numbers) */}
        <div
          role="tablist"
          aria-label="Sumber info produk"
          className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800 select-none w-full"
        >
          {tabItems.map(({ id, label, Icon, hasData, count }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                role="tab"
                aria-selected={active}
                type="button"
                data-testid={`affiliate-input-tab-${id}`}
                onClick={() => {
                  setActiveTab(id);
                  setErrorMessage(null);
                }}
                className={`interactive-btn relative min-h-[38px] px-1.5 sm:px-3 py-1.5 rounded-lg inline-flex items-center justify-center gap-1 sm:gap-1.5 min-w-0 cursor-pointer transition-all whitespace-nowrap text-[11px] sm:text-xs font-bold ${
                  active
                    ? 'bg-white dark:bg-[#141A29] text-[#0F1E45] dark:text-white shadow-xs ring-1 ring-blue-300/80 dark:ring-sky-700/80'
                    : 'text-slate-700 dark:text-zinc-200 hover:bg-white/70 dark:hover:bg-zinc-800/70'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                    active ? 'text-blue-600 dark:text-sky-400' : 'text-slate-500 dark:text-zinc-400'
                  }`}
                />
                <span className="leading-none tracking-tight truncate">
                  {label}
                </span>
                {count > 0 ? (
                  <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums leading-none shrink-0">
                    ({count})
                  </span>
                ) : (
                  hasData && (
                    <Check
                      aria-hidden="true"
                      className="w-3 h-3 text-emerald-600 dark:text-emerald-400 stroke-[2.75] shrink-0"
                    />
                  )
                )}
              </button>
            );
          })}
        </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
        {/* Main Workspace Card (Compact Single Elevation, Fits Initial Viewport) */}
        <div className={`lg:col-span-8 ${GLOBAL_THEME_SURFACES.card} p-3.5 sm:p-5 interactive-card`}>
          <div className="space-y-3">
            {/* TAB 1: Foto Produk */}
            {activeTab === 'images' && (
              <div className="space-y-2.5">
                {images.length === 0 ? (
                  <div
                    onDragEnter={handleDragEnter}
                    onDragOver={(e) => e.preventDefault()}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Unggah foto produk"
                    className={`border border-dashed rounded-xl px-3 py-3.5 sm:py-4 text-center cursor-pointer transition-all group ${
                      isDraggingOver
                        ? 'border-blue-500 dark:border-sky-400 bg-blue-50/80 dark:bg-blue-950/35 ring-2 ring-blue-500/20'
                        : 'border-slate-300 dark:border-zinc-700 hover:border-blue-500 dark:hover:border-sky-400 bg-slate-50/60 dark:bg-zinc-900/35 hover:bg-blue-50/35 dark:hover:bg-blue-950/20'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl bg-white dark:bg-zinc-800 text-blue-600 dark:text-sky-400 border border-slate-200 dark:border-zinc-700 flex items-center justify-center mx-auto transition-transform duration-200 ${
                        isDraggingOver ? 'scale-110' : 'group-hover:scale-105'
                      }`}
                    >
                      <Upload className="w-5 h-5" />
                    </div>

                    {(isProcessingImages || isDraggingOver) && (
                      <p className="text-xs font-bold text-[#0F1E45] dark:text-white mt-2">
                        {isProcessingImages
                          ? 'Mengoptimalkan foto produk...'
                          : 'Lepaskan foto di sini'}
                      </p>
                    )}

                    {/* 3 Tombol Cepat Sejajar 1 Baris: Galeri · Kamera · Tempel */}
                    <div
                      className="mt-3 grid grid-cols-3 gap-2 max-w-sm mx-auto"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={disabled || isAnalyzing}
                        className={`interactive-btn h-9 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap`}
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                        <span>Galeri</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        disabled={disabled || isAnalyzing}
                        className={`interactive-btn h-9 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap`}
                      >
                        <Camera className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                        <span>Kamera</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handlePasteImageFromClipboard()}
                        disabled={disabled || isAnalyzing}
                        className={`interactive-btn h-9 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap`}
                      >
                        <ClipboardPaste className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                        <span>Tempel</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    onDragEnter={handleDragEnter}
                    onDragOver={(e) => e.preventDefault()}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    className={`space-y-2 rounded-xl transition-colors ${
                      isDraggingOver ? 'ring-2 ring-blue-500/30 bg-blue-50/40 dark:bg-blue-950/20 p-2 -m-2' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#0F1E45] dark:text-white tabular-nums">
                        {images.length}/10
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => cameraInputRef.current?.click()}
                          disabled={disabled || isAnalyzing || images.length >= 10}
                          className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Kamera</span>
                        </button>
                        <span className="text-slate-300 dark:text-zinc-700" aria-hidden="true">
                          ·
                        </span>
                        <button
                          type="button"
                          onClick={() => void handlePasteImageFromClipboard()}
                          disabled={disabled || isAnalyzing || images.length >= 10}
                          className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          <ClipboardPaste className="w-3.5 h-3.5" />
                          <span>Tempel</span>
                        </button>
                        <span className="text-slate-300 dark:text-zinc-700" aria-hidden="true">
                          ·
                        </span>
                        <button
                          type="button"
                          onClick={() => setImages([])}
                          disabled={disabled || isAnalyzing}
                          className="text-xs font-semibold text-slate-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>

                    {/* Strip Foto Horizontal 64x64px (Anti-Melar ke Bawah) */}
                    <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                      {images.map((img, idx) => (
                        <div
                          key={idx}
                          className="relative group rounded-xl overflow-hidden border border-slate-200 dark:border-zinc-800 w-16 h-16 shrink-0 bg-slate-100 dark:bg-zinc-900"
                        >
                          <img
                            src={img.previewUrl}
                            alt={img.name}
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeImage(idx);
                            }}
                            className="interactive-btn absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-black/95 cursor-pointer"
                            title="Hapus foto"
                            aria-label={`Hapus foto ${img.name}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}

                      {images.length < 10 && (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={disabled || isAnalyzing}
                          aria-label="Tambah foto produk"
                          title="Tambah foto"
                          className="w-16 h-16 shrink-0 rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 hover:border-blue-500 dark:hover:border-sky-400 bg-slate-50/60 dark:bg-zinc-900/40 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 flex items-center justify-center text-slate-500 dark:text-zinc-400 hover:text-blue-600 dark:hover:text-sky-300 transition-colors cursor-pointer"
                        >
                          <Plus className="w-5 h-5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/jpg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                  disabled={disabled || isAnalyzing}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/jpeg,image/jpg,image/png,image/webp"
                  capture="environment"
                  onChange={handleFileChange}
                  className="hidden"
                  disabled={disabled || isAnalyzing}
                />
              </div>
            )}

            {/* TAB 2: Link URL Produk (Zero Nested Cards + 1-Tap Paste + Auto Platform Detection) */}
            {activeTab === 'url' && (
              <div className="space-y-2.5">
                <label
                  htmlFor="affiliate-product-url"
                  className="text-xs font-bold text-[#0F1E45] dark:text-white block"
                >
                  Tautan Produk Marketplace
                </label>

                <div className="relative flex items-center">
                  <input
                    id="affiliate-product-url"
                    type="url"
                    value={productUrl}
                    onChange={(e) => setProductUrl(e.target.value)}
                    placeholder="Contoh: https://id.shp.ee/... atau https://tokopedia.link/..."
                    disabled={disabled || isAnalyzing}
                    className={`w-full h-12 pl-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/95 dark:border-zinc-700 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-xs sm:text-sm text-[#0F1E45] dark:text-white focus:outline-none transition-all placeholder:text-slate-400 ${
                      hasUrlText ? 'pr-11' : 'pr-24'
                    }`}
                  />

                  {hasUrlText ? (
                    <button
                      type="button"
                      onClick={() => setProductUrl('')}
                      aria-label="Hapus URL produk"
                      title="Hapus URL"
                      className="interactive-btn absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="affiliate-paste-url-btn"
                      onClick={() => void handlePasteUrlFromClipboard()}
                      disabled={disabled || isAnalyzing}
                      className={`interactive-btn absolute right-2 top-1/2 -translate-y-1/2 h-8 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.mutedBtn} text-blue-700 dark:text-sky-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer`}
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      <span>Tempel</span>
                    </button>
                  )}
                </div>

                {detectedMarketplace ? (
                  <p
                    data-testid="affiliate-detected-marketplace"
                    className={`text-xs font-semibold flex items-center gap-1.5 ${
                      detectedMarketplace.isRecognized
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-600 dark:text-zinc-300'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {justPastedLink ? 'Tautan ditempel · ' : ''}
                      {detectedMarketplace.label}
                    </span>
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                    Shopee · TikTok Shop · Tokopedia · Lazada · Blibli
                  </p>
                )}
              </div>
            )}

            {/* TAB 3: Teks Deskripsi (Zero Nested Cards + Quick Templates) */}
            {activeTab === 'text' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="affiliate-product-text"
                    className="text-xs font-bold text-[#0F1E45] dark:text-white"
                  >
                    Deskripsi Produk &amp; Poin Keunggulan
                  </label>
                  {textDescription.length > 0 && (
                    <span className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
                      {textDescription.length.toLocaleString('id-ID')}/10.000
                    </span>
                  )}
                </div>

                <textarea
                  id="affiliate-product-text"
                  rows={3}
                  value={textDescription}
                  onChange={(e) => setTextDescription(e.target.value)}
                  placeholder="Tuliskan nama produk, kelebihan, bahan, promo potongan harga, atau spesifikasi utama di sini..."
                  disabled={disabled || isAnalyzing}
                  className="w-full p-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/95 dark:border-zinc-700 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-xs sm:text-sm text-[#0F1E45] dark:text-white focus:outline-none transition-all placeholder:text-slate-400"
                />

                {/* Quick Fill Template Chips */}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                    Isi cepat:
                  </span>
                  {AFFILIATE_TEXT_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() =>
                        setTextDescription((prev) => appendAffiliateTextTemplate(prev, tpl.content))
                      }
                      disabled={disabled || isAnalyzing}
                      className={`interactive-btn h-8 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.mutedBtn} text-[11.5px] font-semibold cursor-pointer`}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 4: Campuran (Clean Hairline Dividers, Zero Nested Cards) */}
            {activeTab === 'mixed' && (
              <div className="divide-y divide-slate-100 dark:divide-zinc-800/90">
                {/* Section 1: Foto */}
                <div className="pb-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-bold text-[#0F1E45] dark:text-white">Foto Produk</span>
                      <span className="text-slate-400 dark:text-zinc-500 tabular-nums">
                        · {images.length > 0 ? `${images.length}/10 dipilih` : 'Opsional'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => mixedFileInputRef.current?.click()}
                      disabled={disabled || isAnalyzing || images.length >= 10}
                      className={`interactive-btn h-8 px-2.5 rounded-lg text-xs ${GLOBAL_THEME_SURFACES.secondaryBtn} text-blue-700 dark:text-sky-300 font-semibold cursor-pointer disabled:opacity-40`}
                    >
                      + Tambah Foto
                    </button>
                    <input
                      ref={mixedFileInputRef}
                      type="file"
                      multiple
                      accept="image/jpeg,image/jpg,image/png,image/webp"
                      onChange={handleFileChange}
                      className="hidden"
                      disabled={disabled || isAnalyzing}
                    />
                  </div>

                  {images.length > 0 && (
                    <div className="flex flex-nowrap items-center gap-2 overflow-x-auto py-0.5 no-scrollbar">
                      {images.map((img, idx) => (
                        <div
                          key={idx}
                          className="relative w-16 h-16 rounded-xl overflow-hidden shrink-0 border border-slate-200 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900"
                        >
                          <img src={img.previewUrl} alt="preview" className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => removeImage(idx)}
                            aria-label={`Hapus foto ${img.name}`}
                            title="Hapus foto"
                            className="interactive-btn absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 hover:bg-black/95 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                      {images.length < 10 && (
                        <button
                          type="button"
                          onClick={() => mixedFileInputRef.current?.click()}
                          disabled={disabled || isAnalyzing}
                          aria-label="Tambah foto produk"
                          className="w-16 h-16 shrink-0 rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 hover:border-blue-500 dark:hover:border-sky-400 bg-slate-50/60 dark:bg-zinc-900/40 flex items-center justify-center text-slate-500 dark:text-zinc-400 hover:text-blue-600 dark:hover:text-sky-300 cursor-pointer"
                        >
                          <Plus className="w-5 h-5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Section 2: Tautan */}
                <div className="py-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#0F1E45] dark:text-white">Tautan Produk</span>
                      <span className="text-slate-400 dark:text-zinc-500">
                        · {detectedMarketplace?.isRecognized ? detectedMarketplace.platform : 'Opsional'}
                      </span>
                    </div>
                  </div>
                  <div className="relative flex items-center">
                    <input
                      type="url"
                      value={productUrl}
                      onChange={(e) => setProductUrl(e.target.value)}
                      placeholder="Tempel link Shopee, TikTok Shop, atau Tokopedia..."
                      disabled={disabled || isAnalyzing}
                      className={`w-full h-11 pl-3 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/95 dark:border-zinc-700 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-colors ${
                        hasUrlText ? 'pr-10' : 'pr-20'
                      }`}
                    />
                    {hasUrlText ? (
                      <button
                        type="button"
                        onClick={() => setProductUrl('')}
                        aria-label="Hapus URL produk"
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handlePasteUrlFromClipboard()}
                        disabled={disabled || isAnalyzing}
                        className={`absolute right-2 top-1/2 -translate-y-1/2 h-7 px-2 rounded-md ${GLOBAL_THEME_SURFACES.mutedBtn} text-blue-700 dark:text-sky-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer`}
                      >
                        <ClipboardPaste className="w-3 h-3" />
                        <span>Tempel</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Section 3: Catatan */}
                <div className="pt-3.5 space-y-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-bold text-[#0F1E45] dark:text-white">Catatan Tambahan</span>
                    <span className="text-slate-400 dark:text-zinc-500">· Opsional</span>
                  </div>
                  <textarea
                    rows={1}
                    value={textDescription}
                    onChange={(e) => {
                      setTextDescription(e.target.value);
                      e.target.style.height = 'auto';
                      e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
                    }}
                    placeholder="Info promo, harga flash sale, atau keunggulan khusus..."
                    disabled={disabled || isAnalyzing}
                    className="w-full min-h-[38px] px-3 py-2 text-xs leading-relaxed rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/95 dark:border-zinc-700 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-colors overflow-hidden resize-none"
                  />
                </div>
              </div>
            )}

            {errorMessage && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>
        </div>

        {/* Desktop Companion Panel: Live Source Summary */}
        <aside
          aria-label="Kesiapan sumber"
          className={`hidden lg:flex lg:col-span-4 flex-col ${GLOBAL_THEME_SURFACES.card} p-5 gap-3`}
        >
          <div className="flex items-center gap-2 text-xs font-bold text-[#0F1E45] dark:text-white">
            <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
            <span>Kesiapan Sumber</span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 text-xs">
            <div className="py-2 first:pt-0 flex items-center justify-between gap-2">
              <span className="text-slate-600 dark:text-zinc-400">Foto Produk</span>
              <span
                className={`font-semibold tabular-nums ${
                  images.length > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-400 dark:text-zinc-500'
                }`}
              >
                {images.length > 0 ? `${images.length} foto` : '—'}
              </span>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="text-slate-600 dark:text-zinc-400">Tautan Produk</span>
              <span
                className={`font-semibold truncate max-w-[140px] ${
                  hasUrlText
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-400 dark:text-zinc-500'
                }`}
              >
                {hasUrlText ? detectedMarketplace?.platform || 'Siap' : '—'}
              </span>
            </div>
            <div className="py-2 last:pb-0 flex items-center justify-between gap-2">
              <span className="text-slate-600 dark:text-zinc-400">Catatan Teks</span>
              <span
                className={`font-semibold tabular-nums ${
                  hasDescText
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-400 dark:text-zinc-500'
                }`}
              >
                {hasDescText ? `${textDescription.trim().length} kar.` : '—'}
              </span>
            </div>
          </div>
        </aside>
      </div>

      {bottomSection}
      </div>

      {/* Uniform Sticky Bottom Action Bar: Always Visible at Bottom of Screen */}
      <div className={GLOBAL_THEME_SURFACES.stickyBottomBar}>
        <div className="min-w-0 flex items-center gap-2 text-xs">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isCurrentTabValid ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-zinc-600'
            }`}
            aria-hidden="true"
          />
          <span className="font-semibold text-slate-600 dark:text-zinc-300 truncate tabular-nums">
            {images.length > 0
              ? `${images.length} foto siap`
              : hasUrlText
              ? detectedMarketplace?.platform || 'Tautan siap'
              : hasDescText
              ? 'Deskripsi siap'
              : 'Tambahkan sumber'}
          </span>
        </div>

        <button
          type="submit"
          data-testid="affiliate-step1-primary-btn"
          disabled={disabled || isAnalyzing || !isCurrentTabValid}
          className="interactive-press min-h-[42px] px-4 sm:px-6 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:bg-slate-100 disabled:text-slate-400 disabled:border disabled:border-slate-200 dark:disabled:bg-zinc-800/90 dark:disabled:text-zinc-500 dark:disabled:border-zinc-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm shadow-blue-600/20 disabled:shadow-none cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{isAnalyzing ? 'Memindai...' : 'Scan & Racik Brief'}</span>
        </button>
      </div>
    </form>
  );
};

export const InputPanel = React.memo(InputPanelComponent);
