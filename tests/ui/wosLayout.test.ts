import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// Owner's screenshot (2026-12-01, desktop): a long skirt ran past its place on the figure and its thumbnail spilled out
// of its square, and the figure sat small at the bottom of a tall stage. A max-height in % does not hold inside a grid
// cell, so pictures fill their box with object-fit instead, thumbnails clip, and a look is sized from the stage height.
const rule = (css: string, selector: string) => {
  const i = css.indexOf(`${selector} {`);
  return i < 0 ? '' : css.slice(i, css.indexOf('}', i));
};

describe('WOS layout', () => {
  const figure = readFileSync('components/modelFigure.module.css', 'utf8');
  const looks = readFileSync('components/looks.module.css', 'utf8');

  it('a piece on the figure fits inside its box', () => {
    const img = rule(figure, '.layer img');
    expect(img).toMatch(/width:\s*100%/);
    expect(img).toMatch(/height:\s*100%/);
    expect(img).toMatch(/object-fit:\s*contain/);
    expect(img).not.toMatch(/max-height/);
  });

  // Seen live (2026-12-01): a 2400 px skirt photo still ran over the shoes. In a grid the picture's height: 100% is
  // measured against a track that grows to the photo's own height, so the piece's box is a block.
  it('a piece box is a block, not a grid (a large photo must not size its track)', () => {
    expect(rule(figure, '.layer')).toMatch(/display:\s*block/);
    expect(rule(figure, '.layer')).not.toMatch(/display:\s*grid/);
  });

  it('a side-list thumbnail fits inside its square, which clips', () => {
    expect(rule(looks, '.thumb')).toMatch(/overflow:\s*hidden/);
    const img = rule(looks, '.thumb img');
    expect(img).toMatch(/width:\s*100%/);
    expect(img).toMatch(/height:\s*100%/);
    expect(img).toMatch(/object-fit:\s*contain/);
  });

  it('a look is sized from the stage height (1:2), not a fixed 340px', () => {
    const body = rule(looks, '.body');
    expect(body).toMatch(/height:\s*\d+%/);
    expect(body).toMatch(/aspect-ratio:\s*1\s*\/\s*2/);
    expect(body).not.toMatch(/height:\s*340px/);
  });
});
