const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const DIACRITICS = /\p{M}|\u0640/gu;
export type Match = [start: number, end: number];

function fold(segment: string): string {
  return segment.normalize('NFKD').toLowerCase().replace(DIACRITICS, '').replace(/ς/gu, 'σ').replace(/ß/gu, 'ss');
}

export function searchKey(text: string): string {
  return fold(text);
}

export function findMatches(text: string, needle: string): Match[] {
  if (!needle) return [];
  const starts: number[] = [];
  const ends: number[] = [];
  const pieces: string[] = [];
  for (const { segment, index } of graphemes.segment(text)) {
    const normalized = fold(segment);
    pieces.push(normalized);
    for (let cursor = 0; cursor < normalized.length; cursor += 1) {
      starts.push(index);
      ends.push(index + segment.length);
    }
  }
  const normalized = pieces.join('');
  const matches: Match[] = [];
  for (let hit = normalized.indexOf(needle); hit !== -1; hit = normalized.indexOf(needle, hit + needle.length)) {
    const start = starts[hit];
    const end = ends[hit + needle.length - 1];
    if (start === undefined || end === undefined) continue;
    const previous = matches.at(-1);
    if (previous && start < previous[1]) previous[1] = end;
    else matches.push([start, end]);
  }
  return matches;
}

export function appendHighlighted(node: HTMLElement, text: string, needle: string): void {
  let from = 0;
  for (const [start, end] of findMatches(text, needle)) {
    node.append(text.slice(from, start));
    const mark = node.ownerDocument.createElement('mark');
    mark.textContent = text.slice(start, end);
    node.append(mark);
    from = end;
  }
  node.append(text.slice(from));
}

