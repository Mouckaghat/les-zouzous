const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),ts=require("typescript"),{randomBytes}=require("node:crypto");
require.extensions[".ts"]=(module,path)=>module._compile(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,path);
const {roomAction,inspectInvitation}=require("../lib/roomService.ts");
const token=()=>randomBytes(32).toString("base64url"),msgId=()=>randomBytes(16).toString("hex");
function harness(){
  let state=null,now=100000,translations=[],failTranslate=false;
  const store={read:async id=>state?.id===id?structuredClone(state):null,insert:async r=>{if(state)return false;state=structuredClone(r);return true;},cas:async(before,next)=>{if(state?.version!==before.version)return false;state=structuredClone(next);return true;}};
  const deps={store,now:()=>now,translate:async(text,source,target)=>{translations.push({text,source,target});if(failTranslate)throw Error("Provider failed");return "translation: "+text;}};
  const create=(extra={},authorized=true)=>roomAction({action:"create",source:"en",target:"de",language:"en",name:"Host",duration:30,consent:true,...extra},deps,authorized);
  const act=(body)=>roomAction(body,deps);
  return{store,deps,create,act,translations,tick:ms=>now+=ms,now:()=>now,fail:()=>failTranslate=true,raw:()=>state};
}
async function join(h,host,name="Guest",language="de",memberToken=token()){const result=await h.act({action:"join",id:host.id,invite:host.invite,token:memberToken,name,language,consent:true});return{result,credentials:{id:host.id,token:memberToken}};}
test("only owner can create, duration/pair/consent validation and invitation redaction",async()=>{
 const h=harness();
 assert.equal((await h.create({},false)).status,401);
 assert.equal((await h.create({duration:120})).status,400);
 assert.equal((await h.create({target:"en"})).status,400);
 assert.equal((await h.create({consent:false})).status,400);
 const x=await h.create();assert.equal(x.status,200);
 const {room,credentials}=x.body;assert.equal(room.members.length,1);assert.equal(room.me.host,true);
 assert(!JSON.stringify(room).includes(credentials.token));assert(!JSON.stringify(h.raw()).includes(credentials.token));
 assert(!JSON.stringify(h.raw()).includes(credentials.invite));
 const inspect=await inspectInvitation(credentials.id,credentials.invite,h.store,h.now());assert.equal(inspect.status,200);assert.deepEqual(Object.keys(inspect.body).sort(),["expiresAt","languages"]);
 assert.equal((await inspectInvitation(credentials.id,token(),h.store,h.now())).status,403);
 assert.equal((await h.act({action:"poll",id:credentials.id,token:token()})).status,403);
});
test("eight people join with different languages; link does not grant host authority",async()=>{
 const h=harness();const {credentials}= (await h.create()).body;
 let first;
 for(let i=0;i<7;i++){const g=await join(h,credentials,"Guest "+i,i%2?"en":"de");assert.equal(g.result.status,200);if(!i)first=g.credentials;}
 assert.equal((await join(h,credentials,"Extra")).result.status,409);
 const p=await h.act({action:"poll",...first});assert.equal(p.body.room.members.length,8);assert(!JSON.stringify(p.body).includes("inviteHash"));
 assert.equal((await h.act({action:"close",...first})).status,403);
 assert.equal((await h.act({action:"leave",...first})).status,200);
 assert.equal((await join(h,credentials,"Replacement")).result.status,200);
});
test("simulated English and German guests see same translation; message idempotency and no duplicate charges",async()=>{
 const h=harness();const {credentials}= (await h.create()).body;const guest=(await join(h,credentials)).credentials;
 const sendBody={action:"send",...credentials,messageId:msgId(),text:"Good evening"};
 let x=await h.act(sendBody);assert.equal(x.status,200);assert.equal(x.body.room.messages[0].target,"de");
 x=await h.act(sendBody);assert.equal(x.status,200);assert.equal(h.translations.length,1);
 x=await h.act({action:"poll",...guest});assert.equal(x.body.room.messages[0].translated,"translation: Good evening");
 x=await h.act({action:"send",...guest,messageId:msgId(),text:"Guten Abend"});assert.equal(x.status,200);assert.equal(x.body.room.messages[1].target,"en");
 assert.deepEqual(h.translations.map(x=>[x.source,x.target]),[["en","de"],["de","en"]]);
 assert.equal((await h.act({...sendBody,messageId:msgId()})).status,429);
});
test("simultaneous sends and joins preserve independent messages via CAS",async()=>{
 const h=harness();const {credentials}= (await h.create()).body;
 const [g1,g2]=await Promise.all([join(h,credentials,"One"),join(h,credentials,"Two")]);assert.equal(g1.result.status,200);assert.equal(g2.result.status,200);
 const both=await Promise.all([h.act({action:"send",...g1.credentials,messageId:msgId(),text:"Eins"}),h.act({action:"send",...g2.credentials,messageId:msgId(),text:"Zwei"})]);
 assert(both.every(x=>x.status===200));const v=(await h.act({action:"poll",...credentials})).body.room;
 assert.equal(v.members.length,3);assert.equal(v.messages.length,2);assert.equal(v.usedChars,8);assert.equal(h.translations.length,2);
});
test("provider failure counts reservation, invalid/oversized messages do not call provider",async()=>{
 const h=harness();const {credentials}= (await h.create()).body;
 assert.equal((await h.act({action:"send",...credentials,messageId:msgId(),text:"x".repeat(601)})).status,400);
 assert.equal(h.translations.length,0);h.fail();const x=await h.act({action:"send",...credentials,messageId:msgId(),text:"failure"});assert.equal(x.status,502);
 assert.equal(x.body.room.messages[0].status,"failed");assert.equal(x.body.room.usedChars,7);
});
test("server-side character and phrase caps block further DeepL calls; expiry and host close clear access",async()=>{
 const h=harness();const {credentials}= (await h.create()).body;
 let x;for(let i=0;i<34;i++){h.tick(3000);x=await h.act({action:"send",...credentials,messageId:msgId(),text:"x".repeat(600)});}
 assert.equal(x.status,429);assert.equal(h.translations.length,33);
 const g=(await join(h,credentials)).credentials;assert.equal((await h.act({action:"close",...credentials})).status,200);assert.equal(h.raw().messages.length,0);
 assert.equal((await h.act({action:"poll",...g})).status,410);
 const h2=harness();const c=(await h2.create({duration:15})).body.credentials;h2.tick(15*60000);assert.equal((await h2.act({action:"poll",...c})).status,410);
});
const {roomCaption,roomTargetLanguages,roomTranslationCost,ROOM_MAX_CHARS}=require("../lib/roomTypes.ts");
test("multilingual room supports eight people with eight distinct languages and routes each phrase",async()=>{
 const h=harness();const {room,credentials}= (await h.create({mode:"multi",language:"en",source:undefined,target:undefined})).body;
 assert.equal(room.mode,"multi");assert.equal(room.languages.length,10);
 const invitation=await inspectInvitation(credentials.id,credentials.invite,h.store,h.now());
 assert.equal(invitation.body.mode,"multi");assert.equal(invitation.body.languages.length,10);
 const guests=[];
 for(const language of ["de","fr","sv","ja","ko","ru","zh"]){const g=await join(h,credentials,"Guest "+language,language);assert.equal(g.result.status,200);guests.push(g.credentials);}
 assert.equal((await join(h,credentials,"Ninth","es")).result.status,409);
 h.deps.translate=async(text,source,target)=>{h.translations.push({text,source,target});return target+":"+text;};
 const msg={action:"send",...credentials,messageId:msgId(),text:"Hello"};
 const sent=await h.act(msg);assert.equal(sent.status,200);
 assert.equal(h.translations.length,7);assert.equal(sent.body.room.usedChars,35);
 const message=sent.body.room.messages[0];assert.equal(roomCaption(message,"en"),"Hello");
 assert.deepEqual(Object.keys(message.translations).sort(),["de","fr","ja","ko","ru","sv","zh"]);
 for(let i=0;i<guests.length;i++){const response=await h.act({action:"poll",...guests[i]});const g=response.body.room;assert.equal(roomCaption(g.messages[0],g.me.language),g.me.language+":Hello");}
 assert.equal((await h.act(msg)).status,200);assert.equal(h.translations.length,7);
});
test("same-language guests share one result; no charge without another joined language",async()=>{
 const h=harness();const {credentials}= (await h.create({mode:"multi",language:"en"})).body;
 const g1=await join(h,credentials,"Same","en");
 let x=await h.act({action:"send",...credentials,messageId:msgId(),text:"Hi"});
 assert.equal(x.status,200);assert.equal(x.body.room.usedChars,0);assert.equal(h.translations.length,0);assert.equal(roomCaption(x.body.room.messages[0],"en"),"Hi");
 await join(h,credentials,"German A","de");await join(h,credentials,"German B","de");
 h.tick(3000);x=await h.act({action:"send",...credentials,messageId:msgId(),text:"Evening"});
 assert.equal(x.status,200);assert.equal(h.translations.length,1);assert.equal(x.body.room.usedChars,7);
 assert.equal((await h.act({action:"poll",...g1.credentials})).status,200);
});
test("partial provider failure does not discard successful languages or read wrong-language speech",async()=>{
 const h=harness();const {credentials}= (await h.create({mode:"multi"})).body;
 await join(h,credentials,"DE","de");await join(h,credentials,"FR","fr");
 h.deps.translate=async(text,source,target)=>{h.translations.push({text,source,target});if(target==="fr")throw Error("Provider failure");return "Guten Abend";};
 const x=await h.act({action:"send",...credentials,messageId:msgId(),text:"Good evening"});
 assert.equal(x.status,200);assert(x.body.warning);const m=x.body.room.messages[0];
 assert.equal(roomCaption(m,"de"),"Guten Abend");assert.equal(roomCaption(m,"fr"),null);assert.equal(roomCaption(m,"en"),"Good evening");
 assert.deepEqual(m.failedTargets,["fr"]);assert.equal(x.body.room.usedChars,24);assert.equal(h.translations.length,2);
});
test("late join does not retranslate history or falsely display another language",async()=>{
 const h=harness();const {credentials}= (await h.create({mode:"multi"})).body;
 await join(h,credentials,"DE","de");
 const x=await h.act({action:"send",...credentials,messageId:msgId(),text:"Hello"});assert.equal(x.status,200);
 const g=await join(h,credentials,"JP","ja");assert.equal(g.result.status,200);assert.equal(roomCaption(g.result.body.room.messages[0],"ja"),null);
 assert.equal(h.translations.length,1);h.tick(3000);
 const y=await h.act({action:"send",...credentials,messageId:msgId(),text:"Welcome"});
 assert.equal(y.status,200);assert.equal(h.translations.length,3);
 assert.equal(roomCaption(y.body.room.messages[1],"ja"),"translation: Welcome");
});
test("weighted room budget reserves all targets atomically and never overshoots on rejected sends",async()=>{
 const h=harness();const {credentials}= (await h.create({mode:"multi"})).body;
 for(const l of ["de","fr","sv","ja","ko"])await join(h,credentials,l,l);
 for(let i=0;i<6;i++){h.tick(3000);const x=await h.act({action:"send",...credentials,messageId:msgId(),text:"x".repeat(600)});assert.equal(x.status,200);}
 assert.equal(h.raw().usedChars,18000);assert.equal(h.translations.length,30);
 h.tick(3000);const rejected=await h.act({action:"send",...credentials,messageId:msgId(),text:"x".repeat(600)});
 assert.equal(rejected.status,429);assert.equal(h.raw().usedChars,18000);assert.equal(h.translations.length,30);assert.equal(ROOM_MAX_CHARS,20000);
});
test("legacy bilingual messages retain their correct caption; unsupported language rejected",async()=>{
 const legacy={source:"en",target:"de",original:"Hello",translated:"Hallo",status:"ready"};
 assert.equal(roomCaption(legacy,"en"),"Hello");assert.equal(roomCaption(legacy,"de"),"Hallo");assert.equal(roomCaption(legacy,"ja"),null);
 const h=harness();assert.equal((await h.create({mode:"unlimited"})).status,400);assert.equal((await h.create({mode:"multi",language:"fake"})).status,400);
 const {credentials}= (await h.create({mode:"multi"})).body;assert.equal((await join(h,credentials,"bad","fake")).result.status,400);
});
test("target calculation is per distinct language and source characters are weighted conservatively",()=>{
 const members=["de","de","en","ja"].map(language=>({language}));
 assert.deepEqual(roomTargetLanguages("multi",["de","en","ja"],members,"en"),["de","ja"]);
 assert.deepEqual(roomTargetLanguages("pair",["de","en"],[{language:"en"}],"en"),["de"]);
 assert.equal(roomTranslationCost("😀",["de","ja","de"]),4);
});

