'use strict';

(() => {
  const snippetLength = 108;
  const contextBefore = 12;
  const bodyIndex = new WeakMap();

  // 个别字符转小写后长度会改变（如 İ）。编辑器选区和高亮都使用原文的 UTF-16 下标。
  function indexedText(source) {
    const lower = source.toLowerCase();
    let starts;
    function range(index, length) {
      if (lower.length === source.length) return [index, index + length];
      if (!starts) {
        starts = new Uint32Array(lower.length);
        let original = 0;
        let folded = 0;
        for (const char of source) {
          const width = char.toLowerCase().length;
          starts.fill(original, folded, folded + width);
          original += char.length;
          folded += width;
        }
      }
      const last = starts[index + length - 1];
      return [starts[index], last + (source.codePointAt(last) > 0xffff ? 2 : 1)];
    }
    return { lower, range };
  }

  function indexedBody(note, source) {
    const cached = bodyIndex.get(note);
    if (cached?.source === source) return cached.field;
    const field = indexedText(source);
    bodyIndex.set(note, { source, field });
    return field;
  }

  function mergeRanges(ranges) {
    const merged = [];
    for (const range of ranges.sort((a, b) => a[0] - b[0])) {
      const last = merged.at(-1);
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push(range);
    }
    return merged;
  }

  // 只在短标题和可见摘要内收集全部高亮区间，长正文只定位首次命中。
  function visibleRanges(field, words) {
    const ranges = [];
    for (const word of words) {
      let index = field.lower.indexOf(word);
      while (index >= 0) {
        ranges.push(field.range(index, word.length));
        index = field.lower.indexOf(word, index + word.length);
      }
    }
    return ranges;
  }

  function snippetFor(body, match, words) {
    const firstContent = match ? match[0] : body.search(/\S/);
    if (firstContent < 0) return { snippet: '（无正文）', snippetStart: 0, snippetRanges: [] };
    let start = match ? Math.max(0, firstContent - contextBefore) : firstContent;
    let end = Math.min(body.length, start + snippetLength);
    // 在摘要两端保留完整的 emoji 等补充平面字符。
    if (start > 0 && /[\uDC00-\uDFFF]/.test(body[start])) start--;
    if (end < body.length && /[\uDC00-\uDFFF]/.test(body[end])) end++;
    const excerpt = body.slice(start, end);
    const prefix = start > 0 ? '…' : '';
    const ranges = words.length ? visibleRanges(indexedText(excerpt), words) : [];
    // 粘贴的查询词可能比摘要更长，此时高亮它的可见部分。
    if (match) ranges.push([match[0] - start, Math.min(end, match[1]) - start]);
    return {
      snippet: prefix + excerpt + (end < body.length ? '…' : ''),
      snippetStart: start,
      snippetRanges: mergeRanges(ranges).map(([from, to]) => [prefix.length + from, prefix.length + to]),
    };
  }

  function matchNote(note, words, tagQueries) {
    const body = typeof note.body === 'string' ? note.body : '';
    const matchedTags = new Set();
    let score = 0;
    let bodyMatch = null;
    let titleRanges = [];
    let subjectMatched = false;
    let linkMatched = false;
    if (words.length || tagQueries.length) {
      const tags = (Array.isArray(note.tags) ? note.tags : []).filter(tag => typeof tag === 'string');
      const foldedTags = tags.map(tag => tag.toLowerCase());
      for (const query of tagQueries) {
        const index = foldedTags.indexOf(query);
        if (index === -1) return null;
        matchedTags.add(tags[index]);
      }
      if (words.length) {
        const title = indexedText(String(note.title ?? ''));
        const content = indexedBody(note, body);
        const subject = String(note.subject ?? '').toLowerCase();
        const link = String(note.link?.label ?? '').toLowerCase();
        for (const word of words) {
          const titleHit = title.lower.includes(word);
          const subjectHit = subject.includes(word);
          const linkHit = link.includes(word);
          let tagHit = false;
          for (const [index, tag] of foldedTags.entries()) {
            if (tag.includes(word)) {
              tagHit = true;
              matchedTags.add(tags[index]);
            }
          }
          const index = content.lower.indexOf(word);
          if (!(titleHit || tagHit || subjectHit || linkHit || index >= 0)) return null;
          if (titleHit || tagHit) score++;
          if (subjectHit) subjectMatched = true;
          if (linkHit) linkMatched = true;
          if (index >= 0) {
            const hit = content.range(index, word.length);
            if (!bodyMatch || hit[0] < bodyMatch[0] || (hit[0] === bodyMatch[0] && hit[1] > bodyMatch[1])) bodyMatch = hit;
          }
        }
        titleRanges = mergeRanges(visibleRanges(title, words));
      }
    }
    const result = { note, ...snippetFor(body, bodyMatch, words), bodyMatch, titleRanges, matchedTags: [...matchedTags], subjectMatched, linkMatched };
    return { result, score };
  }

  function searchNotes(notes, { query = '', subject = 'all', trash = false } = {}) {
    const tokens = new Set(String(query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean));
    const words = [];
    const tagQueries = [];
    for (const token of tokens) {
      if (token.startsWith('#') && token.length > 1) tagQueries.push(token.slice(1));
      else words.push(token);
    }
    const hits = [];
    for (const note of Array.isArray(notes) ? notes : []) {
      if (!note || typeof note !== 'object' || Boolean(note.deletedAt) !== trash || (subject && subject !== 'all' && note.subject !== subject)) continue;
      const hit = matchNote(note, words, tagQueries);
      if (hit) {
        hit.time = Date.parse(trash ? note.deletedAt : note.updatedAt) || 0;
        hits.push(hit);
      }
    }
    return hits.sort((a, b) => b.score - a.score || b.time - a.time).map(hit => hit.result);
  }

  const api = { searchNotes };
  if (typeof window !== 'undefined') window.studyNotesSearch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
