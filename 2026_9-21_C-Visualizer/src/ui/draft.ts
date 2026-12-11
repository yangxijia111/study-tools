import { EXAMPLES } from '../examples';

export const DRAFT_KEY = 'c-visualizer.editor-draft.v1';
export interface EditorDraft { source: string; exampleId: string }

export function readDraft(): EditorDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<EditorDraft>;
    if (typeof value?.source !== 'string' || typeof value.exampleId !== 'string' || !EXAMPLES.some((example) => example.id === value.exampleId)) return null;
    return { source: value.source, exampleId: value.exampleId };
  } catch { return null; }
}

export function saveDraft(draft: EditorDraft): boolean {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); return true; }
  catch { return false; }
}
