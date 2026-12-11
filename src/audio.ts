export type ShowSound =
  | "start" | "buzz" | "answer" | "strike" | "steal" | "victory"
  | "drum" | "noise" | "fanfare" | "timer" | "timeup"
  | "captainIntro" | "teamIntro" | "duelIntro" | "roundEnd" | "applause" | "laugh" | "suspense";

export function createGameAudio() {
  let context: AudioContext | null = null;
  let master: GainNode | null = null;
  let enabled = false;
  let volume = 0.72;
  let noiseBuffer: AudioBuffer | null = null;

  const getContext = () => {
    if (!context) {
      context = new AudioContext();
      master = context.createGain();
      master.gain.value = volume;
      master.connect(context.destination);
    }
    return context;
  };

  const makeNoise = () => {
    const ctx = getContext();
    if (noiseBuffer) return noiseBuffer;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length * .18);
    noiseBuffer = buffer;
    return buffer;
  };

  const note = (frequency: number, at: number, duration: number, wave: OscillatorType = "triangle", peak = .16, endFrequency?: number) => {
    const ctx = getContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(Math.max(35, frequency), at);
    if (endFrequency) osc.frequency.exponentialRampToValueAtTime(Math.max(35, endFrequency), at + duration);
    gain.gain.setValueAtTime(.0001, at);
    gain.gain.exponentialRampToValueAtTime(Math.max(.001, peak), at + Math.min(.025, duration * .22));
    gain.gain.exponentialRampToValueAtTime(.0001, at + duration);
    osc.connect(gain);
    gain.connect(master!);
    osc.start(at);
    osc.stop(at + duration + .025);
  };

  const noise = (at: number, duration: number, peak = .13, frequency = 1200) => {
    const ctx = getContext();
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = makeNoise();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(frequency, at);
    filter.Q.value = .7;
    gain.gain.setValueAtTime(.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + .018);
    gain.gain.exponentialRampToValueAtTime(.0001, at + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master!);
    source.start(at);
    source.stop(at + duration + .03);
  };

  const patterns: Record<ShowSound, (at: number) => void> = {
    start: at => [[523,0,.16],[659,.16,.16],[784,.32,.2],[1047,.54,.42]].forEach(([f,s,d])=>note(f,at+s,d,"triangle",.12)),
    buzz: at => { note(740,at,.12,"square",.09,520); note(980,at+.13,.2,"square",.11,760); },
    answer: at => [[659,0,.13],[784,.12,.15],[988,.25,.2],[1318,.43,.34]].forEach(([f,s,d])=>note(f,at+s,d,"sine",.14)),
    strike: at => { note(190,at,.32,"sawtooth",.18,105); noise(at,.2,.09,420); note(125,at+.29,.36,"square",.13,72); },
    steal: at => [[392,0,.13],[494,.14,.13],[392,.28,.13],[587,.42,.18],[784,.62,.3]].forEach(([f,s,d])=>note(f,at+s,d,"square",.12)),
    victory: at => [[523,0,.2],[659,.2,.2],[784,.4,.2],[1047,.6,.26],[1318,.86,.62]].forEach(([f,s,d])=>note(f,at+s,d,"triangle",.16)),
    drum: at => { for(let i=0;i<16;i++) noise(at+i*.085,.065,.11,100+i*55); },
    noise: at => { noise(at,.18,.17,800); noise(at+.18,.22,.14,1500); note(260,at,.22,"sawtooth",.07,520); },
    fanfare: at => [[523,0,.14],[523,.16,.14],[523,.32,.14],[698,.5,.38],[587,.92,.14],[698,1.08,.14],[880,1.24,.62]].forEach(([f,s,d])=>note(f,at+s,d,"triangle",.15)),
    timer: at => note(1046,at,.12,"sine",.095),
    timeup: at => { note(880,at,.2,"square",.13,440); note(440,at+.22,.48,"sawtooth",.13,150); },
    captainIntro: at => { note(392,at,.22,"triangle",.12); note(523,at+.2,.22,"triangle",.13); note(659,at+.4,.4,"triangle",.15); noise(at+.4,.35,.06,1800); },
    teamIntro: at => { note(392,at,.22,"triangle",.11); note(494,at+.2,.22,"triangle",.12); note(587,at+.4,.22,"triangle",.13); note(784,at+.62,.52,"triangle",.15); noise(at+.62,.5,.055,1600); },
    duelIntro: at => { for(let i=0;i<5;i++) note(150+i*22,at+i*.17,.13,"sawtooth",.1); note(784,at+.95,.35,"square",.13); },
    roundEnd: at => { note(784,at,.16,"triangle",.12); note(659,at+.18,.16,"triangle",.12); note(523,at+.36,.42,"triangle",.14); },
    applause: at => { for(let i=0;i<18;i++) noise(at+i*.075,.09,.085,900+Math.random()*1500); },
    laugh: at => { [660,790,610,760,540].forEach((f,i)=>note(f,at+i*.13,.12,"square",.07,f*.72)); },
    suspense: at => { for(let i=0;i<6;i++) note(95+i*8,at+i*.28,.22,"sine",.11); note(660,at+1.7,.34,"triangle",.09,330); }
  };

  return {
    async enable() {
      const ctx = getContext();
      await ctx.resume();
      enabled = true;
      return true;
    },
    play(kind: string) {
      if (!enabled || !patterns[kind as ShowSound]) return;
      const ctx = getContext();
      patterns[kind as ShowSound](ctx.currentTime + .035);
    },
    setVolume(value: number) {
      volume = Math.max(0, Math.min(1, value));
      if (master && context) master.gain.setTargetAtTime(volume, context.currentTime, .025);
    },
    close() {
      enabled = false;
      if (context && context.state !== "closed") void context.close();
      context = null; master = null; noiseBuffer = null;
    }
  };
}
