// 代码编辑器：CodeMirror 6 + C 语法高亮 + 当前行高亮 + 错误行标记
import { useEffect, useMemo, useRef } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { cpp } from '@codemirror/lang-cpp';
import { StateEffect, StateField, type Range } from '@codemirror/state';
import { EditorView, Decoration, type DecorationSet } from '@codemirror/view';
import type { ThemeMode } from './theme';

/** 当前行高亮效果 */
const setCurrentLine = StateEffect.define<number | null>();
/** 错误行标记效果 */
const setErrorLines = StateEffect.define<Map<number, string> | null>();

const currentLineField = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setCurrentLine)) return e.value;
    }
    return value;
  },
});

const errorLinesField = StateField.define<Map<number, string> | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setErrorLines)) return e.value;
    }
    return value;
  },
});

const decorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    const current: number | null = tr.state.field(currentLineField, false) ?? null;
    const errors = tr.state.field(errorLinesField, false) ?? null;
    if (!tr.docChanged && current === tr.startState.field(currentLineField) && errors === tr.startState.field(errorLinesField)) return value;
    const ranges: Range<Decoration>[] = [];
    if (errors) {
      for (const line of errors.keys()) {
        if (line >= 1 && line <= tr.state.doc.lines) {
          ranges.push(Decoration.line({ class: 'cm-error-line' }).range(tr.state.doc.line(line).from));
        }
      }
    }
    if (current !== null && current >= 1 && current <= tr.state.doc.lines) {
      ranges.push(Decoration.line({ class: 'cm-current-line' }).range(tr.state.doc.line(current).from));
    }
    return Decoration.set(ranges, true);
  },
  provide: (f) => EditorView.decorations.from(f),
});

interface CodeEditorProps {
  value: string;
  onChange: (v: string) => void;
  /** 当前执行行（1 基）；null = 无 */
  currentLine: number | null;
  /** 错误行 → 提示 */
  errorLines: Map<number, string>;
  readOnly?: boolean;
  /** 白天 / 黑夜（与全局主题联动） */
  theme: ThemeMode;
}

export default function CodeEditor({ value, onChange, currentLine, errorLines, theme }: CodeEditorProps) {
  const ref = useRef<ReactCodeMirrorRef>(null);

  const extensions = useMemo(
    () => [cpp(), currentLineField, errorLinesField, decorationsField, EditorView.lineWrapping],
    [],
  );

  // 任一高亮输入（含 value：行号可能随编辑失效）变化时重新派发一次即可
  useEffect(() => {
    const view = ref.current?.view;
    if (!view) return;
    view.dispatch({ effects: [setCurrentLine.of(currentLine), setErrorLines.of(errorLines.size > 0 ? errorLines : null)] });
  }, [value, currentLine, errorLines]);

  useEffect(() => {
    const view = ref.current?.view;
    if (!view || currentLine === null) return;
    // Keep focus, selection and the surrounding page still while following execution.
    view.requestMeasure({
      key: ref,
      read(editor) {
        if (editor.hasFocus || currentLine < 1 || currentLine > editor.state.doc.lines ||
          editor.state.field(currentLineField) !== currentLine) return 0;
        const line = editor.lineBlockAt(editor.state.doc.line(currentLine).from);
        const viewport = editor.scrollDOM.getBoundingClientRect();
        const top = editor.documentTop + line.top;
        const bottom = top + line.height;
        const margin = Math.min(16, Math.max(0, (viewport.height - line.height) / 2));
        if (top < viewport.top + margin) return top - viewport.top - margin;
        if (bottom > viewport.bottom - margin) return bottom - viewport.bottom + margin;
        return 0;
      },
      write(offset, editor) {
        if (offset !== 0) editor.scrollDOM.scrollTop += offset;
      },
    });
  }, [currentLine]);

  return (
    <CodeMirror
      ref={ref}
      value={value}
      onChange={onChange}
      extensions={extensions}
      height="100%"
      theme={theme}
      basicSetup={{ foldGutter: false, autocompletion: false, highlightActiveLine: false }}
      style={{ height: '100%', fontSize: 13 }}
    />
  );
}
