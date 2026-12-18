export const SPECTRUM_BANDS = 64;

export type SpectrumMetrics = {
  bass: number;
  mid: number;
  high: number;
  overall: number;
  fftActive: number;
};

type SampleOptions = {
  dt: number;
  time: number;
  mode: number;
  intensity: number;
  speed: number;
  detail: number;
  pointerX: number;
  pointerY: number;
  reduced: boolean;
};

// 空灵科幻五声与九和弦序列（Hz），依次轮转呈现电影配乐级空间和声
const SPACE_CHORDS: readonly (readonly number[])[] = [
  [146.83, 220.0, 261.63, 329.63, 392.0, 440.0], // Dm11 / 9
  [174.61, 261.63, 329.63, 392.0, 440.0, 523.25], // Fmaj9
  [130.81, 196.0, 246.94, 293.66, 392.0, 493.88], // Cmaj9
  [164.81, 246.94, 293.66, 369.99, 440.0, 587.33], // Em11
];

// 模式 2「和声引力环」12 阶五声泛音演奏音列（D3 ~ A5）
const PENTATONIC_LADDER: readonly number[] = [
  146.83, 174.61, 196.0, 220.0, 261.63, 293.66, 349.23, 392.0, 440.0, 523.25, 587.33, 659.25,
];

/**
 * 将数值钳制到指定区间。
 */
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * 06 声音空间实时 WebAudio 空间合成引擎与 64 频段混合 FFT/数学谐波频谱分析器。
 */
