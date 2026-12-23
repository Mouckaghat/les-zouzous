class ZouzousPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    this.phase = 0;
    this.previous = 0;
    this.initialized = false;
    this.frame = new Int16Array(1600);
    this.used = 0;
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input?.length) return true;
    for (let i = 0; i < input.length; i++) {
      const current = input[i];
      if (!this.initialized) { this.previous = current; this.initialized = true; }
      while (this.phase <= 0) {
        const frac = Math.max(0, Math.min(1, 1 + this.phase));
        const value = this.previous + (current - this.previous) * frac;
        this.frame[this.used++] = Math.round(Math.max(-1, Math.min(1, value)) * (value < 0 ? 32768 : 32767));
        if (this.used === this.frame.length) {
          // DeepL requires explicit little-endian PCM bytes.
          const bytes = new ArrayBuffer(this.frame.length * 2);
          const view = new DataView(bytes);
          for (let n = 0; n < this.frame.length; n++) view.setInt16(n * 2, this.frame[n], true);
          this.port.postMessage(bytes, [bytes]);
          this.used = 0;
        }
        this.phase += this.step;
      }
      this.phase -= 1;
      this.previous = current;
    }
    return true;
  }
}
registerProcessor("zouzous-pcm-capture", ZouzousPcmCapture);
