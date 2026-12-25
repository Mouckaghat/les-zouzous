const test=require("node:test"), assert=require("node:assert/strict"), fs=require("node:fs"), ts=require("typescript");
for(const ext of [".ts",".tsx"])require.extensions[ext]=(module,path)=>module._compile(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,path);
const {captionFeed,microphoneLevel,replaceCaption,ninjaStartBlocker,NINJA_HISTORY_LIMIT,NINJA_QUEUE_LIMIT,NINJA_CONCURRENCY}=require("../lib/ninjaCaptions.ts");
const {sessionBudget}=require("../lib/interpreterSession.ts");
const {parseVoiceUsage}=require("../lib/voiceUsage.ts");
const {sanitizePreferences}=require("../components/zouzousPreferences.ts");
const {NextRequest}=require("next/server");
const route=require("../app/api/voice/session/route.ts");
test("tentative caption appears immediately without creating a translation request; concluded captions retain order",()=>{
  let n=0;const feed=captionFeed("auto","fr",()=>++n);
  const partial=feed({tentative:[{text:"Guten",language:"de-DE"}]});
  assert.equal(partial.draft,"Guten");assert.equal(partial.draftLanguage,"de");assert.equal(partial.rows.length,0);
  const first={text:"Guten Abend.",language:"de",start_time:0,end_time:1000};
  const second={text:"How are you?",language:"en-US",start_time:1001,end_time:2000};
  const result=feed({concluded:[first,second],tentative:[{text:"Alles",language:"de"}]});
  assert.deepEqual(result.rows.map(r=>r.original),["Guten Abend.","How are you?"]);
  assert.deepEqual(result.rows.map(r=>r.status),["pending","pending"]);assert.equal(result.draft,"Alles");
  const translated=replaceCaption(result.rows,2,{status:"ready",translated:"Comment ça va ?"});
  assert.equal(translated[0].status,"pending");assert.equal(translated[1].translated,"Comment ça va ?");
  assert.equal(feed({concluded:[first,second]}).rows.length,0);
});
test("same-language and unidentified speech preserve original without unnecessary text translation",()=>{
  const feed=captionFeed("auto","fr",()=>1);
  const rows=feed({concluded:[{language:"fr",text:"Bonjour."},{language:"unknown",text:"Hello."}]}).rows;
  assert.deepEqual(rows.map(r=>r.status),["same","unavailable"]);
  const fixed=captionFeed("de","fr",()=>2);
  assert.equal(fixed({concluded:[{text:"Guten Morgen."}]}).rows[0].source,"de");
  const long="あ".repeat(2999)+"😀"+"終";
  const pieces=fixed({concluded:[{text:long}]}).rows;
  assert(pieces.every(r=>r.original.length<=3000));assert.equal(pieces.map(r=>r.original).join(""),long);
});
test("meter reflects measured PCM rather than an animation; queue/history remain bounded",()=>{
  assert.equal(microphoneLevel(new ArrayBuffer(3200)),0);
  const frame=new ArrayBuffer(3200),view=new DataView(frame);for(let i=0;i<1600;i++)view.setInt16(i*2,i%2?2000:-2000,true);
  assert(microphoneLevel(frame)>.4&&microphoneLevel(frame)<.6);
  assert(NINJA_HISTORY_LIMIT===120&&NINJA_QUEUE_LIMIT===18&&NINJA_CONCURRENCY===2);
});
test("Ninja settings persist only preferences and speech quota can remain usable after text cap",()=>{
  const p=sanitizePreferences({communicatorView:"ninja",ninjaTarget:"ja",ninjaSource:"de",transcript:"secret",accessCode:"secret"});
  assert.equal(p.communicatorView,"ninja");assert.equal(p.ninjaTarget,"ja");assert.equal(p.ninjaSource,"de");assert(!JSON.stringify(p).includes("secret"));
  const usage=parseVoiceUsage({character_count:100,character_limit:100,speech_to_text_minutes_count:50,speech_to_text_minutes_limit:60});
  assert.equal(sessionBudget(usage,"auto",15).allowed,false);
  const quota=sessionBudget(usage,"auto",15,false);assert.equal(quota.allowed,true);assert.equal(quota.maxSeconds,600);assert.equal(quota.translationAvailable,false);
});
test("Ninja sessions require authentication and bounded duration, request only speech transcription, support auto or fixed language",async()=>{
  const oldFetch=global.fetch, oldKey=process.env.DEEPL_VOICE_API_KEY,oldCode=process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE;
  process.env.DEEPL_VOICE_API_KEY="test-key";const code=process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE="mock-secret-only-for-test";
  let calls=[];
  global.fetch=async(input,opts)=>{const url=new URL(input);calls.push({path:url.pathname,body:opts.body?JSON.parse(opts.body):null});
    return new Response(JSON.stringify(url.pathname==="/v2/usage"?{character_count:100,character_limit:100,speech_to_text_minutes_count:0,speech_to_text_minutes_limit:100}:{streaming_url:"wss://api.deepl.com/voice",token:"test-token"}));};
  const req=body=>new NextRequest("https://example.test/api/voice/session",{method:"POST",headers:{"Content-Type":"application/json","host":"example.test"},body:JSON.stringify(body)});
  try{
    assert.equal((await route.POST(req({mode:"ninja",source:"auto",target:"fr",durationMinutes:15}))).status,401);
    assert.equal((await route.POST(req({mode:"ninja",accessCode:code,source:"auto",target:"fr"}))).status,400);
    assert.equal((await route.POST(req({mode:"ninja",accessCode:code,source:"x",target:"fr",durationMinutes:15}))).status,400);assert.equal(calls.length,0);
    for(const source of ["auto","de","fr"]){
      calls=[];const res=await route.POST(req({mode:"ninja",accessCode:code,source,target:"fr",durationMinutes:15}));
      assert.equal(res.status,200);const data=await res.json();assert.equal(data.maxSeconds,900);assert.equal(data.translationAvailable,false);
      assert.deepEqual(calls.map(c=>c.path),["/v2/usage","/v3/voice/realtime"]);
      const body=calls[1].body;assert.equal(body.source_language_mode,source==="auto"?"auto":"fixed");assert.equal(body.source_language,source==="auto"?undefined:source);assert(!("target_media_languages" in body));assert(!("target_languages" in body));
    }
  }finally{global.fetch=oldFetch;if(oldKey===undefined)delete process.env.DEEPL_VOICE_API_KEY;else process.env.DEEPL_VOICE_API_KEY=oldKey;if(oldCode===undefined)delete process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE;else process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE=oldCode;}
});

test("Ninja start checklist exposes every blocking condition and controls precede Start",()=>{
  assert.equal(ninjaStartBlocker(null,"",false),"checking");
  assert.equal(ninjaStartBlocker(false,"code",true),"configuration");
  assert.equal(ninjaStartBlocker(true,"  ",true),"code");
  assert.equal(ninjaStartBlocker(true,"code",false),"consent");
  assert.equal(ninjaStartBlocker(true,"code",true),null);
  const page=fs.readFileSync("components/CommunicatorNinja.tsx","utf8");
  assert(page.indexOf('id="ninja-code"')<page.indexOf('className="ninja-controls"'));
  assert(page.indexOf('id="ninja-consent"')<page.indexOf('className="ninja-controls"'));
  assert(page.includes('setError(blockerText)'));
  assert(page.includes('disabled={phase==="finishing"}'));
});
