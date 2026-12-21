// WebAudio sound for Ember Isles Rescue: a throttle-tracking engine hum built from
// oscillators + filtered noise, and synthesized chimes/thuds for every mission event.
// No audio files — everything is generated, so the game stays fully offline.

export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineGain = null;
  let propGain = null;
  let muted = false;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 62;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter).connect(engineGain).connect(ctx.destination);
    engineOsc.start();

    // Propeller wash: looped noise through a bandpass, chopped by an LFO.
    const noiseLen = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 640;
    band.Q.value = 0.7;
    propGain = ctx.createGain();
    propGain.gain.value = 0;
    noise.connect(band).connect(propGain).connect(ctx.destination);
    noise.start();
    return true;
  }

  function tone(freq, dur, type = 'sine', vol = 0.16, when = 0, slideTo = null) {
    if (!ctx || muted) return;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function thud(vol = 0.3, dur = 0.35) {
    if (!ctx || muted) return;
    tone(74, dur, 'sine', vol, 0, 38);
    tone(150, dur * 0.5, 'triangle', vol * 0.4, 0, 70);
  }

  return {
    /** Call from a user gesture (click / key) so the browser allows audio. */
    unlock() { ensure(); },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (engineGain) engineGain.gain.value = 0;
      if (propGain) propGain.gain.value = 0;
      return muted;
    },
    /** Engine pitch and wash follow throttle and airspeed every frame. */
    update(throttle, speed, flying) {
      if (!ctx || muted) return;
      const t = ctx.currentTime;
      const rpm = flying ? 0.35 + throttle * 0.65 : 0.18;
      engineOsc.frequency.setTargetAtTime(48 + rpm * 74, t, 0.09);
      engineGain.gain.setTargetAtTime(flying ? 0.028 + throttle * 0.05 : 0.012, t, 0.12);
      propGain.gain.setTargetAtTime(flying ? 0.008 + (speed / 80) * 0.03 : 0.004, t, 0.15);
    },
    /** One-shot cues named by flight.js events. */
    play(event) {
      if (!ensure() || muted) return;
      switch (event) {
        case 'ring': tone(880, 0.28, 'sine', 0.18); tone(1318, 0.34, 'sine', 0.14, 0.07); break;
        case 'ringCenter':
          [880, 1174, 1568].forEach((f, i) => tone(f, 0.32, 'sine', 0.16, i * 0.07));
          break;
        case 'drop': tone(620, 0.5, 'sine', 0.12, 0, 210); break;
        case 'podHit': [659, 880, 1108].forEach((f, i) => tone(f, 0.36, 'triangle', 0.18, i * 0.09)); break;
        case 'podNear': tone(587, 0.3, 'triangle', 0.15); tone(880, 0.34, 'triangle', 0.13, 0.1); break;
        case 'podMiss': tone(330, 0.4, 'triangle', 0.13, 0, 196); break;
        case 'scrape': thud(0.34, 0.4); tone(190, 0.3, 'sawtooth', 0.06, 0, 90); break;
        case 'flap': tone(240, 0.14, 'triangle', 0.1, 0, 330); break;
        case 'sortie': [523, 659, 784].forEach((f, i) => tone(f, 0.4, 'triangle', 0.16, i * 0.11)); break;
        case 'win': [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.55, 'triangle', 0.18, i * 0.13)); break;
        case 'crash': thud(0.5, 0.9); tone(120, 0.9, 'sawtooth', 0.1, 0, 40); break;
        case 'click': tone(740, 0.09, 'sine', 0.1); break;
        default: break;
      }
    },
  };
}
