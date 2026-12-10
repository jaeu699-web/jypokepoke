(function (global) {
  'use strict';

  class SoundFX {
    constructor() {
      this.enabled = localStorage.getItem('pokesplendor_sound') !== 'off';
      this.ctx = null;
    }

    ensureCtx() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    toggle() {
      this.enabled = !this.enabled;
      localStorage.setItem('pokesplendor_sound', this.enabled ? 'on' : 'off');
      if (this.enabled) this.click();
      return this.enabled;
    }

    tone(freq, dur, type = 'sine', gainVal = 0.08, delay = 0) {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    click() {
      this.tone(540, 0.07, 'triangle', 0.07);
    }

    tokens() {
      this.tone(520, 0.08, 'triangle', 0.07, 0);
      this.tone(660, 0.09, 'triangle', 0.07, 0.06);
    }

    reserve() {
      this.tone(440, 0.1, 'sine', 0.07, 0);
      this.tone(659, 0.14, 'sine', 0.08, 0.08);
    }

    catch() {
      this.tone(523.25, 0.1, 'triangle', 0.09, 0);
      this.tone(659.25, 0.1, 'triangle', 0.09, 0.09);
      this.tone(783.99, 0.16, 'triangle', 0.1, 0.18);
    }

    evolve() {
      const notes = [440, 554.37, 659.25, 880, 1046.5];
      notes.forEach((n, i) => this.tone(n, 0.18, 'triangle', 0.09, i * 0.075));
    }

    yourTurn() {
      this.tone(587.33, 0.09, 'sine', 0.06, 0);
      this.tone(880, 0.13, 'sine', 0.06, 0.08);
    }

    victory() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
      const times = [0, 0.11, 0.22, 0.34, 0.5, 0.62];
      notes.forEach((n, i) => this.tone(n, 0.22, 'triangle', 0.1, times[i]));
    }
  }

  global.SoundFX = new SoundFX();
})(window);
