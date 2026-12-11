import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXAMPLES } from '../src/examples';
import { DRAFT_KEY, readDraft, saveDraft } from '../src/ui/draft';

describe('编辑器草稿恢复', () => {
  let data: Map<string, string>;
  beforeEach(() => {
    data = new Map();
    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('保存并恢复空代码和当前示例身份', () => {
    const draft = { source: '', exampleId: EXAMPLES[0].id };
    expect(saveDraft(draft)).toBe(true);
    expect(readDraft()).toEqual(draft);
  });
  it('损坏或旧格式数据安全回退', () => {
    for (const value of ['broken', 'null', '{}', JSON.stringify({ source: 'hello', exampleId: 'missing' })]) {
      data.set(DRAFT_KEY, value);
      expect(readDraft()).toBeNull();
    }
  });
  it('存储拒绝访问时报告失败', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); } });
    expect(readDraft()).toBeNull();
    expect(saveDraft({ source: 'int main() {}', exampleId: EXAMPLES[0].id })).toBe(false);
  });
});
