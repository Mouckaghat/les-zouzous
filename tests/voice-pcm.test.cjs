const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');
for(const sampleRate of [16000,44100,48000]) test(`microphone ${sampleRate} Hz → 16kHz PCM`, ()=> {
  let Worklet; const frames=[];
  vm.runInNewContext(readFileSync('public/zouzous-pcm-worklet.js','utf8'), {
    sampleRate, AudioWorkletProcessor:class { constructor(){this.port={postMessage:b=>frames.push(b)};} },
    registerProcessor:(_,cls)=>Worklet=cls,Int16Array,ArrayBuffer,DataView,Math,
  });
  const worklet=new Worklet();
  for(let i=0;i<sampleRate;i+=128) worklet.process([[new Float32Array(Math.min(128,sampleRate-i)).fill(.25)]]);
  assert.equal(frames.length,10);
  for(const b of frames){assert.equal(b.byteLength,3200);assert(Math.abs(new DataView(b).getInt16(100,true)-8192)<=1);}
});
