const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),ts=require("typescript");
require.extensions[".ts"]=(module,path)=>module._compile(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,path);
const {sessionMinutes,sessionBudget,turnTiming,phraseComplete,idleDue,makeSegmentDeduper,pcmSeconds,MAX_RECONNECTS}=require("../lib/interpreterSession.ts");
const {parseVoiceUsage}=require("../lib/voiceUsage.ts");
const {NextRequest}=require("next/server");
const route=require("../app/api/voice/session/route.ts");

test("family duration choices, network audio accounting and idle pause are bounded",()=>{
  for(const duration of [15,30,60,120])assert.equal(sessionMinutes(duration),duration);
  for(const invalid of [0,5,121,"60",null,Infinity])assert.equal(sessionMinutes(invalid),null);
  assert.equal(pcmSeconds(32000),1);assert.equal(pcmSeconds(3200),.1);
  assert.equal(idleDue(180000,0,false),true);
  assert.equal(idleDue(179999,0,false),false);
  assert.equal(idleDue(250000,0,true),false);
  assert.equal(MAX_RECONNECTS,2);
});
test("family echo recovery is longer, phrase grouping is faster, multilingual punctuation supported",()=>{
  assert(turnTiming("family").echoMs>turnTiming("pair").echoMs);
  assert(turnTiming("pair").groupMs<650&&turnTiming("family").groupMs<650);
  for(const s of ["How are you?", "Guten Abend!", "こんにちは。", "你好！","C’est bien.”"])assert(phraseComplete(s));
  assert(!phraseComplete("What would you"));
});
test("quota caps duration, distinguishes voice modes, unknown limits and provider check failures",()=>{
  const u=parseVoiceUsage({character_count:100,character_limit:1000,speech_to_text_minutes_count:50,speech_to_text_minutes_limit:60,speech_to_speech_minutes_count:2,speech_to_speech_minutes_limit:120});
  assert.equal(sessionBudget(u,"auto",60).maxSeconds,600);
  assert.equal(sessionBudget(u,"direct",120).maxSeconds,118*60);
  assert.equal(sessionBudget(parseVoiceUsage({speech_to_text_minutes_count:60,speech_to_text_minutes_limit:60}),"auto",15).allowed,false);
  assert.equal(sessionBudget(parseVoiceUsage({character_count:100,character_limit:100}),"auto",15).allowed,false);
  assert.equal(sessionBudget(parseVoiceUsage({api_key_character_count:100,api_key_character_limit:100}),"auto",15).allowed,false);
  assert.equal(sessionBudget(parseVoiceUsage({}),"auto",120).maxSeconds,7200);
  assert.equal(sessionBudget(null,"auto",120).allowed,false);
  assert.equal(sessionBudget(null,"auto",15).maxSeconds,900);
});
test("reconnection duplicate final segments never repeat a translation, identical later words survive",()=>{
  const fresh=makeSegmentDeduper(10); const one={text:"Yes",language:"en",start_time:10,end_time:500};
  assert(fresh(one));assert(!fresh({...one}));
  assert(fresh({...one,start_time:501,end_time:800}));
  assert(fresh({text:"Yes"}));assert(fresh({text:"Yes"}));
});
test("authenticated session preflight and reconnection use the proper provider methods, with no API key exposure",async()=>{
  const oldFetch=global.fetch,oldKey=process.env.DEEPL_VOICE_API_KEY,oldCode=process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE;
  const key="mock-key-only-for-test",code="mock-access-code-only";
  process.env.DEEPL_VOICE_API_KEY=key;process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE=code;
  let calls=[],usage={character_count:100,character_limit:1000,speech_to_text_minutes_count:50,speech_to_text_minutes_limit:60},usageStatus=200;
  global.fetch=async(input,opts)=>{
    const url=new URL(input);calls.push({url,method:opts.method,body:opts.body?JSON.parse(opts.body):null});
    assert.equal(opts.headers.Authorization,"DeepL-Auth-Key "+key);
    if(url.pathname==="/v2/usage")return new Response(JSON.stringify(usage),{status:usageStatus});
    if(url.pathname==="/v3/voice/realtime")return new Response(JSON.stringify({streaming_url:"wss://api.deepl.com/v3/voice/realtime/connect",token:"mock-fresh-token"}));
    throw Error("Unexpected provider URL");
  };
  const req=body=>new NextRequest("https://example.test/api/voice/session",{method:"POST",headers:{"Content-Type":"application/json","host":"example.test"},body:JSON.stringify(body)});
  try{
    let res=await route.POST(req({accessCode:"invalid",reconnectToken:"old"}));assert.equal(res.status,401);assert.equal(calls.length,0);
    res=await route.POST(req({accessCode:code,mode:"auto",source:"en",target:"de",durationMinutes:121}));assert.equal(res.status,400);assert.equal(calls.length,0);
    res=await route.POST(req({accessCode:code,mode:"auto",source:"en",target:"de",durationMinutes:60}));
    assert.equal(res.status,200);const session=await res.json();assert.equal(session.maxSeconds,600);assert.equal(session.token,"mock-fresh-token");assert(!JSON.stringify(session).includes(key));assert.deepEqual(calls.map(x=>x.method),["GET","POST"]);assert.equal(calls[1].body.source_language_mode,"auto");
    calls=[];usage={speech_to_text_minutes_count:60,speech_to_text_minutes_limit:60};
    res=await route.POST(req({accessCode:code,mode:"auto",source:"en",target:"de",durationMinutes:30}));assert.equal(res.status,456);assert.equal(calls.length,1);
    calls=[];usageStatus=503;
    res=await route.POST(req({accessCode:code,mode:"auto",source:"en",target:"de",durationMinutes:60}));assert.equal(res.status,503);assert.equal(calls.length,1);
    calls=[];res=await route.POST(req({accessCode:code,mode:"auto",source:"en",target:"de",durationMinutes:15}));assert.equal(res.status,200);assert.equal((await res.json()).maxSeconds,900);
    calls=[];res=await route.POST(req({accessCode:code,reconnectToken:"old+/=token"}));assert.equal(res.status,200);assert.equal(calls.length,1);assert.equal(calls[0].method,"GET");assert.equal(calls[0].url.searchParams.get("token"),"old+/=token");
    calls=[];res=await route.POST(req({accessCode:code,reconnectToken:""}));assert.equal(res.status,400);assert.equal(calls.length,0);
    calls=[];res=await route.POST(req({accessCode:code,mode:"fr-de"}));assert.equal(res.status,200);assert.equal(calls.length,1);assert.equal(calls[0].body.source_language,"fr");
  }finally{
    global.fetch=oldFetch;
    if(oldKey===undefined)delete process.env.DEEPL_VOICE_API_KEY;else process.env.DEEPL_VOICE_API_KEY=oldKey;
    if(oldCode===undefined)delete process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE;else process.env.LES_ZOUZOUS_VOICE_ACCESS_CODE=oldCode;
  }
});
