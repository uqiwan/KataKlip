/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  AlertTriangle,
  FileText,
  Sparkles,
  Tag,
  ShieldAlert,
  Check,
  Plus,
  X,
  ClipboardCheck,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { ProductBrief } from '../types';
import { GLOBAL_THEME_SURFACES } from '../utils/globalDesignTokens';
import {
  BriefEditorTab,
  QUICK_AUDIENCE_SUGGESTIONS,
  QUICK_CATEGORY_SUGGESTIONS,
  QUICK_RESTRICTION_SUGGESTIONS,
  addUniqueBriefPoint,
  getBriefSummaryMetrics,
  removeBriefPointAt,
  sanitizeBriefPoints,
  updateBriefPointAt,
} from '../utils/affiliateBriefHelpers';

interface ProductBriefEditorProps {
  brief: ProductBrief;
  onChange: (updatedBrief: ProductBrief) => void;
  conflicts?: string[];
  onDismissConflict?: () => void;
  warning?: string;
  onApprove?: () => void;
}

interface AutoGrowTextareaProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
  minRows?: number;
  id?: string;
}

const AutoGrowTextarea: React.FC<AutoGrowTextareaProps> = ({
  value,
  onChange,
  placeholder,
  className = '',
  minRows = 3,
  id,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const resize = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const computedLineHeight = 22;
    const minHeight = minRows * computedLineHeight + 18;
    el.style.height = `${Math.max(el.scrollHeight, minHeight)}px`;
  };

  useEffect(() => {
    resize();
  }, [value]);

  return (
    <textarea
      id={id}
      ref={textareaRef}
      value={value}
      onChange={(e) => {
        onChange(e.target.value);
        resize();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
      }}
      rows={minRows}
      placeholder={placeholder}
      className={`w-full transition-all duration-150 leading-relaxed overflow-hidden resize-none ${className}`}
    />
  );
};

interface EditablePointListProps {
  label: string;
  items: string[];
  onChange: (nextItems: string[]) => void;
  addPlaceholder: string;
  testIdPrefix: string;
}

