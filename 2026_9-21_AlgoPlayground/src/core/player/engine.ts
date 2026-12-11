/**
 * PlaybackEngine：纯 TS 播放引擎（headless 可测）。
 * 职责：维护当前步下标、播放状态与速度；不持有帧数据，只持有步骤总数。
 * 推进公式：每步耗时 baseMs / speed；由外部时钟（React 的 rAF）驱动 tick。
 * 详见 docs/STATE_SPEC.md 的状态转移表与不变式 I1–I4。
 */

export const BASE_STEP_MS = 500;
/** 支持的速度档位 */
export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;

export interface PlayerSnapshot {
  index: number;
  total: number;
  playing: boolean;
  speed: number;
  finished: boolean;
  /** finished 是由自动播放推进（tick）到达末尾的，而非手动 seek/next/分享链接定位 */
  endedNaturally: boolean;
  /** 仅在连续前进一步时播放过渡，定位、倒退与重播应直接显示对应帧。 */
  forwardStep: boolean;
}

export function frameMotionDuration(snapshot: PlayerSnapshot): number {
  if (!snapshot.forwardStep) return 0;
  return snapshot.playing || snapshot.endedNaturally ? Math.min(180, BASE_STEP_MS / snapshot.speed * .64) : 180;
}

export class PlaybackEngine {
  private listeners = new Set<() => void>();
  private snapshot: PlayerSnapshot;
  /** 距下一步的累积时间（ms） */
  private acc = 0;

  constructor(
    /** 步骤总数（可为 0：所有操作安全无效） */
    public readonly total: number,
    private baseMs: number = BASE_STEP_MS,
  ) {
    this.snapshot = {
      index: 0,
      total,
      playing: false,
      speed: 1,
      finished: total === 0 || total === 1,
      endedNaturally: false,
      forwardStep: false,
    };
  }

  // ---- 订阅（供 useSyncExternalStore） ----

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  getSnapshot = (): PlayerSnapshot => this.snapshot;

  private emit(): void {
    for (const cb of this.listeners) cb();
  }

  private setIndex(i: number, playing: boolean, natural = false, forwardStep = false): void {
    const index = Math.max(0, Math.min(i, Math.max(0, this.total - 1)));
    const finished = this.total === 0 || index === this.total - 1;
    // endedNaturally 仅在「自然播放到达末尾」时为 true；任何其他导航（含再次自然经过中间步）都会清除
    const endedNaturally = natural && finished;
    if (index === this.snapshot.index && playing === this.snapshot.playing &&
      endedNaturally === this.snapshot.endedNaturally && forwardStep === this.snapshot.forwardStep) return;
    this.snapshot = { ...this.snapshot, index, playing, finished, endedNaturally, forwardStep };
    this.emit();
  }

  private setPlaying(playing: boolean): void {
    if (this.snapshot.playing === playing) return;
    this.snapshot = { ...this.snapshot, playing };
    this.emit();
  }

  // ---- 时钟驱动 ----

  /** 播放中按 baseMs/speed 累积推进；一次 tick 可推进多步；到达末尾自动暂停 */
  tick(dtMs: number): void {
    if (!this.snapshot.playing || this.snapshot.finished || !Number.isFinite(dtMs) || dtMs <= 0) return;
    const stepMs = this.baseMs / this.snapshot.speed;
    this.acc += dtMs;
    const advance = Math.floor(this.acc / stepMs);
    if (advance === 0) return;
    const next = this.snapshot.index + advance;
    const finished = next >= this.total - 1;
    this.acc = finished ? 0 : this.acc - advance * stepMs;
    this.setIndex(next, !finished, finished, advance === 1);
  }

  // ---- 控制 ----

  play(): void {
    if (this.total <= 1) return;
    if (this.snapshot.finished) {
      this.acc = 0;
      this.setIndex(0, true);
    } else {
      this.setPlaying(true);
    }
  }

  pause(): void {
    if (this.snapshot.playing) this.setIndex(this.snapshot.index, false);
  }

  toggle(): void {
    if (this.snapshot.playing) this.pause();
    else this.play();
  }

  /** 下一步（手动导航会暂停） */
  next(): void {
    this.acc = 0;
    if (this.snapshot.index < this.total - 1) this.setIndex(this.snapshot.index + 1, false, false, true);
    else this.pause();
  }

  /** 上一步（手动导航会暂停） */
  prev(): void {
    this.acc = 0;
    if (this.snapshot.index > 0) this.setIndex(this.snapshot.index - 1, false);
    else this.pause();
  }

  /** 跳转到任意步（自动钳制，暂停） */
  seek(i: number): void {
    this.acc = 0;
    this.setIndex(Number.isFinite(i) ? Math.trunc(i) : this.snapshot.index, false);
  }

  /** 重播：回到第 0 步，保持速度，暂停 */
  restart(): void {
    this.seek(0);
  }

  /** 变速：不影响当前下标 */
  setSpeed(speed: number): void {
    if (speed === this.snapshot.speed || !SPEEDS.includes(speed as (typeof SPEEDS)[number])) return;
    this.acc *= this.snapshot.speed / speed;
    this.snapshot = { ...this.snapshot, speed };
    this.emit();
  }
}
