const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
require.extensions['.ts']=(module,path)=>module._compile(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,path);
const {runAcademySession,voiceCommand,ratingCommand,recognizedTextMatches,studyWords,ACADEMY_MAX_TURNS,ACADEMY_SESSION_MS}=require('../lib/academyVoiceSession.ts');
const {parseStudyQuestion}=require('../lib/zouzousVocabulary.ts');
const config={source:'en',target:'ja',mode:'ask'};
const word={id:'one',term:'こんにちは',language:'ja',meaning:'Hello',meaningLanguage:'en',note:'A greeting',aliases:[],addedAt:100,reviewedAt:0,dueAt:100,stage:0};
const attieke={...word,id:'two',term:'Attiéké',language:'fr',meaning:'Cassava dish',aliases:['Achieke'],note:''};
function harness(questions,words=[word,attieke],ratings=[]){
 const events=[],states=[],writes=[],drafts=[],calls=[];
 let listening=false,speaking=false;
 const d={
  listen:async(lang)=>{assert(!listening&&!speaking,'mic and voice must never overlap');listening=true;events.push(['listen',lang]);await Promise.resolve();listening=false;return questions.shift()??'';},
  speak:async(part)=>{assert(!listening&&!speaking,'playback and mic must never overlap');speaking=true;events.push(['speak',part.lang,part.text]);await Promise.resolve();speaking=false;},
  getWords:async(refresh)=>{assert(!listening&&!speaking);events.push(['load',refresh]);return words;},
  translate:async(text,from,to)=>{assert(!listening&&!speaking);calls.push([text,from,to]);return '予約';},
  teach:draft=>drafts.push(draft),
  rate:async(w,r)=>{writes.push([w.id,r]);return true;},
  chooseRating:async(lang)=>{assert(!listening&&!speaking);events.push(['rating',lang]);return ratings.shift()??null;},
  state:patch=>states.push(patch)
 };return {d,events,states,writes,drafts,calls};
}
test('hands-free translates automatically, speaks selected language, repeats without extra charge, then stops',async()=>{
 const h=harness(['Hey Les Zouzous, how do you say appointment in Japanese?','Repeat answer','Stop session']);
 await runAcademySession(config,h.d,new AbortController().signal);
 assert.deepEqual(h.calls,[['appointment','en','ja']]);
 assert.deepEqual(h.events.filter(e=>e[0]==='speak'),[['speak','ja','予約'],['speak','ja','予約']]);
 assert.equal(h.states.at(-1).phase,'finished');assert.deepEqual(h.writes,[]);
});
test('memory recall refreshes saved words and speaks original and explanation, never translates or invents',async()=>{
 const h=harness(['Do you remember what Achieke means?','What does not-saved mean?','stop session']);
 await runAcademySession(config,h.d,new AbortController().signal);
 assert.deepEqual(h.calls,[]);assert.deepEqual(h.events.filter(e=>e[0]==='load'),[['load',true],['load',true]]);
 assert(h.events.some(e=>e[0]==='speak'&&e[1]==='fr'&&e[2]==='Attiéké'));assert(h.events.some(e=>e[2]==='Cassava dish'));assert(h.events.some(e=>e[2]==='This word is not in your notebook yet.'));
 assert.equal(parseStudyQuestion('Do you remember what Attiéké means?').phrase,'Attiéké');
});
test('spoken teaching only prepares a draft, never writes automatically or translates',async()=>{
 const h=harness(['Remember that Attiéké means cassava dish']);
 await runAcademySession(config,h.d,new AbortController().signal);
 assert.equal(h.drafts[0].term,'Attiéké');assert.equal(h.drafts[0].meaning,'cassava dish');assert.deepEqual(h.writes,[]);assert.deepEqual(h.calls,[]);
});
test('practice speaks in study language, listens in study language, rates only explicit choices',async()=>{
 const h=harness(['こんにちは'],[word,attieke],['known']);
 await runAcademySession({...config,mode:'practice'},h.d,new AbortController().signal);
 assert.deepEqual(h.events.filter(e=>e[0]==='listen'),[['listen','ja']]);assert(h.events.some(e=>e[0]==='speak'&&e[1]==='ja'&&e[2]===word.term));assert.deepEqual(h.writes,[['one','known']]);
 assert(h.states.some(s=>s.comparison==='The recognized text matches.'));
 assert.deepEqual(h.calls,[]);
});
test('practice skip and stop cause no write; different recognized text is not an accent score',async()=>{
 for(const r of ['skip','stop',null]){
   const h=harness(['こんばんは'],[word],[r]);
   await runAcademySession({...config,mode:'practice'},h.d,new AbortController().signal);
   assert.equal(h.writes.length,0);assert(h.states.some(s=>s.comparison?.includes('text differs')));
 }
});
test('practice with no words finishes without using the microphone; overdue words first',async()=>{
 const h=harness([],[attieke]);await runAcademySession({...config,mode:'practice'},h.d,new AbortController().signal);
 assert.equal(h.events.filter(e=>e[0]==='listen').length,0);assert.equal(h.states.at(-1).phase,'finished');
 assert.deepEqual(studyWords([{...word,id:'later',dueAt:99999},word], 'ja',1000).map(w=>w.id),['one','later']);
});
test('two empty captures pause, and maximum turn budget is enforced',async()=>{
 const h=harness(['','']);await runAcademySession(config,h.d,new AbortController().signal);assert.equal(h.states.at(-1).phase,'paused');assert.equal(h.events.filter(e=>e[0]==='listen').length,2);
 const full=harness(Array(100).fill('hello'));await runAcademySession(config,full.d,new AbortController().signal);
 assert.equal(full.calls.length,ACADEMY_MAX_TURNS);assert.equal(ACADEMY_SESSION_MS,600000);assert.equal(full.states.at(-1).phase,'finished');
});
test('abort during translation prevents playback and any additional microphone turn',async()=>{
 const c=new AbortController(),h=harness(['hello','next']);h.d.translate=async()=>{c.abort();return 'late result';};
 await assert.rejects(runAcademySession(config,h.d,c.signal),/stopped/);
 assert.equal(h.events.filter(e=>e[0]==='speak').length,0);assert.equal(h.events.filter(e=>e[0]==='listen').length,1);
});
test('abort during notebook refresh prevents recall playback and later translation',async()=>{
 const c=new AbortController(),h=harness(['what does Achieke mean?']);h.d.getWords=async()=>{c.abort();return [attieke];};
 await assert.rejects(runAcademySession(config,h.d,c.signal),/stopped/);assert.equal(h.events.filter(e=>e[0]==='speak').length,0);assert.equal(h.calls.length,0);
});
test('voice commands are exact, multilingual and do not turn normal sentences into commands',()=>{
 assert.equal(voiceCommand('Hey Les Zouzous, stop session!'),'stop');assert.equal(voiceCommand('Sitzung beenden.'),'stop');assert.equal(voiceCommand('RéPète la réponse!'),'repeat');
 assert.equal(voiceCommand('How do you say stop session in Japanese?'),null);
 assert.equal(ratingCommand('Je le savais.'),'known');assert.equal(ratingCommand('Noch einmal!'),'again');assert.equal(ratingCommand('Passer'),'skip');assert.equal(ratingCommand('I think I knew it yesterday'),null);
 assert(recognizedTextMatches('こんにちは！','こんにちは'));assert(recognizedTextMatches('Bonjour !','BONJOUR'));assert(!recognizedTextMatches('Attiéké','Attieke'));assert(!recognizedTextMatches('',''));
});
test('failed save stops review session, does not move to more words',async()=>{
 const h=harness(['こんにちは','さようなら'],[word,{...word,id:'next',term:'さようなら'}],['known','known']);
 h.d.rate=async()=>false;await runAcademySession({...config,mode:'practice'},h.d,new AbortController().signal);
 assert.equal(h.states.at(-1).phase,'paused');assert.equal(h.events.filter(e=>e[0]==='listen').length,1);
});