const EditablePointList: React.FC<EditablePointListProps> = ({
  label,
  items,
  onChange,
  addPlaceholder,
  testIdPrefix,
}) => {
  const [draftPoint, setDraftPoint] = useState('');

  const handleAdd = () => {
    const next = addUniqueBriefPoint(items, draftPoint);
    if (next !== items) {
      onChange(next);
    }
    setDraftPoint('');
  };

  const filledCount = sanitizeBriefPoints(items).length;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-zinc-100">
          {label}
        </span>
        <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
          {filledCount} poin
        </span>
      </div>

      {items.length > 0 && (
        <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 rounded-xl border border-slate-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 overflow-hidden">
          {items.map((item, idx) => (
            <div key={`${testIdPrefix}-${idx}`} className="flex items-center gap-2 pl-3 pr-1.5 py-1">
              <span className="text-[11px] font-semibold text-slate-400 dark:text-zinc-500 tabular-nums shrink-0 w-5">
                {String(idx + 1).padStart(2, '0')}
              </span>
              <input
                type="text"
                value={item}
                onChange={(e) => onChange(updateBriefPointAt(items, idx, e.target.value))}
                onKeyDown={(e) => e.stopPropagation()}
                aria-label={`${label} ke-${idx + 1}`}
                className="flex-1 min-w-0 h-9 bg-transparent text-xs sm:text-sm text-[#0F1E45] dark:text-white focus:outline-none placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={() => onChange(removeBriefPointAt(items, idx))}
                aria-label={`Hapus ${label} ke-${idx + 1}`}
                title="Hapus poin"
                className="interactive-btn w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2">
        <input
          type="text"
          value={draftPoint}
          onChange={(e) => setDraftPoint(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder={addPlaceholder}
          className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-200/90 dark:border-zinc-700/80 bg-white dark:bg-zinc-900/80 text-xs sm:text-sm text-[#0F1E45] dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 placeholder:text-slate-400 transition-colors"
        />
        <button
          type="button"
          onClick={handleAdd}
          disabled={!draftPoint.trim()}
          className={`interactive-btn h-10 px-3 rounded-xl ${GLOBAL_THEME_SURFACES.secondaryBtn} text-blue-700 dark:text-sky-300 text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Tambah</span>
        </button>
      </div>
    </div>
  );
};

const ProductBriefEditorComponent: React.FC<ProductBriefEditorProps> = ({
  brief,
  onChange,
  conflicts = [],
  onDismissConflict,
  warning,
  onApprove,
}) => {
  const [activeTab, setActiveTab] = useState<BriefEditorTab>('identity');
  const [showCategorySuggestions, setShowCategorySuggestions] = useState<boolean>(false);

  const [name, setName] = useState<string>(brief.name || '');
  const [category, setCategory] = useState<string>(brief.category || '');
  const [description, setDescription] = useState<string>(brief.description || '');
  const [featuresList, setFeaturesList] = useState<string[]>(
    sanitizeBriefPoints(brief.features || [])
  );
  const [benefitsList, setBenefitsList] = useState<string[]>(
    sanitizeBriefPoints(brief.benefits || [])
  );
  const [audience, setAudience] = useState<string>(brief.audience || '');
  const [painPointsList, setPainPointsList] = useState<string[]>(
    sanitizeBriefPoints(brief.painPoints || [])
  );
  const [currentPrice, setCurrentPrice] = useState<string>(brief.currentPrice || '');
  const [referencePrice, setReferencePrice] = useState<string>(brief.referencePrice || '');
  const [promoDetails, setPromoDetails] = useState<string>(brief.promoDetails || '');
  const [stockOrDeadline, setStockOrDeadline] = useState<string>(brief.stockOrDeadline || '');
  const [restrictionsList, setRestrictionsList] = useState<string[]>(
    sanitizeBriefPoints(brief.restrictions || [])
  );

  const syncSignatureRef = useRef<string>('');

  const computeBriefSignature = (b: ProductBrief) => {
    return [
      b.name || '',
      b.category || '',
      b.description || '',
      (b.features || []).join('\n'),
      (b.benefits || []).join('\n'),
      b.audience || '',
      (b.painPoints || []).join('\n'),
      b.currentPrice || '',
      b.referencePrice || '',
      b.promoDetails || '',
      b.stockOrDeadline || '',
      (b.restrictions || []).join('\n'),
    ].join('###');
  };

  useEffect(() => {
    const incomingSignature = computeBriefSignature(brief);
    if (incomingSignature !== syncSignatureRef.current) {
      syncSignatureRef.current = incomingSignature;
      setName(brief.name || '');
      setCategory(brief.category || '');
      setDescription(brief.description || '');
      setFeaturesList(sanitizeBriefPoints(brief.features || []));
      setBenefitsList(sanitizeBriefPoints(brief.benefits || []));
      setAudience(brief.audience || '');
      setPainPointsList(sanitizeBriefPoints(brief.painPoints || []));
      setCurrentPrice(brief.currentPrice || '');
      setReferencePrice(brief.referencePrice || '');
      setPromoDetails(brief.promoDetails || '');
      setStockOrDeadline(brief.stockOrDeadline || '');
      setRestrictionsList(sanitizeBriefPoints(brief.restrictions || []));
    }
  }, [brief]);

  const handleUpdate = (updatedFields: Partial<ProductBrief>) => {
    const newBrief: ProductBrief = {
      ...brief,
      ...updatedFields,
    };
    syncSignatureRef.current = computeBriefSignature(newBrief);
    onChange(newBrief);
  };

  const liveBriefSnapshot: ProductBrief = useMemo(
    () => ({
      ...brief,
      name,
      category,
      description,
      features: sanitizeBriefPoints(featuresList),
      benefits: sanitizeBriefPoints(benefitsList),
      audience,
      painPoints: sanitizeBriefPoints(painPointsList),
      currentPrice,
      referencePrice,
      promoDetails,
      stockOrDeadline,
      restrictions: sanitizeBriefPoints(restrictionsList),
    }),
    [
      brief,
      name,
      category,
      description,
      featuresList,
      benefitsList,
      audience,
      painPointsList,
      currentPrice,
      referencePrice,
      promoDetails,
      stockOrDeadline,
      restrictionsList,
    ]
  );

  const summary = useMemo(() => getBriefSummaryMetrics(liveBriefSnapshot), [liveBriefSnapshot]);

  const fieldCls =
    'rounded-xl border border-slate-200/90 dark:border-zinc-700/80 bg-white dark:bg-zinc-900/80 text-[#0F1E45] dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors';

  const sellingPointsCount = summary.featureCount + summary.benefitCount;
  const hasPromoOrRestriction = summary.hasPricing || summary.restrictionCount > 0;

  const tabItems = [
    {
      id: 'identity' as const,
      label: 'Info Produk',
      line1: 'Info',
      line2: 'Produk',
      Icon: FileText,
      isComplete: summary.hasName,
      count: 0,
    },
    {
      id: 'selling' as const,
      label: 'Jualan & Audiens',
      line1: 'Jualan &',
      line2: 'Audiens',
      Icon: Sparkles,
      isComplete: sellingPointsCount > 0 || summary.hasAudience,
      count: sellingPointsCount,
    },
    {
      id: 'promo' as const,
      label: 'Promo & Batasan',
      line1: 'Promo &',
      line2: 'Batasan',
      Icon: Tag,
      isComplete: hasPromoOrRestriction,
      count: 0,
    },
  ];

  return (
    <div className="w-full max-w-5xl mx-auto flex-1 flex flex-col gap-3.5">
      <div className="space-y-3 sm:space-y-4">

      {/* Warning & Conflicts Alerts */}
      {warning && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 text-amber-900 dark:text-amber-200 text-xs sm:text-sm flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>{warning}</span>
        </div>
      )}

      {brief.activeSourceMode === 'mixed' && conflicts && conflicts.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50/85 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/50 text-xs sm:text-sm space-y-2">
          <div className="flex items-start justify-between gap-2 text-amber-900 dark:text-amber-200 font-bold">
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Perbedaan Klaim Antar-Sumber</span>
            </span>
            {onDismissConflict && (
              <button
                type="button"
                onClick={onDismissConflict}
                className="text-xs font-semibold text-amber-800 dark:text-amber-300 hover:underline shrink-0 cursor-pointer"
              >
                Abaikan
              </button>
            )}
          </div>
          <ul className="list-disc list-inside space-y-1 text-slate-700 dark:text-zinc-300 text-xs">
            {conflicts.map((c: any, i: number) => {
              const text =
                typeof c === 'string'
                  ? c
                  : typeof c === 'object' && c !== null
                  ? c.field && c.detail
                    ? `${c.field}: ${c.detail}`
                    : c.detail || c.conflict || c.description || c.message || JSON.stringify(c)
                  : String(c);
              return <li key={i}>{text}</li>;
            })}
          </ul>
        </div>
      )}

      {/* Page 5-Style Segmented 3-Tab Switcher (2-line readable labels, no truncation) */}
      <div
        role="tablist"
        aria-label="Bagian brief produk"
        className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800 select-none w-full"
      >
        {tabItems.map(({ id, label, line1, line2, Icon, isComplete, count }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              role="tab"
              aria-selected={active}
              aria-label={label}
              type="button"
              data-testid={`affiliate-brief-tab-${id}`}
              onClick={() => setActiveTab(id)}
              className={`interactive-btn flex items-center justify-center gap-1.5 py-1.5 px-1.5 sm:px-3 min-h-[44px] rounded-lg cursor-pointer transition-all min-w-0 text-[11px] sm:text-xs font-bold ${
                active
                  ? 'bg-white dark:bg-[#141A29] text-[#0F1E45] dark:text-white shadow-xs ring-1 ring-blue-300/80 dark:ring-sky-700/80'
                  : 'text-slate-700 dark:text-zinc-200 hover:bg-white/70 dark:hover:bg-zinc-800/70'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 shrink-0 hidden sm:block ${
                  active ? 'text-blue-600 dark:text-sky-400' : 'text-slate-500 dark:text-zinc-400'
                }`}
              />
              <span className="flex flex-col items-center justify-center text-center leading-[1.18] tracking-tight">
                <span>{line1}</span>
                <span>{line2}</span>
              </span>
              {count > 0 ? (
                <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums leading-none shrink-0">
                  ({count})
                </span>
              ) : (
                isComplete && (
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Main 3-Tab Editor Card */}
        <div className={`lg:col-span-8 ${GLOBAL_THEME_SURFACES.card} p-4 sm:p-6 space-y-4`}>

          {/* TAB 1: Info Produk */}
          {activeTab === 'identity' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="brief-product-name"
                  className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-zinc-100 block"
                >
                  Nama Produk *
                </label>
                <input
                  id="brief-product-name"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setName(val);
                    handleUpdate({ name: val });
                  }}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="Contoh: Celana Panjang Jumbo untuk Pria dari Riliza"
                  className={`w-full h-11 px-3.5 text-sm sm:text-base font-medium ${fieldCls}`}
                />
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="brief-product-category"
                  className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-zinc-100 block"
                >
                  Kategori Produk
                </label>
                <div className="relative flex items-center">
                  <input
                    id="brief-product-category"
                    type="text"
                    value={category}
                    onClick={() => setShowCategorySuggestions(true)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCategory(val);
                      handleUpdate({ category: val });
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                    placeholder="Misal: Elektronik, Skincare, Fashion, Rumah Tangga"
                    className={`w-full h-11 pl-3.5 pr-10 text-sm ${fieldCls}`}
                  />
                  <button
                    type="button"
                    data-testid="brief-toggle-category-presets"
                    aria-expanded={showCategorySuggestions}
                    aria-label={showCategorySuggestions ? 'Tutup pilihan kategori' : 'Ubah kategori produk'}
                    title={showCategorySuggestions ? 'Tutup pilihan' : 'Ubah kategori'}
                    onClick={() => setShowCategorySuggestions((prev) => !prev)}
                    className="interactive-btn absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-blue-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
                  >
                    {showCategorySuggestions ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {showCategorySuggestions && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5 animate-in fade-in duration-150">
                    {QUICK_CATEGORY_SUGGESTIONS.map((cat) => {
                      const isSelected = category.trim().toLowerCase() === cat.toLowerCase();
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setCategory(cat);
                            handleUpdate({ category: cat });
                            setShowCategorySuggestions(false);
                          }}
                          className={`interactive-btn h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-blue-600/15 border border-blue-500/45 text-blue-700 dark:text-sky-300'
                              : GLOBAL_THEME_SURFACES.mutedBtn
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="brief-product-description"
                  className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-zinc-100 block"
                >
                  Ringkasan Deskripsi Produk
                </label>
                <AutoGrowTextarea
                  id="brief-product-description"
                  minRows={3}
                  value={description}
                  onChange={(val) => {
                    setDescription(val);
                    handleUpdate({ description: val });
                  }}
                  placeholder="Jelaskan kegunaan dan daya tarik utama produk secara singkat..."
                  className={`px-3.5 py-2.5 text-sm ${fieldCls}`}
                />
              </div>
            </div>
          )}

          {/* TAB 2: Jualan & Audiens */}
          {activeTab === 'selling' && (
            <div className="divide-y divide-slate-100 dark:divide-zinc-800/90">
              <div className="pb-4">
                <EditablePointList
                  label="Fitur Unggulan Produk"
                  items={featuresList}
                  onChange={(next) => {
                    setFeaturesList(next);
                    handleUpdate({ features: sanitizeBriefPoints(next) });
                  }}
                  addPlaceholder="+ Tambah fitur produk..."
                  testIdPrefix="brief-feature"
                />
              </div>

              <div className="py-4">
                <EditablePointList
                  label="Manfaat untuk Pembeli"
                  items={benefitsList}
                  onChange={(next) => {
                    setBenefitsList(next);
                    handleUpdate({ benefits: sanitizeBriefPoints(next) });
                  }}
                  addPlaceholder="+ Tambah manfaat pembeli..."
                  testIdPrefix="brief-benefit"
                />
              </div>

              <div className="py-4 space-y-2">
                <label
                  htmlFor="brief-product-audience"
                  className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-zinc-100 block"
                >
                  Target Pembeli
                </label>
                <input
                  id="brief-product-audience"
                  type="text"
                  value={audience}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAudience(val);
                    handleUpdate({ audience: val });
                  }}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="Contoh: Mahasiswa kost & pekerja WFH"
                  className={`w-full h-11 px-3.5 text-sm ${fieldCls}`}
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  {QUICK_AUDIENCE_SUGGESTIONS.map((aud) => {
                    const isSelected = audience.trim().toLowerCase() === aud.toLowerCase();
                    return (
                      <button
                        key={aud}
                        type="button"
                        onClick={() => {
                          setAudience(aud);
                          handleUpdate({ audience: aud });
                        }}
                        className={`interactive-btn h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-blue-600/15 border border-blue-500/45 text-blue-700 dark:text-sky-300'
                            : GLOBAL_THEME_SURFACES.mutedBtn
                        }`}
                      >
                        {aud}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4">
                <EditablePointList
                  label="Masalah yang Diselesaikan"
                  items={painPointsList}
                  onChange={(next) => {
                    setPainPointsList(next);
                    handleUpdate({ painPoints: sanitizeBriefPoints(next) });
                  }}
                  addPlaceholder="+ Tambah keluhan pembeli..."
                  testIdPrefix="brief-painpoint"
                />
              </div>
            </div>
          )}

          {/* TAB 3: Promo & Batasan (Zero Nested Accordions) */}
          {activeTab === 'promo' && (
            <div className="divide-y divide-slate-100 dark:divide-zinc-800/90">
              <div className="pb-4 space-y-3">
                <p className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-zinc-100">
                  Harga &amp; Promo Resmi (Opsional)
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="brief-current-price"
                      className="text-xs font-semibold text-slate-600 dark:text-zinc-300 block"
                    >
                      Harga Promo Saat Ini
                    </label>
                    <input
                      id="brief-current-price"
                      type="text"
                      value={currentPrice}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCurrentPrice(val);
                        handleUpdate({ currentPrice: val });
                      }}
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder="Contoh: Rp49.000"
                      className={`w-full h-11 px-3.5 text-sm ${fieldCls}`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="brief-reference-price"
                      className="text-xs font-semibold text-slate-600 dark:text-zinc-300 block"
                    >
                      Harga Normal (Coret)
                    </label>
                    <input
                      id="brief-reference-price"
                      type="text"
                      value={referencePrice}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReferencePrice(val);
                        handleUpdate({ referencePrice: val });
                      }}
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder="Contoh: Rp99.000"
                      className={`w-full h-11 px-3.5 text-sm ${fieldCls}`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="brief-promo-details"
                      className="text-xs font-semibold text-slate-600 dark:text-zinc-300 block"
                    >
                      Voucher / Bonus Tambahan
                    </label>
                    <input
                      id="brief-promo-details"
                      type="text"
                      value={promoDetails}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPromoDetails(val);
                        handleUpdate({ promoDetails: val });
                      }}
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder="Contoh: Diskon 50% + Gratis Ongkir"
                      className={`w-full h-11 px-3.5 text-sm ${fieldCls}`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="brief-stock-deadline"
                      className="text-xs font-semibold text-slate-600 dark:text-zinc-300 block"
                    >
                      Stok / Batas Waktu Promo
                    </label>
                    <input
                      id="brief-stock-deadline"
                      type="text"
                      value={stockOrDeadline}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStockOrDeadline(val);
                        handleUpdate({ stockOrDeadline: val });
                      }}
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder="Contoh: Flash sale sampai pukul 24.00"
                      className={`w-full h-11 px-3.5 text-sm ${fieldCls}`}
                    />
                  </div>
                </div>
              </div>

              <div className="pt-4 space-y-3">
                <div className="flex items-center gap-1.5 text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-zinc-100">
                  <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>Batasan &amp; Pantangan Klaim (Opsional)</span>
                </div>

                <EditablePointList
                  label="Kata / Klaim yang Dihindari"
                  items={restrictionsList}
                  onChange={(next) => {
                    setRestrictionsList(next);
                    handleUpdate({ restrictions: sanitizeBriefPoints(next) });
                  }}
                  addPlaceholder="+ Tambah pantangan klaim..."
                  testIdPrefix="brief-restriction"
                />

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {QUICK_RESTRICTION_SUGGESTIONS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        const next = addUniqueBriefPoint(restrictionsList, item);
                        if (next !== restrictionsList) {
                          setRestrictionsList(next);
                          handleUpdate({ restrictions: sanitizeBriefPoints(next) });
                        }
                      }}
                      className={`interactive-btn h-7 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.mutedBtn} hover:text-rose-700 dark:hover:text-rose-300 text-[11px] font-semibold cursor-pointer`}
                    >
                      + {item}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Column (Desktop Live Summary Card) */}
        <aside
          aria-label="Ringkasan brief siap pakai"
          className={`hidden lg:block lg:col-span-4 lg:sticky lg:top-20 ${GLOBAL_THEME_SURFACES.card} p-4 sm:p-5 space-y-3`}
        >
          <div className="flex items-center gap-2 text-xs font-bold text-[#0F1E45] dark:text-white">
            <ClipboardCheck className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
            <span>Ringkasan Brief Produk</span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 text-xs">
            <div className="py-2 first:pt-0 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-zinc-400">Produk</span>
              <span className="font-bold text-[#0F1E45] dark:text-white truncate max-w-[160px]">
                {name.trim() || 'Belum diisi'}
              </span>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-zinc-400">Kategori</span>
              <span className="font-semibold text-slate-700 dark:text-zinc-300 truncate max-w-[150px]">
                {category.trim() || 'Opsional'}
              </span>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-zinc-400">Fitur &amp; Manfaat</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {summary.featureCount} fitur · {summary.benefitCount} manfaat
              </span>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-zinc-400">Promo Resmi</span>
              <span
                className={`font-semibold ${
                  summary.hasPricing
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-400 dark:text-zinc-500'
                }`}
              >
                {summary.hasPricing ? 'Terisi' : 'Opsional'}
              </span>
            </div>
            <div className="py-2 last:pb-0 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-zinc-400">Pantangan Klaim</span>
              <span
                className={`font-semibold tabular-nums ${
                  summary.restrictionCount > 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-slate-400 dark:text-zinc-500'
                }`}
              >
                {summary.restrictionCount > 0 ? `${summary.restrictionCount} poin` : 'Belum ada'}
              </span>
            </div>
          </div>
        </aside>
      </div>
      </div>

      {/* Uniform Sticky Bottom Action Bar: Always Visible While Scrolling */}
      {onApprove && (
        <div className={GLOBAL_THEME_SURFACES.stickyBottomBar}>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-[#0F1E45] dark:text-white truncate">
              {name.trim() || 'Lengkapi Nama Produk'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate tabular-nums">
              {category.trim() ? `${category.trim()} · ` : ''}
              {summary.featureCount} fitur · {summary.benefitCount} manfaat
            </div>
          </div>

          <button
            type="button"
            data-testid="affiliate-step2-primary-btn"
            onClick={onApprove}
            disabled={!summary.hasName}
            className="interactive-press min-h-[42px] px-4 sm:px-6 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:bg-slate-100 disabled:text-slate-400 disabled:border disabled:border-slate-200 dark:disabled:bg-zinc-800/90 dark:disabled:text-zinc-500 dark:disabled:border-zinc-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm shadow-blue-600/20 disabled:shadow-none cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <span>Lanjut Atur Skrip</span>
            <Sparkles className="w-4 h-4 shrink-0" />
          </button>
        </div>
      )}
    </div>
  );
};

export const ProductBriefEditor = React.memo(ProductBriefEditorComponent);
