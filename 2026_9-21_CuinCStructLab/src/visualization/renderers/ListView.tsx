/** 旧链队列快照也映射到坐标场景，节点进出主链时不经过 flex 重排。 */
import type { ListState, Step } from '../../core/types';
import { PointerListView, type ListScene } from './PointerListView';

/** 旧快照只用数组次序表达连接；只在此兼容边界补齐显示用指针域。 */
function withLegacyLinks(state: ListState): ListState {
  const chain = state.nodes.filter((node) => !node.floating && !node.freed);
  return {
    ...state,
    nodes: state.nodes.map((node) => {
      const index = chain.findIndex((item) => item.id === node.id);
      return {
        ...node,
        next: index >= 0 ? chain[index + 1]?.id ?? null : null,
        ...(state.doubly ? { prev: index > 0 ? chain[index - 1]?.id ?? null : null } : {}),
      };
    }),
  };
}

export function ListView({ state, highlight, step, scene }: {
  state: ListState; highlight: string[]; step?: Step<ListState> | null; scene?: ListScene;
}): React.ReactElement {
  const explicit = [...state.nodes, ...(scene?.initial.nodes ?? []), ...(step?.beforeState.nodes ?? [])].some((node) => Object.hasOwn(node, 'next'));
  const rendered = explicit ? state : withLegacyLinks(state);
  const renderedStep = !explicit && step ? { ...step, beforeState: withLegacyLinks(step.beforeState), afterState: withLegacyLinks(step.afterState) } : step;
  const renderedScene = !explicit && scene ? { initial: withLegacyLinks(scene.initial), final: withLegacyLinks(scene.final) } : scene;
  return <>
    <PointerListView state={rendered} highlight={highlight} step={renderedStep} scene={renderedScene} />
    {state.pointers.some((pointer) => pointer.target === null) && <div className="list-note">{state.pointers.filter((pointer) => pointer.target === null).map((pointer) => `${pointer.name} → ∅`).join('；')}</div>}
    {state.nodes.filter((node) => !node.floating).length <= (state.sentinel ? 1 : 0) && <div className="list-note">{state.sentinel ? '∅（空链表）' : 'NULL（空表）'}</div>}
  </>;
}
