import { describe, expect, it } from 'vitest';
import { atMost, blend, contrastRatio, parseColor, parseLength, parseOpacity, toPercent, toPixels, WHITE } from '../../src/css/values.js';

const color = (value: string) => {
  const parsed = parseColor(value);
  if (!parsed) throw new Error(`unparseable colour ${value}`);
  return parsed;
};

describe('parseColor', () => {
  it.each([
    ['#fff', { r: 255, g: 255, b: 255, a: 1 }],
    ['#FFFFFF', { r: 255, g: 255, b: 255, a: 1 }],
    ['#0008', { r: 0, g: 0, b: 0, a: 136 / 255 }],
    ['#11223300', { r: 17, g: 34, b: 51, a: 0 }],
    ['rgb(255, 0, 0)', { r: 255, g: 0, b: 0, a: 1 }],
    ['rgba(0,0,0,0.5)', { r: 0, g: 0, b: 0, a: 0.5 }],
    ['rgb(0 128 255 / 50%)', { r: 0, g: 128, b: 255, a: 0.5 }],
    ['rgb(100%, 0%, 0%)', { r: 255, g: 0, b: 0, a: 1 }],
    ['transparent', { r: 0, g: 0, b: 0, a: 0 }],
    ['orange', { r: 255, g: 165, b: 0, a: 1 }],
    ['grey', { r: 128, g: 128, b: 128, a: 1 }],
  ])('parses %s', (value, expected) => {
    expect(parseColor(value)).toEqual(expected);
  });

  it.each(['hsl(0, 0%, 100%)', 'var(--fg)', 'currentcolor', '#ggg', '#12345', 'rgb(1, 2)', 'rebeccapurple', 'constructor', ''])(
    'treats %j as unknown',
    (value) => {
      expect(parseColor(value)).toBeNull();
    },
  );
});

describe('contrastRatio', () => {
  it('is 21 for black on white', () => {
    expect(contrastRatio(color('#000'), color('#fff'))).toBeCloseTo(21, 10);
  });

  it('is about 4.48 for #777 on white', () => {
    expect(contrastRatio(color('#777'), color('#fff'))).toBeCloseTo(4.48, 2);
  });

  it('is 1 for identical colours and symmetric in its arguments', () => {
    expect(contrastRatio(color('#369'), color('#369'))).toBe(1);
    expect(contrastRatio(color('#fff'), color('#777'))).toBe(contrastRatio(color('#777'), color('#fff')));
  });

  it('puts #fefefe on white below the 1.1 threshold and #ccc above it', () => {
    expect(contrastRatio(color('#fefefe'), WHITE)).toBeLessThan(1.1);
    expect(contrastRatio(color('#ccc'), WHITE)).toBeGreaterThan(1.1);
  });
});

describe('blend', () => {
  it('composites a translucent colour over an opaque backdrop', () => {
    expect(blend(color('rgba(0,0,0,0.5)'), WHITE)).toEqual({ r: 127.5, g: 127.5, b: 127.5, a: 1 });
  });
});

describe('parseLength', () => {
  it('parses a number with a unit and a unitless zero', () => {
    expect(parseLength('-9999px')).toEqual({ value: -9999, unit: 'px' });
    expect(parseLength('.5em')).toEqual({ value: 0.5, unit: 'em' });
    expect(parseLength('0')).toEqual({ value: 0, unit: 'px' });
  });

  it('rejects unitless numbers other than zero, keywords and functions', () => {
    expect(parseLength('12')).toBeNull();
    expect(parseLength('auto')).toBeNull();
    expect(parseLength('calc(1px - 100%)')).toBeNull();
    expect(parseLength('var(--x)')).toBeNull();
    expect(parseLength(undefined)).toBeNull();
  });

  it('converts font-relative units at 16px and points at 4/3 px, and keeps percentages apart', () => {
    expect(toPixels({ value: 2, unit: 'em' })).toBe(32);
    expect(toPixels({ value: 1, unit: 'rem' })).toBe(16);
    expect(toPixels({ value: 9, unit: 'pt' })).toBe(12);
    expect(toPixels({ value: 50, unit: '%' })).toBeNull();
    expect(toPercent({ value: -100, unit: 'vw' })).toBe(-100);
    expect(toPercent({ value: 5, unit: 'px' })).toBeNull();
  });

  it('compares against a pixel limit or a percent limit depending on the unit', () => {
    expect(atMost('-9999px', -500, -100)).toBe(true);
    expect(atMost('-999em', -500, -100)).toBe(true);
    expect(atMost('-100%', -500, -100)).toBe(true);
    expect(atMost('-1em', -500, -100)).toBe(false);
    expect(atMost('-50%', -500, -100)).toBe(false);
    expect(atMost('auto', -500, -100)).toBe(false);
  });
});

describe('parseOpacity', () => {
  it('accepts numbers and percentages', () => {
    expect(parseOpacity('0')).toBe(0);
    expect(parseOpacity('.5')).toBe(0.5);
    expect(parseOpacity('1%')).toBe(0.01);
    expect(parseOpacity('var(--o)')).toBeNull();
  });
});
