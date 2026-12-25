const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),ts=require("typescript");
require.extensions[".ts"]=(module,path)=>module._compile(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,path);
const {immersionTimeline,estimatedStreamLag,microphoneConstraints,audioOffset,focusedCues}=require("../lib/ninjaImmersion.ts");
const {sessionBudget}=require("../lib/interpreterSession.ts");
const {parseVoiceUsage}=require("../lib/voiceUsage.ts");
const {sanitizePreferences}=require("../components/zouzousPreferences.ts");
const {NextRequest}=require("next/server");
const route=require("../app/api/voice/session/route.ts");
const segment=(text,start_time,end_time,language)=>({text,start_time,end_time,language});
test("progressive native subtitles use timestamps; a late target pairs to its own earlier original",()=>{
  const feed=immersionTimeline("sv","fr");
  const a=segment("Vi öppnar fönstret.",0,1000,"sv");
  const b=segment("Det är kallt ute.",1200,2400,"sv");
  feed.update("source",{concluded:[a],tentative:[segment("Det är",1200,1800,"sv")]});
  assert.equal(feed.cues().length,2);assert.equal(feed.cues()[1].originalDraft,true);
  feed.update("source",{concluded:[b],tentative:[]});
  // Translation for the earlier line arrives after the second original.
  feed.update("target",{language:"fr",tentative:[segment("Nous ouvrons",0,900)]});
  assert.equal(feed.cues()[0].translation,"Nous ouvrons");assert.equal(feed.cues()[0].translationDraft,true);
  assert.equal(feed.cues()[1].translation,"");
  feed.update("target",{language:"fr",concluded:[segment("Nous ouvrons la fenêtre.",0,1000)],tentative:[]});
  assert.equal(feed.cues()[0].translation,"Nous ouvrons la fenêtre.");
  assert.equal(feed.cues()[0].translationDraft,false);
  feed.update("source",{concluded:[a,b],tentative:[]});
  assert.equal(feed.cues().length,2);
});
test("cross-boundary translations group overlapping source spans once; independent gaps stay unmatched",()=>{
  const feed=immersionTimeline("auto","de");
  feed.update("target",{language:"de",concluded:[segment("Ein Satz.",0,2000)]});
  assert.equal(feed.cues()[0].original,""); // target-only, not falsely matched
  feed.update("source",{concluded:[segment("One",0,900,"en"),segment("sentence.",900,2000,"en"),segment("Afterward.",2500,3500,"en")]});
  const cues=feed.cues();assert.equal(cues.length,2);
  assert.equal(cues[0].original,"One sentence.");assert.equal(cues[0].translation,"Ein Satz.");
  assert.equal(cues[1].translation,"");
  assert.equal(feed.update("target",{language:"fr",concluded:[segment("Unexpected",2500,3500)]}),false);
  assert.equal(feed.cues()[1].translation,"");
});
test("same language, missing timestamps, replacement drafts and bounded history do not invent synchronized content",()=>{
  const feed=immersionTimeline("fr","fr");
  feed.update("source",{tentative:[segment("Bonjour",0,500,"fr")]});
  feed.update("source",{tentative:[segment("Bonsoir",0,600,"fr")]});
  assert.equal(feed.cues()[0].original,"Bonsoir");assert.equal(feed.cues()[0].same,true);
  feed.update("source",{concluded:[{text:"Sans temps",language:"fr"}],tentative:[]});
  assert.equal(feed.cues()[0].start,undefined);
  feed.update("source",{concluded:Array.from({length:160},(_,i)=>segment("Phrase "+i,(i+1)*2000,(i+1)*2000+800,"fr"))});
  assert(feed.cues().length<=120);
});
test("focus retains most recent translated cue behind newer originals; audio timestamps and capture profiles are honest",()=>{
  const cues=Array.from({length:7},(_,i)=>({key:String(i),original:"item "+i,translation:i===1?"matched":"",same:false}));
  assert.deepEqual(focusedCues(cues).map(x=>x.key),["1","4","5","6"]);
  assert.equal(audioOffset(62500),"1:02");assert.equal(audioOffset(undefined),"—");
  assert.equal(estimatedStreamLag(10,8500),1.5);assert.equal(estimatedStreamLag(3,4000),undefined);
  assert.equal(microphoneConstraints("conversation").noiseSuppression,true);
  assert.equal(microphoneConstraints("immersion").noiseSuppression,false);
  assert.equal(microphoneConstraints("immersion").echoCancellation,false);
  assert.equal(sanitizePreferences({ninjaProfile:"immersion"}).ninjaProfile,"immersion");
  assert.equal(sanitizePreferences({ninjaProfile:"invalid"}).ninjaProfile,"conversation");
});
test("Immersion uses speech minutes and requests one text target, never synthesized audio or ordinary text-translation quota",async()=>{
  const oldFetch=global.fetch,oldKey=process.env.DEEPL_VOICE_API_KEY,oldCode=process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE;
  process.env.DEEPL_VOICE_API_KEY="test-key";const code=process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE="mock-secret-only-for-test";
  let calls=[];
  let usage={character_count:100,character_limit:100,speech_to_text_minutes_count:50,speech_to_text_minutes_limit:60,speech_to_speech_minutes_count:60,speech_to_speech_minutes_limit:60};
  global.fetch=async(input,opts)=>{const u=new URL(input);calls.push({path:u.pathname,body:opts.body?JSON.parse(opts.body):null});return new Response(JSON.stringify(u.pathname==="/v2/usage"?usage:{streaming_url:"wss://api.deepl.com/voice",token:"test-token"}));};
  const req=body=>new NextRequest("https://example.test/api/voice/session",{method:"POST",headers:{"Content-Type":"application/json","host":"example.test"},body:JSON.stringify(body)});
  const base={mode:"immersion",source:"sv",target:"fr",durationMinutes:15};
  try{
    assert.equal((await route.POST(req(base))).status,401);
    assert.equal((await route.POST(req({...base,accessCode:code,durationMinutes:300}))).status,400);assert.equal(calls.length,0);
    for(const source of ["sv","auto","fr"]){
      calls=[];const res=await route.POST(req({...base,source,accessCode:code}));assert.equal(res.status,200);const data=await res.json();assert.equal(data.maxSeconds,600);assert(!data.usageWarning.includes("Text translation limit"));
      assert.deepEqual(calls.map(c=>c.path),["/v2/usage","/v3/voice/realtime"]);
      const body=calls[1].body;assert.equal(body.source_language_mode,source==="auto"?"auto":"fixed");assert.equal(body.source_language,source==="auto"?undefined:source);
      assert.deepEqual(body.target_languages,source==="fr"?undefined:["fr"]);assert(!("target_media_languages" in body));assert(!("target_media_voice" in body));
    }
    usage={...usage,speech_to_text_minutes_count:60};calls=[];assert.equal((await route.POST(req({...base,accessCode:code}))).status,456);assert.equal(calls.length,1);
  }finally{global.fetch=oldFetch;if(oldKey===undefined)delete process.env.DEEPL_VOICE_API_KEY;else process.env.DEEPL_VOICE_API_KEY=oldKey;if(oldCode===undefined)delete process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE;else process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE=oldCode;}
});
