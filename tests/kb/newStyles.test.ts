import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { VISION_RESPONSE_SCHEMA, parseVision } from '@/lib/ai/visionSchema';
import { OPENAI_VISION_SCHEMA } from '@/lib/ai/schemas';
import { VISION_PROMPT } from '@/lib/ai/prompts';
import { matchEntries } from '@/lib/domain/matching';
import { NAMED_STYLES } from '@/lib/domain/vocabulary';
import { loadKbFromCsv } from '@/lib/kb/csvEntries';
import type { VisionResult } from '@/lib/ai/visionSchema';

const NEW = ['seersucker', 'fair-isle', 'aran', 'toile-de-jouy'];
const entries = loadKbFromCsv(path.resolve(__dirname, '../../content/kb'), 'reviewed');
const reading = (style: string, confidence: number) => parseVision({
  is_garment: true, image_quality: 'clear', garment_type: 'sweater', category: 'top', parts: {}, pattern: 'x', colors: [],
  fabric_guess: { value: 'wool', confidence: 0.9, alternatives: [] }, condition_notes: '', visible_techniques: [],
  tags: [style], named_styles: [{ style, confidence }],
}) as VisionResult;

describe.each(NEW)('new Named Style %s', (style) => {
  it('is in the vocabulary, both vision schemas and the vision prompt', () => {
    expect(NAMED_STYLES).toContain(style);
    expect(VISION_RESPONSE_SCHEMA.properties.named_styles.items.properties.style.enum).toContain(style);
    expect(VISION_RESPONSE_SCHEMA.properties.tags.items.enum).toContain(style);
    expect(OPENAI_VISION_SCHEMA.properties.named_styles.items.properties.style.enum).toContain(style);
    expect(VISION_PROMPT).toContain(style);
  });

  it('survives the vision check (in any spelling the model drifts to)', () => {
    expect(reading(style, 0.9).named_styles).toEqual([{ style, confidence: 0.9 }]);
    expect(reading(style.replace(/-/g, ' ').toUpperCase(), 0.9).named_styles[0]?.style).toBe(style);
  });

  it('history is shown at 0.8 or more, asked about at 0.5-0.79, ignored below', () => {
    const at = (c: number) => matchEntries(reading(style, c), { namedStyles: [] }, entries);
    expect(at(0.8).history.map((h) => h.namedStyle)).toEqual([style]);
    expect(at(0.79).history).toEqual([]);
    expect(at(0.79).styleQuestions).toEqual([{ style, confidence: 0.79 }]);
    expect(at(0.5).styleQuestions).toEqual([{ style, confidence: 0.5 }]);
    expect(at(0.49).styleQuestions).toEqual([]);
    expect(matchEntries(reading(style, 0.6), { namedStyles: [style] }, entries).history.map((h) => h.namedStyle)).toEqual([style]);
  });
});