export class SpaceSynthEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delayDamping: BiquadFilterNode | null = null;
  private delayWet: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private activeOscs = new Set<OscillatorNode>();
  private activeNodes = new Set<AudioNode>();
  private fftData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(128));
  private impulseBands = new Float32Array(SPECTRUM_BANDS);
  private smoothedBands = new Float32Array(SPECTRUM_BANDS);

  private chordIndex = 0;
  private soundEnabled = false;
  private paused = false;
  private disposed = false;
  private lastPluckTime = 0;
  private lastPluckNote = -1;

  /**
   * 同步静音与暂停状态，平滑调节主增益防止爆音。
   */
  public setPlaybackState(soundEnabled: boolean, paused: boolean): void {
    this.soundEnabled = soundEnabled;
    this.paused = paused;
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const target = soundEnabled && !paused ? 0.34 : 0.0001;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, 0.06);

    if (soundEnabled && !paused && this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  /**
   * 在用户手势或开启声音时懒初始化 WebAudio 节点图（低通滤波 + 延迟回声 + 256 点 FFT）。
   */
  public ensureAudioReady(): AudioContext | null {
    if (this.disposed) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 2400;
      filter.Q.value = 2.2;

      const delayNode = ctx.createDelay(1.2);
      delayNode.delayTime.value = 0.34;

      const delayFeedback = ctx.createGain();
      delayFeedback.gain.value = 0.36;

      const delayDamping = ctx.createBiquadFilter();
      delayDamping.type = "lowpass";
      delayDamping.frequency.value = 2200;

      const delayWet = ctx.createGain();
      delayWet.gain.value = 0.34;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.soundEnabled && !this.paused ? 0.34 : 0.0001;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.18;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;

      // 直达干声通道
      filter.connect(masterGain);
      // 空间延迟回声通道
      filter.connect(delayNode);
      delayNode.connect(delayDamping);
      delayDamping.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayDamping.connect(delayWet);
      delayWet.connect(masterGain);

      // 主输出 -> 动态压缩 -> FFT 分析器 -> 扬声器
      masterGain.connect(compressor);
      compressor.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.filter = filter;
      this.delayNode = delayNode;
      this.delayFeedback = delayFeedback;
      this.delayDamping = delayDamping;
      this.delayWet = delayWet;
      this.masterGain = masterGain;
      this.compressor = compressor;
      this.analyser = analyser;
      this.fftData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }

    if (this.ctx.state === "suspended" && this.soundEnabled && !this.paused) {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  /**
   * 根据指针垂直高度与细节参数实时平滑调制低通滤波器明亮度与共振峰。
   */
  public setFilterBrightness(normY: number, detail: number): void {
    if (!this.ctx || !this.filter) return;
    const clampedY = clamp(normY, 0, 1);
    const clampedDetail = clamp(detail, 0, 1);
    const cutoff = 420 * Math.pow(15.5, clampedY * 0.72 + clampedDetail * 0.28);
    const resonance = 1.2 + clampedDetail * 4.4;
    const now = this.ctx.currentTime;
    this.filter.frequency.setTargetAtTime(clamp(cutoff, 360, 7600), now, 0.05);
    this.filter.Q.setTargetAtTime(resonance, now, 0.06);
  }

  /**
   * 播放单个双失谐空间合成声部，并在播完后自动断开回收节点。
   */
  private playDualVoice(
    freq: number,
    options: {
      delaySec: number;
      attackSec: number;
      releaseSec: number;
      gain: number;
      waveA: OscillatorType;
      waveB: OscillatorType;
      detuneCents: number;
    },
  ): void {
    if (!this.soundEnabled || this.paused || this.disposed) return;
    const ctx = this.ensureAudioReady();
    if (!ctx || !this.filter) return;

    // 限制同时并发振荡器数量，防止快速连续交互造成过载
    if (this.activeOscs.size > 44) return;

    const start = ctx.currentTime + options.delaySec;
    const end = start + options.attackSec + options.releaseSec + 0.05;

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const env = ctx.createGain();

    oscA.type = options.waveA;
    oscB.type = options.waveB;
    oscA.frequency.setValueAtTime(freq, start);
    oscB.frequency.setValueAtTime(freq, start);
    oscA.detune.setValueAtTime(-options.detuneCents, start);
    oscB.detune.setValueAtTime(options.detuneCents, start);

    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(options.gain, start + options.attackSec);
    env.gain.exponentialRampToValueAtTime(0.0001, end);

    oscA.connect(env);
    oscB.connect(env);
    env.connect(this.filter);

    this.activeOscs.add(oscA);
    this.activeOscs.add(oscB);
    this.activeNodes.add(env);

    let cleaned = 0;
    const cleanup = () => {
      cleaned += 1;
      if (cleaned < 2) return;
      this.activeOscs.delete(oscA);
      this.activeOscs.delete(oscB);
      this.activeNodes.delete(env);
      try {
        oscA.disconnect();
        oscB.disconnect();
        env.disconnect();
      } catch {
        // 节点已提前释放时忽略
      }
    };

    oscA.onended = cleanup;
    oscB.onended = cleanup;

    oscA.start(start);
    oscB.start(start);
    oscA.stop(end + 0.02);
    oscB.stop(end + 0.02);
  }

  /**
   * 向 64 频段视觉冲击缓冲注入高斯能量峰，保证静音状态下点击与和弦仍有剧烈声波反馈。
   */
  public injectVisualImpulse(centerNorm: number, spread: number, strength: number): void {
    const centerIdx = clamp(centerNorm, 0, 1) * (SPECTRUM_BANDS - 1);
    const invWidth = 1 / Math.max(1.2, spread * SPECTRUM_BANDS);
    for (let i = 0; i < SPECTRUM_BANDS; i += 1) {
      const dist = (i - centerIdx) * invWidth;
      const boost = Math.exp(-dist * dist * 2.2) * strength;
      this.impulseBands[i] = Math.min(1.45, this.impulseBands[i] + boost);
    }
  }

  /**
   * 触发一组空灵科幻五声/九和弦：开启声音时同步发声并驱动 FFT，静音时保持静默但释放全频段视觉冲击。
   */
  public triggerSpatialChord(mode: number, intensity: number, detail: number, pointerX: number, pointerY: number): void {
    const chord = SPACE_CHORDS[this.chordIndex % SPACE_CHORDS.length];
    this.chordIndex += 1;

    const gainBase = 0.055 + intensity * 0.065;
    const harmonicDepth = 0.4 + detail * 0.6;

    // 视觉上向低/中/高三个核心频区注入强谐波能量爆发
    this.injectVisualImpulse(0.1, 0.14, 0.95 * (0.65 + intensity * 0.6));
    this.injectVisualImpulse(0.42 + pointerX * 0.12, 0.18, 0.88 * (0.65 + intensity * 0.6));
    this.injectVisualImpulse(0.76, 0.16, 0.76 * harmonicDepth * (0.6 + intensity * 0.55));

    if (!this.soundEnabled || this.paused) return;
    this.setFilterBrightness(pointerY * 0.5 + 0.5, detail);

    if (mode === 1) {
      // 赛博脉冲阵：更紧致有力的合成和弦冲击 + 次低音
      this.playDualVoice(chord[0] * 0.5, {
        delaySec: 0,
        attackSec: 0.015,
        releaseSec: 0.85,
        gain: gainBase * 1.45,
        waveA: "triangle",
        waveB: "sine",
        detuneCents: 4,
      });
      chord.slice(0, 4).forEach((freq, idx) => {
        this.playDualVoice(freq, {
          delaySec: idx * 0.032,
          attackSec: 0.018,
          releaseSec: 0.72 + detail * 0.45,
          gain: gainBase * 0.95,
          waveA: "sawtooth",
          waveB: "triangle",
          detuneCents: 8 + detail * 6,
        });
      });
      return;
    }

    // 深空泛音场 & 和声引力环：宽广柔美的空间九和弦铺底 + 晶莹泛音尾韵
    const subFreq = chord[0] * 0.5;
    this.playDualVoice(subFreq, {
      delaySec: 0,
      attackSec: 0.16,
      releaseSec: 2.2,
      gain: gainBase * 1.15,
      waveA: "sine",
      waveB: "triangle",
      detuneCents: 4,
    });

    const notesCount = detail > 0.45 ? chord.length : 4;
    for (let i = 0; i < notesCount; i += 1) {
      const freq = chord[i] * (mode === 2 ? Math.pow(2, pointerX * 0.15) : 1);
      this.playDualVoice(freq, {
        delaySec: i * 0.055,
        attackSec: 0.12 + i * 0.025,
        releaseSec: 1.7 + detail * 1.1,
        gain: gainBase * (1 - i * 0.09),
        waveA: i % 2 === 0 ? "triangle" : "sine",
        waveB: "sawtooth",
        detuneCents: 6 + detail * 8,
      });
    }
  }

  /**
   * 赛博脉冲阵模式下按 BPM 触发低频脉冲节拍与高频点缀音。
   */
  public triggerBeatPulse(step: number, intensity: number, detail: number): void {
    const isAccent = step % 4 === 0;
    const isOffbeat = step % 2 === 1;

    this.injectVisualImpulse(isAccent ? 0.08 : 0.16, 0.11, (isAccent ? 0.92 : 0.58) * (0.55 + intensity * 0.65));
    if (isOffbeat) {
      this.injectVisualImpulse(0.55 + (step % 8) * 0.04, 0.08, 0.52 * (0.45 + detail * 0.7));
    }

    if (!this.soundEnabled || this.paused) return;

    const root = SPACE_CHORDS[this.chordIndex % SPACE_CHORDS.length][0] * 0.5;
    this.playDualVoice(isAccent ? root : root * 1.5, {
      delaySec: 0,
      attackSec: 0.008,
      releaseSec: isAccent ? 0.34 : 0.2,
      gain: (isAccent ? 0.11 : 0.065) * (0.6 + intensity * 0.55),
      waveA: "sine",
      waveB: "triangle",
      detuneCents: 3,
    });

    if (isOffbeat || detail > 0.6) {
      const arpNote = PENTATONIC_LADDER[(step * 3) % PENTATONIC_LADDER.length];
      this.playDualVoice(arpNote, {
        delaySec: 0.01,
        attackSec: 0.01,
        releaseSec: 0.26 + detail * 0.22,
        gain: 0.042 * (0.5 + intensity * 0.6),
        waveA: "sawtooth",
        waveB: "triangle",
        detuneCents: 9,
      });
    }
  }

  /**
   * 模式 2「和声引力环」指针滑动演奏：将指针 X 映射为五声音阶音高、Y 映射为滤波明亮度。
   */
  public triggerHarmonicPluck(normX: number, normY: number, intensity: number, detail: number): boolean {
    const nowMs = performance.now();
    const noteIndex = clamp(Math.floor(normX * PENTATONIC_LADDER.length), 0, PENTATONIC_LADDER.length - 1);
    if (noteIndex === this.lastPluckNote && nowMs - this.lastPluckTime < 180) {
      return false;
    }
    if (nowMs - this.lastPluckTime < 88) {
      return false;
    }

    this.lastPluckTime = nowMs;
    this.lastPluckNote = noteIndex;

    const bandCenter = noteIndex / (PENTATONIC_LADDER.length - 1);
    this.injectVisualImpulse(bandCenter * 0.86 + 0.07, 0.075, 0.72 * (0.55 + intensity * 0.65));

    if (!this.soundEnabled || this.paused) {
      return true;
    }

    this.setFilterBrightness(normY, detail);
    const freq = PENTATONIC_LADDER[noteIndex];
    this.playDualVoice(freq, {
      delaySec: 0,
      attackSec: 0.014,
      releaseSec: 0.95 + detail * 0.85,
      gain: 0.055 + intensity * 0.055,
      waveA: "triangle",
      waveB: "sine",
      detuneCents: 6 + detail * 7,
    });
    if (detail > 0.55) {
      this.playDualVoice(freq * 2, {
        delaySec: 0.025,
        attackSec: 0.02,
        releaseSec: 0.7,
        gain: 0.024 * detail * (0.6 + intensity * 0.5),
        waveA: "sine",
        waveB: "sine",
        detuneCents: 11,
      });
    }
    return true;
  }

  /**
   * 采样并融合实时 FFT 与数学谐波模拟器，输出 64 频段归一化能量数组及低/中/高频汇总指标。
   */
  public sampleSpectrum(outBands: Float32Array, options: SampleOptions): SpectrumMetrics {
    const { dt, time, mode, intensity, speed, detail, pointerX, pointerY, reduced } = options;
    const motionScale = reduced ? 0.35 : 1.0;
    const ampGain = 0.42 + intensity * 1.12;
    const rate = 0.75 + speed * 1.85;
    const harmonicComplexity = 1 + detail * 3.2;

    // 1. 读取真实 WebAudio FFT 频谱数据（若音频已唤醒）
    let fftEnergySum = 0;
    const hasAnalyser = this.analyser !== null && this.ctx !== null && this.ctx.state === "running";
    if (hasAnalyser && this.analyser) {
      this.analyser.getByteFrequencyData(this.fftData);
      for (let k = 0; k < this.fftData.length; k += 1) {
        fftEnergySum += this.fftData[k];
      }
    }
    const fftActive = hasAnalyser ? clamp(fftEnergySum / (this.fftData.length * 42), 0, 1) : 0;

    // 2. 更新数学谐波模拟器与衰减冲击脉冲，并叠加真实 FFT 能量
    const decay = Math.exp(-dt * (mode === 1 ? 5.6 : 2.8));
    const smoothRate = 1 - Math.exp(-dt * (mode === 1 ? 18 : 11));
    const pointerBand = clamp((pointerX + 1) * 0.5, 0, 1) * (SPECTRUM_BANDS - 1);
    const brightLift = 0.72 + clamp((pointerY + 1) * 0.5, 0, 1) * 0.56;

    let bassSum = 0;
    let midSum = 0;
    let highSum = 0;

    for (let i = 0; i < SPECTRUM_BANDS; i += 1) {
      const u = i / (SPECTRUM_BANDS - 1);
      this.impulseBands[i] *= decay;

      // 三种声光模式各自独具辨识度的数学谐波基座
      let sim = 0;
      if (mode === 0) {
        // 深空泛音场：宽广悠扬的多重行波共振
        const wave1 = 0.5 + 0.5 * Math.sin(u * Math.PI * 4.0 - time * rate * 1.15);
        const wave2 = 0.5 + 0.5 * Math.cos(u * Math.PI * (3.0 + harmonicComplexity * 2.2) + time * rate * 0.78);
        const breathe = 0.58 + 0.42 * Math.sin(time * rate * 0.62 + u * 2.1);
        sim = (0.14 + wave1 * 0.34 + wave2 * 0.26 * (0.45 + detail * 0.7)) * breathe;
      } else if (mode === 1) {
        // 赛博脉冲阵：低频强律动 + 尖锐阶梯式谐波塔峰
        const bpmHz = 1.25 + speed * 1.35;
        const beatPhase = (time * bpmHz) % 1;
        const kickEnv = Math.exp(-beatPhase * 5.8);
        const bassMask = Math.exp(-u * 3.4);
        const tower = Math.pow(0.5 + 0.5 * Math.sin(u * Math.PI * (6 + detail * 10) + Math.floor(time * bpmHz * 2) * 1.7), 2.0);
        sim = 0.1 + bassMask * kickEnv * 0.62 + tower * (0.22 + kickEnv * 0.38) * (0.55 + detail * 0.65);
      } else {
        // 和声引力环：指针方位聚焦共振峰 + 环面驻波涟漪
        const dist = Math.abs(i - pointerBand);
        const wrapDist = Math.min(dist, SPECTRUM_BANDS - dist);
        const cursorResonance = Math.exp(-(wrapDist * wrapDist) / (18 + detail * 16));
        const ripple = 0.5 + 0.5 * Math.sin(wrapDist * (0.35 + detail * 0.4) - time * rate * 2.4);
        sim = 0.12 + cursorResonance * 0.58 * brightLift + ripple * 0.26 * (0.5 + detail * 0.6);
      }

      // 将 128 个 FFT 线性 bin 按对数感知曲线映射到 64 频段，让低中高频能量分布均匀饱满
      let fftVal = 0;
      if (hasAnalyser) {
        const binFloat = Math.pow(u, 1.45) * (this.fftData.length * 0.78);
        const binA = clamp(Math.floor(binFloat), 0, this.fftData.length - 1);
        const binB = clamp(binA + 1, 0, this.fftData.length - 1);
        const frac = binFloat - binA;
        const raw = (this.fftData[binA] * (1 - frac) + this.fftData[binB] * frac) / 255;
        fftVal = Math.pow(raw, 0.85) * 1.38;
      }

      const combined = Math.min(
        1.45,
        (sim * motionScale + this.impulseBands[i]) * ampGain * (0.85 + brightLift * 0.2) + fftVal * (0.65 + intensity * 0.75),
      );

      this.smoothedBands[i] += (combined - this.smoothedBands[i]) * smoothRate;
      const val = this.smoothedBands[i];
      outBands[i] = val;

      if (i < 16) {
        bassSum += val;
      } else if (i < 42) {
        midSum += val;
      } else {
        highSum += val;
      }
    }

    const bass = clamp(bassSum / 16, 0, 1.4);
    const mid = clamp(midSum / 26, 0, 1.4);
    const high = clamp(highSum / 22, 0, 1.4);
    const overall = clamp((bass * 0.42 + mid * 0.36 + high * 0.22), 0, 1.4);

    return { bass, mid, high, overall, fftActive };
  }

  /**
   * 组件卸载时彻底停止所有活跃振荡器并断开关闭 WebAudio 上下文，杜绝内存泄漏与残留声音。
   */
  public dispose(): void {
    this.disposed = true;
    this.activeOscs.forEach((osc) => {
      try {
        osc.onended = null;
        osc.stop();
        osc.disconnect();
      } catch {
        // 已停止的振荡器忽略异常
      }
    });
    this.activeOscs.clear();

    this.activeNodes.forEach((node) => {
      try {
        node.disconnect();
      } catch {
        // 忽略已断开的节点
      }
    });
    this.activeNodes.clear();

    const graphNodes: Array<AudioNode | null> = [
      this.filter,
      this.delayNode,
      this.delayFeedback,
      this.delayDamping,
      this.delayWet,
      this.masterGain,
      this.compressor,
      this.analyser,
    ];
    graphNodes.forEach((node) => {
      if (!node) return;
      try {
        node.disconnect();
      } catch {
        // 忽略断开异常
      }
    });

    this.filter = null;
    this.delayNode = null;
    this.delayFeedback = null;
    this.delayDamping = null;
    this.delayWet = null;
    this.masterGain = null;
    this.compressor = null;
    this.analyser = null;

    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      if (ctx.state !== "closed") {
        void ctx.close();
      }
    }
  }
}
