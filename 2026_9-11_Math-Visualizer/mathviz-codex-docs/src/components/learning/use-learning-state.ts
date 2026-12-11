"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  emptyLearningState, readLearningState, updateLearningState, writeLearningState,
  type LearningAction, type LearningState, type ReadResult, type SaveResult,
} from './learning-state';

const READ_PROTECTION_MESSAGE = '学习记录保存失败：原记录读取失败或内容无效，回答仅暂存于本次页面，原记录保留；重新读取成功前不会写入。';

function readFromBrowser(): ReadResult {
  try {
    return readLearningState(window.localStorage);
  } catch {
    return { ok: false, state: emptyLearningState(), message: '本地学习记录读取失败。' };
  }
}

interface SaveStatus {
  kind: 'loading' | 'idle' | 'saved' | 'error';
  message: string;
}
export interface LearningStateController {
  state: LearningState;
  ready: boolean;
  saveStatus: SaveStatus;
  dispatch: (action: LearningAction) => void;
  retrySave: () => void;
}

export function useLearningState(): LearningStateController {
  const [state, setState] = useState(emptyLearningState);
  const current = useRef(state);
  const loaded = useRef(false);
  const readBlocked = useRef(false);
  const [ready, setReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ kind: 'loading', message: '正在读取本机学习记录…' });

  useEffect(() => {
    let disposed = false;
    queueMicrotask(() => {
      if (disposed) return;
      const restored = readFromBrowser();
      current.current = restored.state;
      loaded.current = true;
      readBlocked.current = !restored.ok;
      setState(restored.state);
      setReady(true);
      setSaveStatus(restored.ok
        ? { kind: 'idle', message: '回答与自评仅在本机记录；自评由你判断，不自动判题。' }
        : { kind: 'error', message: READ_PROTECTION_MESSAGE });
    });
    return () => { disposed = true; };
  }, []);

  const persist = useCallback((next: LearningState): void => {
    if (readBlocked.current) {
      setSaveStatus({ kind: 'error', message: READ_PROTECTION_MESSAGE });
      return;
    }
    let result: SaveResult;
    try {
      result = writeLearningState(window.localStorage, next);
    } catch {
      result = { ok: false, message: '学习记录保存失败，回答仅保留在本次页面；请重试保存，暂勿刷新或关闭。' };
    }
    setSaveStatus(result.ok
      ? { kind: 'saved', message: '学习记录已保存到本机。' }
      : { kind: 'error', message: result.message });
  }, []);

  const dispatch = useCallback((action: LearningAction): void => {
    if (!loaded.current) return;
    const next = updateLearningState(current.current, action);
    if (next === current.current) return;
    // 同步更新引用与写入，不依赖切课后的 effect 捕获课程 ID。
    current.current = next;
    setState(next);
    persist(next);
  }, [persist]);

  const retrySave = useCallback((): void => {
    if (!loaded.current) return;
    if (readBlocked.current) {
      const restored = readFromBrowser();
      if (!restored.ok) {
        setSaveStatus({ kind: 'error', message: READ_PROTECTION_MESSAGE });
        return;
      }
      // 读取恢复后保留既有其他课，仅合并本次页面实际编辑的课。
      const merged: LearningState = {
        version: 1,
        lastLessonId: current.current.lastLessonId ?? restored.state.lastLessonId,
        lessons: { ...restored.state.lessons, ...current.current.lessons },
      };
      current.current = merged;
      setState(merged);
      readBlocked.current = false;
    }
    persist(current.current);
  }, [persist]);

  return { state, ready, saveStatus, dispatch, retrySave };
}
