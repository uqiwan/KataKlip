/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { AppMode } from '../types/creator';

interface GlobalBackgroundProps {
  activeMode?: AppMode | null;
}

/**
 * Reusable 3-layer global background across every screen of KataKlip
 * (Mode Hub, Affiliator, Konten Kreator — Web, Mobile Web, and Android):
 * 1. Context-aware soft ambient mesh gradient (shifts gently per workspace mode)
 * 2. Subtle architectural micro dot-grid texture
 * 3. Smooth multi-layered horizon waves in light & deep-aurora dark mode
 */
export const GlobalBackground: React.FC<GlobalBackgroundProps> = ({
  activeMode = null,
}) => {
  const isAffiliate = activeMode === 'affiliate';
  const isCreator = activeMode === 'creator';

  return (
    <div
      id="global-app-background"
      data-testid="global-background"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden z-0 select-none"
    >
      {/* Layer 1A: Mode Hub Balanced Ambient Mesh (Blue Left + Violet Right) */}
      <div
        className={`absolute inset-0 transition-opacity duration-700 ${
          activeMode === null ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div
          className="absolute inset-0 dark:hidden"
          style={{
            backgroundImage: [
              'radial-gradient(62% 52% at 14% 16%, rgba(191, 219, 254, 0.55) 0%, rgba(191, 219, 254, 0) 72%)',
              'radial-gradient(58% 50% at 86% 20%, rgba(221, 214, 254, 0.55) 0%, rgba(221, 214, 254, 0) 72%)',
              'radial-gradient(70% 48% at 50% 62%, rgba(255, 255, 255, 0.65) 0%, rgba(255, 255, 255, 0) 75%)',
            ].join(', '),
          }}
        />
        <div
          className="hidden dark:block absolute inset-0"
          style={{
            backgroundImage: [
              'radial-gradient(60% 50% at 15% 15%, rgba(29, 78, 216, 0.16) 0%, rgba(29, 78, 216, 0) 72%)',
              'radial-gradient(56% 50% at 85% 22%, rgba(109, 40, 217, 0.18) 0%, rgba(109, 40, 217, 0) 72%)',
              'radial-gradient(65% 45% at 50% 88%, rgba(30, 41, 89, 0.25) 0%, rgba(15, 23, 42, 0) 75%)',
            ].join(', '),
          }}
        />
      </div>

      {/* Layer 1B: Affiliate Workspace Ambient Mesh (Crisp Sky-Blue & Cyan) */}
      <div
        className={`absolute inset-0 transition-opacity duration-700 ${
          isAffiliate ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div
          className="absolute inset-0 dark:hidden"
          style={{
            backgroundImage: [
              'radial-gradient(64% 52% at 18% 14%, rgba(186, 230, 253, 0.55) 0%, rgba(186, 230, 253, 0) 72%)',
              'radial-gradient(56% 50% at 86% 74%, rgba(191, 219, 254, 0.52) 0%, rgba(191, 219, 254, 0) 72%)',
              'radial-gradient(60% 44% at 78% 12%, rgba(224, 242, 254, 0.5) 0%, rgba(224, 242, 254, 0) 70%)',
            ].join(', '),
          }}
        />
        <div
          className="hidden dark:block absolute inset-0"
          style={{
            backgroundImage: [
              'radial-gradient(60% 50% at 18% 16%, rgba(14, 116, 144, 0.18) 0%, rgba(14, 116, 144, 0) 72%)',
              'radial-gradient(58% 48% at 84% 78%, rgba(29, 78, 216, 0.16) 0%, rgba(29, 78, 216, 0) 72%)',
            ].join(', '),
          }}
        />
      </div>

      {/* Layer 1C: Content Creator Workspace Ambient Mesh (Violet & Indigo) */}
      <div
        className={`absolute inset-0 transition-opacity duration-700 ${
          isCreator ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div
          className="absolute inset-0 dark:hidden"
          style={{
            backgroundImage: [
              'radial-gradient(64% 54% at 82% 14%, rgba(221, 214, 254, 0.58) 0%, rgba(221, 214, 254, 0) 72%)',
              'radial-gradient(58% 50% at 16% 76%, rgba(199, 210, 254, 0.5) 0%, rgba(199, 210, 254, 0) 72%)',
              'radial-gradient(56% 42% at 24% 18%, rgba(237, 233, 254, 0.45) 0%, rgba(237, 233, 254, 0) 70%)',
            ].join(', '),
          }}
        />
        <div
          className="hidden dark:block absolute inset-0"
          style={{
            backgroundImage: [
              'radial-gradient(60% 50% at 82% 16%, rgba(109, 40, 217, 0.2) 0%, rgba(109, 40, 217, 0) 72%)',
              'radial-gradient(58% 48% at 16% 78%, rgba(67, 56, 202, 0.17) 0%, rgba(67, 56, 202, 0) 72%)',
            ].join(', '),
          }}
        />
      </div>

      {/* Layer 2: Subtle Creative Studio Micro Dot-Grid Texture */}
      <div
        className="absolute inset-0 opacity-65 dark:opacity-35"
        style={{
          backgroundImage:
            'radial-gradient(rgba(100, 116, 139, 0.15) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
          maskImage:
            'radial-gradient(ellipse 88% 82% at 50% 45%, #000 55%, transparent 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 88% 82% at 50% 45%, #000 55%, transparent 100%)',
        }}
      />

      {/* Layer 3A: Top-Right Flowing Wave (starts from top=0 behind translucent header so there is no hard cut) */}
      <svg
        data-testid="global-bg-top-wave"
        className="absolute inset-x-0 top-0 w-full h-60 sm:h-72 opacity-90 dark:opacity-25 transition-opacity duration-500"
        viewBox="0 0 1440 260"
        preserveAspectRatio="none"
        fill="none"
      >
        <defs>
          <linearGradient id="gwBgTopLavenderWide" x1="1440" y1="0" x2="580" y2="230" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isAffiliate ? '#BAE6FD' : '#D7CAFF'} stopOpacity="0.46" />
            <stop offset="52%" stopColor={isAffiliate ? '#DBEAFE' : '#E5DEFF'} stopOpacity="0.24" />
            <stop offset="100%" stopColor="#F2F5FB" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="gwBgTopPurpleSilk" x1="1440" y1="12" x2="800" y2="176" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isAffiliate ? '#93C5FD' : '#C8B6FE'} stopOpacity="0.48" />
            <stop offset="55%" stopColor={isAffiliate ? '#C7DCFF' : '#DCD1FF'} stopOpacity="0.28" />
            <stop offset="100%" stopColor="#F2F5FB" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="gwBgTopLavenderEdge" x1="1440" y1="0" x2="1040" y2="120" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isAffiliate ? '#BFDBFE' : '#D4C6FF'} stopOpacity="0.38" />
            <stop offset="65%" stopColor="#EAE4FF" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#F2F5FB" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M520 0H1440V228C1305 202 1168 134 1010 110C848 86 688 42 520 0Z"
          fill="url(#gwBgTopLavenderWide)"
        />
        <path
          d="M780 0H1440V168C1320 152 1226 84 1086 62C962 42 872 18 780 0Z"
          fill="url(#gwBgTopPurpleSilk)"
        />
        <path
          d="M1000 0H1440V114C1345 104 1262 56 1172 34C1098 16 1046 6 1000 0Z"
          fill="url(#gwBgTopLavenderEdge)"
        />
      </svg>

      {/* Layer 3B: Elevated Horizon Bottom Waves (gracefully visible above & around bottom nav bar) */}
      <svg
        data-testid="global-bg-bottom-wave"
        className="absolute inset-x-0 bottom-0 w-full h-[112px] sm:h-[136px] opacity-90 dark:opacity-30 transition-opacity duration-500"
        viewBox="0 0 1440 140"
        preserveAspectRatio="none"
        fill="none"
      >
        <defs>
          <linearGradient id="gwPageBottomBlue" x1="0" y1="16" x2="1120" y2="132" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isCreator ? '#C7D2FE' : '#B6D1FF'} stopOpacity="0.62" />
            <stop offset="50%" stopColor={isCreator ? '#DDD6FE' : '#CFE1FF'} stopOpacity="0.46" />
            <stop offset="100%" stopColor="#E6DEFF" stopOpacity="0.34" />
          </linearGradient>
          <linearGradient id="gwPageBottomLavenderMist" x1="1440" y1="36" x2="180" y2="134" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isAffiliate ? '#93C5FD' : '#C8B6FE'} stopOpacity="0.68" />
            <stop offset="48%" stopColor={isAffiliate ? '#BFDBFE' : '#DCD1FF'} stopOpacity="0.52" />
            <stop offset="100%" stopColor="#EBF2FF" stopOpacity="0.28" />
          </linearGradient>
          <linearGradient id="gwPageBottomVioletRipple" x1="0" y1="112" x2="1440" y2="78" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isAffiliate ? '#CFE1FF' : '#D7DCFF'} stopOpacity="0.56" />
            <stop offset="44%" stopColor={isAffiliate ? '#A5C9FF' : '#D0BFFE'} stopOpacity="0.68" />
            <stop offset="100%" stopColor={isAffiliate ? '#93C5FD' : '#BA9FFE'} stopOpacity="0.78" />
          </linearGradient>
          <linearGradient id="gwPageBottomSilkHighlight" x1="180" y1="132" x2="1440" y2="96" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F5F3FF" stopOpacity="0.55" />
            <stop offset="55%" stopColor="#E9E2FF" stopOpacity="0.42" />
            <stop offset="100%" stopColor={isAffiliate ? '#BFDBFE' : '#D5C6FF'} stopOpacity="0.62" />
          </linearGradient>
        </defs>
        <path
          d="M0 18C230 24 440 84 740 98C1015 110 1235 74 1440 46V140H0V18Z"
          fill="url(#gwPageBottomBlue)"
        />
        <path
          d="M0 82C175 50 335 52 510 84C685 116 855 66 1045 54C1215 44 1330 78 1440 38V140H0V82Z"
          fill="url(#gwPageBottomLavenderMist)"
        />
        <path
          d="M0 112C185 88 345 128 545 104C745 80 935 126 1140 98C1285 78 1375 100 1440 74V140H0V112Z"
          fill="url(#gwPageBottomVioletRipple)"
        />
        <path
          d="M0 128C210 110 420 136 655 118C870 102 1075 130 1285 110C1365 102 1410 106 1440 96V140H0V128Z"
          fill="url(#gwPageBottomSilkHighlight)"
        />
      </svg>
    </div>
  );
};
