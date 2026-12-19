import test from 'node:test';
import assert from 'node:assert/strict';
import { CREATIVE_MODE_CARDS, CREATIVE_MODE_HEADER } from './modeSelectorConfig.ts';

test('CREATIVE_MODE_HEADER defines concise high-priority headline copy without subtitle', () => {
  assert.equal(CREATIVE_MODE_HEADER.brandName, 'KataKlip');
  const fullHeadline = `${CREATIVE_MODE_HEADER.titleLine1} ${CREATIVE_MODE_HEADER.titleLine2Words.first} ${CREATIVE_MODE_HEADER.titleLine2Words.second} ${CREATIVE_MODE_HEADER.titleLine2Words.third}`;
  assert.equal(fullHeadline, 'Hari ini mau bikin konten apa?');
  assert.equal(CREATIVE_MODE_HEADER.fullTitle, 'Hari ini mau bikin konten apa?');
  assert.equal('subtitle' in CREATIVE_MODE_HEADER, false);
});

test('CREATIVE_MODE_CARDS defines Affiliate (blue) and Content Creator (purple) options with concise copy', () => {
  assert.equal(CREATIVE_MODE_CARDS.length, 2);

  const [aff, creator] = CREATIVE_MODE_CARDS;
  assert.equal(aff.id, 'affiliate');
  assert.equal(aff.accent, 'blue');
  assert.equal(aff.badgeLabel, 'Mode Affiliator');
  assert.ok(aff.description.length > 0 && aff.description.length <= 45);
  assert.equal(aff.ctaLabel, 'Masuk Studio Affiliator');
  assert.equal(aff.testId, 'mode-select-affiliate');

  assert.equal(creator.id, 'creator');
  assert.equal(creator.accent, 'purple');
  assert.equal(creator.badgeLabel, 'Content Creator');
  assert.ok(creator.description.length > 0 && creator.description.length <= 45);
  assert.equal(creator.ctaLabel, 'Masuk Studio Kreator');
  assert.equal(creator.testId, 'mode-select-creator');
});
