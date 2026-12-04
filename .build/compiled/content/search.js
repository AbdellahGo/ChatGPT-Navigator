"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.searchKey = searchKey;
exports.findMatches = findMatches;
exports.appendHighlighted = appendHighlighted;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const DIACRITICS = /\p{M}|\u0640/gu;
function fold(segment) {
    return segment.normalize('NFKD').toLowerCase().replace(DIACRITICS, '').replace(/ς/gu, 'σ').replace(/ß/gu, 'ss');
}
function searchKey(text) {
    return fold(text);
}
function findMatches(text, needle) {
    if (!needle)
        return [];
    const starts = [];
    const ends = [];
    const pieces = [];
    for (const { segment, index } of graphemes.segment(text)) {
        const normalized = fold(segment);
        pieces.push(normalized);
        for (let cursor = 0; cursor < normalized.length; cursor += 1) {
            starts.push(index);
            ends.push(index + segment.length);
        }
    }
    const normalized = pieces.join('');
    const matches = [];
    for (let hit = normalized.indexOf(needle); hit !== -1; hit = normalized.indexOf(needle, hit + needle.length)) {
        const start = starts[hit];
        const end = ends[hit + needle.length - 1];
        if (start === undefined || end === undefined)
            continue;
        const previous = matches.at(-1);
        if (previous && start < previous[1])
            previous[1] = end;
        else
            matches.push([start, end]);
    }
    return matches;
}
function appendHighlighted(node, text, needle) {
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
