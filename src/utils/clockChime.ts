/**
 * 桌面时钟整点报时。
 *
 * 判定与发声分开：
 * - 判定只比较本地小时键，秒针在整点后晚几秒 tick 也不会漏报；
 * - 首次挂载只记录当前小时，不在打开时钟的瞬间补响；
 * - 发声使用 WebAudio 两枚正弦音，设置页与时钟窗共用同一实现。
 *
 * 报时开关 `hourlyChime` 属于设备私有设置，不进入同步白名单。
 */

/** 本地时间的小时键（含日期，跨午夜会变化）。 */
export function localHourKey(date: Date): string {
  return [
    date.getFullYear(),
    date.getMonth() + 1,
    date.getDate(),
    date.getHours(),
  ].join("-");
}

/**
 * 是否跨越了一个整点。previous 为 null 表示首次采样——只建立基准，不报时。
 */
export function shouldChimeAtHourBoundary(
  previous: string | null,
  current: string,
): boolean {
  return previous !== null && previous !== current;
}

let audioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtor =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtor) return null;
  audioContext ??= new AudioCtor();
  return audioContext;
}

/** 在用户手势内提前创建/恢复音频上下文，降低自动播放策略拦截概率。 */
export function primeClockChime(): void {
  const context = getAudioContext();
  if (!context || context.state !== "suspended") return;
  void context.resume().catch(() => undefined);
}

/** 播放两声上行提示音；返回 false 代表当前环境没有可用的音频上下文。 */
export async function playClockChime(): Promise<boolean> {
  const context = getAudioContext();
  if (!context) return false;
  try {
    if (context.state === "suspended") await context.resume();
    const startAt = context.currentTime + 0.01;
    const notes = [
      { frequency: 880, startAt, duration: 0.42 },
      { frequency: 1174.66, startAt: startAt + 0.2, duration: 0.56 },
    ];

    for (const note of notes) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(note.frequency, note.startAt);
      gain.gain.setValueAtTime(0.0001, note.startAt);
      gain.gain.exponentialRampToValueAtTime(0.14, note.startAt + 0.025);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        note.startAt + note.duration,
      );
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(note.startAt);
      oscillator.stop(note.startAt + note.duration + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}
