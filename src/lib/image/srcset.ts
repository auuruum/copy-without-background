export interface SrcsetCandidate {
  url: string;
  /** Width descriptor (`640w`). */
  w?: number;
  /** Density descriptor (`2x`); 1 when the candidate has no descriptor. */
  x?: number;
}

const isSpace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';

/** Parses a `srcset` attribute value (HTML "parse a srcset attribute", without the error cases). */
export function parseSrcset(value: string): SrcsetCandidate[] {
  const out: SrcsetCandidate[] = [];
  let i = 0;
  const n = value.length;
  while (i < n) {
    while (i < n && (isSpace(value[i]) || value[i] === ',')) i++;
    if (i >= n) break;
    let start = i;
    while (i < n && !isSpace(value[i])) i++;
    let url = value.slice(start, i);
    let descriptors = '';
    if (url.endsWith(',')) {
      url = url.replace(/,+$/, '');
    } else {
      start = i;
      let depth = 0;
      while (i < n) {
        const c = value[i];
        if (c === '(') depth++;
        else if (c === ')') depth = Math.max(0, depth - 1);
        else if (c === ',' && depth === 0) break;
        i++;
      }
      descriptors = value.slice(start, i).trim();
      i++;
    }
    if (!url) continue;
    const candidate: SrcsetCandidate = { url };
    for (const d of descriptors.split(/\s+/).filter(Boolean)) {
      const num = Number.parseFloat(d.slice(0, -1));
      if (d.endsWith('w') && num > 0) candidate.w = num;
      else if (d.endsWith('x') && num > 0) candidate.x = num;
    }
    if (candidate.w === undefined && candidate.x === undefined) candidate.x = 1;
    out.push(candidate);
  }
  return out;
}

export interface ImageElementInfo {
  baseUrl: string;
  src: string;
  currentSrc: string;
  /** The `<img>` srcset plus srcsets of `<picture><source>` siblings whose media matches. */
  srcsets: string[];
  /** Intrinsic width of what the browser currently shows (0 if unknown). */
  naturalWidth: number;
}

function absolute(url: string, base: string): string | undefined {
  try {
    return new URL(url, base).href;
  } catch {
    return undefined;
  }
}

/**
 * Picks the largest version the element offers: the biggest `w` candidate (if it's wider than
 * what's displayed), else the biggest `x` candidate, else `currentSrc`/`src`.
 */
export function pickLargestSource(info: ImageElementInfo): string | undefined {
  const current = info.currentSrc || info.src || undefined;
  const candidates = info.srcsets.flatMap(parseSrcset);
  const byWidth = candidates.filter((c) => c.w !== undefined).toSorted((a, b) => b.w! - a.w!);
  const widest = byWidth[0];
  if (widest && widest.w! > info.naturalWidth) return absolute(widest.url, info.baseUrl) ?? current;
  if (!widest) {
    const densest = candidates.filter((c) => c.x !== undefined).toSorted((a, b) => b.x! - a.x!)[0];
    if (densest && densest.x! > 1) return absolute(densest.url, info.baseUrl) ?? current;
  }
  return current;
}
