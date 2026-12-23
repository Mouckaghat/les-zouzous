const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
require.extensions['.ts']=(module,path)=>module._compile(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,path);
const {recognizeOnce}=require('../components/academySpeech.ts');
let last;
class Recognition{
 constructor(){last=this;this.stops=0;}
 start(){this.started=true;}
 stop(){this.stops++;}
 result(text){this.onresult?.({results:[[{transcript:text}]]});}
 end(){this.onend?.();}
}
function env(){global.window={SpeechRecognition:Recognition,setTimeout,clearTimeout};}
test('recognition resolves only after microphone end, not result; duplicate stop is ignored',async()=>{
 env();const signal=new AbortController().signal,control={};let resolved=false;
 const p=recognizeOnce('ja',signal,control).then(v=>{resolved=true;return v;});
 assert.equal(last.lang,'ja-JP');assert(last.started);last.result('こんにちは');
 await Promise.resolve();assert.equal(resolved,false);assert.equal(last.stops,1);
 control.stop();assert.equal(last.stops,1);last.end();assert.equal(await p,'こんにちは');assert.equal(control.stop,undefined);
});
test('manual review choice can request clean mic stop and wait for end',async()=>{
 env();const signal=new AbortController().signal,control={};let done=false;
 const p=recognizeOnce('fr',signal,control).then(v=>{done=true;return v;});
 control.stop();await Promise.resolve();assert(!done);assert.equal(last.stops,1);last.end();assert.equal(await p,'');
});
test('session cancellation detaches recognition handlers and ignores late results',async()=>{
 env();const c=new AbortController();const p=recognizeOnce('en',c.signal);const stale=last.onresult;
 c.abort();assert.equal(last.stops,1);assert.equal(last.onresult,null);stale({results:[[{transcript:'late result'}]]});await assert.rejects(p,/stopped/);
});
test('permission failure pauses instead of generating an answer',async()=>{
 env();const p=recognizeOnce('de',new AbortController().signal);
 last.onerror({error:'not-allowed'});last.end();await assert.rejects(p,/not-allowed/);
});
