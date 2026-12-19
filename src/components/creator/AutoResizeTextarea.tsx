/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useLayoutEffect, useRef } from 'react';

export interface AutoResizeTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'style'> {
  minHeight?: number;
  style?: React.CSSProperties;
}

/**
 * Textarea yang otomatis menyesuaikan tinggi agar seluruh teks terbaca
 * tanpa scrollbar internal, sekaligus tetap mengizinkan pengguna memendekkan
 * atau menarik tinggi kotak secara manual lewat handle resize vertikal.
 */
export const AutoResizeTextarea: React.FC<AutoResizeTextareaProps> = ({
  value,
  minHeight = 44,
  className = '',
  style,
  onPointerDown,
  onPointerUp,
  onMouseDown,
  onMouseUp,
  ...rest
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const manualHeightRef = useRef<number | null>(null);
  const preDragHeightRef = useRef<number | null>(null);
  const prevValueRef = useRef<string>(String(value ?? ''));

  const syncHeight = () => {
    const el = textareaRef.current;
    if (!el) return;

    const currentStr = String(value ?? '');
    const valueChanged = prevValueRef.current !== currentStr;
    const isFocused = typeof document !== 'undefined' && document.activeElement === el;

    // Jika nilai berubah dari luar (misalnya hasil AI/muat proyek baru), reset tinggi manual agar seluruh teks baru terlihat
    if (valueChanged && !isFocused) {
      manualHeightRef.current = null;
    }
    prevValueRef.current = currentStr;

    if (manualHeightRef.current !== null) {
      el.style.height = `${manualHeightRef.current}px`;
      el.style.overflowY = 'auto';
      return;
    }

    el.style.height = 'auto';
    const targetHeight = Math.max(minHeight, el.scrollHeight + 2);
    el.style.height = `${targetHeight}px`;
    el.style.overflowY = 'hidden';
  };

  useLayoutEffect(() => {
    syncHeight();
    // Re-check setelah font/layout selesai merender
    const rafId = window.requestAnimationFrame(syncHeight);
    return () => window.cancelAnimationFrame(rafId);
  });

  const recordDragStart = () => {
    const el = textareaRef.current;
    if (el) {
      preDragHeightRef.current = el.offsetHeight;
    }
  };

  const commitManualResizeIfChanged = () => {
    const el = textareaRef.current;
    if (!el || preDragHeightRef.current === null) return;
    const afterHeight = el.offsetHeight;
    if (Math.abs(afterHeight - preDragHeightRef.current) >= 4) {
      manualHeightRef.current = Math.max(38, afterHeight);
      el.style.overflowY = 'auto';
    }
    preDragHeightRef.current = null;
  };

  return (
    <textarea
      ref={textareaRef}
      value={value}
      onPointerDown={(e) => {
        recordDragStart();
        onPointerDown?.(e);
      }}
      onPointerUp={(e) => {
        commitManualResizeIfChanged();
        onPointerUp?.(e);
      }}
      onMouseDown={(e) => {
        recordDragStart();
        onMouseDown?.(e);
      }}
      onMouseUp={(e) => {
        commitManualResizeIfChanged();
        onMouseUp?.(e);
      }}
      style={{
        minHeight: '38px',
        resize: 'vertical',
        ...style,
      }}
      className={className}
      {...rest}
    />
  );
};