test("eight simultaneous guest attempts reserve only seven seats; no duplicate joins and a freed seat can be reused",async()=>{
 const h=harness(),{credentials}= (await h.create({mode:"multi"})).body;
 const guests=await Promise.all(Array.from({length:8},(_,i)=>join(h,credentials,"Guest "+i,i%2?"de":"fr")));
 const admitted=guests.filter(x=>x.result.status===200),rejected=guests.filter(x=>x.result.status===409);
 assert.equal(admitted.length,7);assert.equal(rejected.length,1);assert.match(rejected[0].result.body.error,/full \(8 people/);
 assert.equal(h.raw().members.length,8);
 assert.equal(new Set(h.raw().members.map(m=>m.id)).size,8);
 const rejoin=await join(h,credentials,"Retry","fr",admitted[0].credentials.token);assert.equal(rejoin.result.status,200);assert.equal(h.raw().members.length,8);
 assert.equal((await h.act({action:"leave",...admitted[0].credentials})).status,200);
 assert.equal((await join(h,credentials,"Replacement","sv")).result.status,200);assert.equal(h.raw().members.length,8);
});
test("eight people sending at once retain all phrases with one translation per distinct target",async()=>{
 const h=harness(),{credentials}= (await h.create({mode:"multi"})).body;
 const guests=await Promise.all(["de","fr","de","fr","de","fr","en"].map((l,i)=>join(h,credentials,"Guest "+i,l)));
 assert(guests.every(g=>g.result.status===200));
 const seats=[credentials,...guests.map(g=>g.credentials)];
 const sends=await Promise.all(seats.map((c,i)=>h.act({action:"send",...c,messageId:msgId(),text:"Phrase "+i})));
 assert(sends.every(x=>x.status===200),JSON.stringify(sends.map(x=>x.status)));
 const state=h.raw();assert.equal(state.members.length,8);assert.equal(state.messages.length,8);
 assert(state.messages.every(m=>m.status==="ready"&&Object.keys(m.translations).length===2));
 assert.equal(h.translations.length,16);assert.equal(state.usedChars,128);
 assert.equal(new Set(state.messages.map(m=>m.id)).size,8);
});
test("eight distinct languages preserve the existing character cap with seven target translations",async()=>{
 const h=harness(),{credentials}= (await h.create({mode:"multi"})).body;
 for(const l of ["de","fr","sv","ja","ko","ru","zh"])assert.equal((await join(h,credentials,l,l)).result.status,200);
 for(let i=0;i<4;i++){h.tick(3000);assert.equal((await h.act({action:"send",...credentials,messageId:msgId(),text:"x".repeat(600)})).status,200);}
 assert.equal(h.raw().usedChars,16800);assert.equal(h.translations.length,28);
 h.tick(3000);const refused=await h.act({action:"send",...credentials,messageId:msgId(),text:"x".repeat(600)});
 assert.equal(refused.status,429);assert.equal(h.raw().usedChars,16800);assert.equal(h.translations.length,28);assert.equal(ROOM_MAX_CHARS,20000);
});
