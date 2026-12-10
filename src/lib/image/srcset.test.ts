import { describe, expect, it } from 'vitest';
import { parseSrcset, pickLargestSource, type ImageElementInfo } from './srcset';

describe('parseSrcset', () => {
  it('parses width and density descriptors', () => {
    expect(parseSrcset('a.jpg 320w, b.jpg 640w,c.jpg 1280w')).toEqual([
      { url: 'a.jpg', w: 320 },
      { url: 'b.jpg', w: 640 },
      { url: 'c.jpg', w: 1280 },
    ]);
    expect(parseSrcset('a.jpg, b.jpg 2x, c.jpg 1.5x')).toEqual([
      { url: 'a.jpg', x: 1 },
      { url: 'b.jpg', x: 2 },
      { url: 'c.jpg', x: 1.5 },
    ]);
  });

  it('keeps commas inside URLs and handles odd whitespace', () => {
    expect(parseSrcset('  /img/a,b.jpg 100w ,\n /img/c.jpg\t200w  ')).toEqual([
      { url: '/img/a,b.jpg', w: 100 },
      { url: '/img/c.jpg', w: 200 },
    ]);
    expect(parseSrcset('https://cdn.example/x.jpg?w=1,2 2x')).toEqual([
      { url: 'https://cdn.example/x.jpg?w=1,2', x: 2 },
    ]);
  });

  it('handles data: URLs and a trailing comma after a URL', () => {
    expect(parseSrcset('data:image/png;base64,AAAA 1x, b.png,, c.png 3x')).toEqual([
      { url: 'data:image/png;base64,AAAA', x: 1 },
      { url: 'b.png', x: 1 },
      { url: 'c.png', x: 3 },
    ]);
  });

  it('ignores the height descriptor and invalid values', () => {
    expect(parseSrcset('a.jpg 100w 50h, b.jpg 0w, c.jpg foo')).toEqual([
      { url: 'a.jpg', w: 100 },
      { url: 'b.jpg', x: 1 },
      { url: 'c.jpg', x: 1 },
    ]);
  });

  it('returns nothing for an empty attribute', () => {
    expect(parseSrcset('')).toEqual([]);
    expect(parseSrcset(' , ')).toEqual([]);
  });
});

const base: ImageElementInfo = {
  baseUrl: 'https://site.example/gallery/page.html',
  src: 'https://site.example/gallery/small.jpg',
  currentSrc: 'https://site.example/gallery/small.jpg',
  srcsets: [],
  naturalWidth: 320,
};

describe('pickLargestSource', () => {
  it('uses currentSrc without a srcset', () => {
    expect(pickLargestSource(base)).toBe(base.currentSrc);
  });

  it('picks the widest w candidate, resolved against the base URL', () => {
    const info = { ...base, srcsets: ['small.jpg 320w, /big.jpg 2000w, medium.jpg 800w'] };
    expect(pickLargestSource(info)).toBe('https://site.example/big.jpg');
  });

  it('keeps currentSrc when it is already at least as wide as every candidate', () => {
    expect(pickLargestSource({ ...base, naturalWidth: 3000, srcsets: ['big.jpg 2000w'] })).toBe(
      base.currentSrc,
    );
  });

  it('picks the densest x candidate', () => {
    const info = { ...base, srcsets: ['small.jpg, large.jpg 3x, med.jpg 2x'] };
    expect(pickLargestSource(info)).toBe('https://site.example/gallery/large.jpg');
  });

  it('considers <picture> sources together with the img srcset', () => {
    const info = { ...base, srcsets: ['a.jpg 400w', 'https://cdn.example/b.webp 1600w'] };
    expect(pickLargestSource(info)).toBe('https://cdn.example/b.webp');
  });

  it('falls back to src, and to undefined when nothing is known', () => {
    expect(pickLargestSource({ ...base, currentSrc: '' })).toBe(base.src);
    expect(pickLargestSource({ ...base, currentSrc: '', src: '' })).toBeUndefined();
  });
});
