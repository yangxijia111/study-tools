/**
 * 底部播放控制器：播放/暂停/上一步/下一步/重播/速度/时间轴/步数。
 */
import { useId, useState } from 'react';
import type { CSSProperties } from 'react';
import { SPEEDS } from '../../core/player/engine';
import type { PlaybackEngine, PlayerSnapshot } from '../../core/player/engine';
import '../../styles/refinement.css';

const SPEED_LABELS: Record<string, string> = {
  '0.25': '0.25x',
  '0.5': '0.5x',
  '1': '1x',
  '2': '2x',
  '4': '4x',
};

export function PlayerBar({ snapshot, engine }: { snapshot: PlayerSnapshot; engine: PlaybackEngine }) {
  const { index, total, playing, speed } = snapshot;
  const disabled = total === 0;
  const [showShortcuts, setShowShortcuts] = useState(false);
  const shortcutsId = useId();
  const progress = total > 1 ? (index / (total - 1)) * 100 : total === 1 ? 100 : 0;
  const stateLabel = disabled ? '等待数据' : playing ? '正在播放' : snapshot.finished ? '已到末步' : index === 0 ? '准备就绪' : '已暂停';

  return (
    <div className="player-bar player-console" role="toolbar" aria-label="播放控制器" data-playing={playing}>
      <div className="player-progress">
        <div className="player-progress-heading">
          <span className="player-state"><i aria-hidden="true" />{stateLabel}</span>
          <span className="player-step" aria-live={playing ? 'off' : 'polite'}>
            {disabled ? '0 / 0' : `${index + 1} / ${total}`}
          </span>
        </div>
        <input
          type="range"
          className="player-slider"
          min={0}
          max={Math.max(0, total - 1)}
          value={index}
          disabled={disabled}
          aria-label="时间轴"
          aria-valuetext={disabled ? '暂无步骤' : `第 ${index + 1} 步，共 ${total} 步`}
          style={{ '--player-progress': `${progress}%` } as CSSProperties}
          onPointerDown={() => engine.pause()}
          onChange={(e) => engine.seek(Number(e.target.value))}
        />
      </div>

      <div className="player-console-controls">
        <div className="player-buttons">
          <button type="button" className="btn btn-icon" aria-label="重播" title="重播 (R)" disabled={disabled} onClick={() => engine.restart()}>
            ⟲
          </button>
          <button type="button" className="btn btn-icon" aria-label="上一步" title="上一步 (←)" disabled={disabled} onClick={() => engine.prev()}>
            ⏮
          </button>
          <button
            type="button"
            className="btn btn-primary player-play"
            aria-label={playing ? '暂停' : '播放'}
            title={playing ? '暂停 (空格)' : '播放 (空格)'}
            disabled={disabled}
            onClick={() => engine.toggle()}
          >
            <span aria-hidden="true">{playing ? '⏸' : '▶'}</span>
            {playing ? '暂停' : '播放'}
          </button>
          <button type="button" className="btn btn-icon" aria-label="下一步" title="下一步 (→)" disabled={disabled} onClick={() => engine.next()}>
            ⏭
          </button>
        </div>

        <div className="player-speed" role="group" aria-label="播放速度">
          <span className="player-speed-label" aria-hidden="true">倍速</span>
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={`btn btn-speed${speed === s ? ' is-active' : ''}`}
              aria-pressed={speed === s}
              aria-label={`速度 ${SPEED_LABELS[String(s)]}`}
              onClick={() => engine.setSpeed(s)}
            >
              {SPEED_LABELS[String(s)]}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn player-shortcuts-toggle"
          aria-expanded={showShortcuts}
          aria-controls={shortcutsId}
          onClick={() => setShowShortcuts((shown) => !shown)}
        >
          <span aria-hidden="true">⌨</span> 快捷键
        </button>
      </div>
      <div id={shortcutsId} className="player-shortcuts" hidden={!showShortcuts}>
        <span><kbd>空格</kbd> 播放 / 暂停</span>
        <span><kbd>←</kbd><kbd>→</kbd> 逐步查看</span>
        <span><kbd>R</kbd> 重播</span>
        <small>编辑输入时不触发</small>
      </div>
    </div>
  );
}
