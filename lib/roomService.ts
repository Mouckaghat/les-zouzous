import {createHash,randomBytes,timingSafeEqual} from "node:crypto";
import {isVoiceLanguage,languageCodes,type VoiceLanguage} from "./voiceLanguages";
import {ROOM_DURATIONS,ROOM_MAX_MEMBERS,ROOM_MAX_MESSAGES,ROOM_MAX_CHARS,ROOM_MAX_PHRASE,roomTargetLanguages,roomTranslationCost,type RoomMember,type RoomMessage,type RoomView,type RoomMode} from "./roomTypes";
export type Member = RoomMember & {hash:string; lastSent:number};
export type RoomState = {id:string; inviteHash:string; mode?:RoomMode; languages:VoiceLanguage[]; expiresAt:number; members:Member[]; messages:RoomMessage[]; usedChars:number; usedMessages:number; closed:boolean; version:number};
export type RoomStore = {read(id:string):Promise<RoomState|null>; insert(state:RoomState):Promise<boolean>; cas(before:RoomState,next:RoomState):Promise<boolean>};
type Reply={status:number;body:Record<string,unknown>};
type Dependencies={store:RoomStore;translate(text:string,source:VoiceLanguage,target:VoiceLanguage):Promise<string>;now?:()=>number};
const fail=(status:number,error:string):Reply=>({status,body:{error}});
const ok=(body:Record<string,unknown>):Reply=>({status:200,body});
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
const secret=()=>randomBytes(32).toString("base64url");
const id=()=>randomBytes(16).toString("hex");
const isId=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{32}$/.test(value);
const isToken=(value:unknown):value is string=>typeof value==="string"&&/^[A-Za-z0-9_-]{43}$/.test(value);
const equal=(a:string,b:string)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const safeName=(v:unknown)=>typeof v==="string"?v.trim().replace(/[\u0000-\u001f\u007f]/g,"").slice(0,40):"";
const nameOf=(member:Member):RoomMember=>({id:member.id,name:member.name,language:member.language,host:member.host});
const view=(r:RoomState,m:Member):RoomView=>({id:r.id,mode:r.mode??"pair",languages:r.languages,expiresAt:r.expiresAt,members:r.members.map(nameOf),messages:r.messages.filter(x=>x.status==="ready"||x.sender===m.id),usedChars:r.usedChars,usedMessages:r.usedMessages,me:nameOf(m),version:r.version});
// Bound optimistic retries so all eight seats can contend without overwriting one another.
const ROOM_WRITE_ATTEMPTS=ROOM_MAX_MEMBERS*2;
const next=(r:RoomState,patch:Partial<RoomState>):RoomState=>({...r,...patch,version:r.version+1});
export async function roomAction(body:any,deps:Dependencies,hostAuthorized=false):Promise<Reply>{
  const now=deps.now??Date.now;
  const {store}=deps;
  const action=body?.action;
  if(action==="create"){
    if(!hostAuthorized)return fail(401,"Enter the private owner access code.");
    const a=body?.source,b=body?.target,l=body?.language,n=safeName(body?.name),duration=body?.duration;
    const mode:RoomMode=body?.mode==="multi"?"multi":"pair";
    if(body?.mode!==undefined&&body.mode!=="pair"&&body.mode!=="multi")return fail(400,"Invalid room mode.");
    if(!isVoiceLanguage(l)||!n||!ROOM_DURATIONS.includes(duration)||body.consent!==true)return fail(400,"Choose your language, a name, a duration and confirm consent.");
    if(mode==="pair"&&(!isVoiceLanguage(a)||!isVoiceLanguage(b)||a===b||(l!==a&&l!==b)))return fail(400,"Choose two different room languages.");
    const languages:VoiceLanguage[]=mode==="multi"?[...languageCodes]:[a,b];
    const token=secret(),invite=secret();
    const member:Member={id:id(),name:n,language:l,host:true,hash:hash(token),lastSent:0};
    const r:RoomState={id:id(),inviteHash:hash(invite),mode,languages,expiresAt:now()+duration*60000,members:[member],messages:[],usedChars:0,usedMessages:0,closed:false,version:1};
    if(!await store.insert(r))return fail(503,"Could not create room. Try again.");
    return ok({room:view(r,member),credentials:{id:r.id,token,invite}});
  }
  if(!["join","poll","send","leave","close"].includes(action)||!isId(body?.id)||!isToken(body?.token))return fail(400,"Invalid room request.");
  const h=hash(body.token),roomId=body.id;
  for(let attempt=0;attempt<ROOM_WRITE_ATTEMPTS;attempt++){
    const r=await store.read(roomId);
    if(!r||r.closed||r.expiresAt<=now())return fail(410,"This room has ended or expired. Ask the host for a new link.");
    let member=r.members.find(m=>equal(m.hash,h));
    if(action==="join"){
      if(member)return ok({room:view(r,member)});
      if(!isToken(body?.invite)||!equal(r.inviteHash,hash(body.invite)))return fail(403,"Invalid invitation link.");
      const n=safeName(body?.name),l=body?.language;
      if(!n||!isVoiceLanguage(l)||!r.languages.includes(l)||body.consent!==true)return fail(400,"Choose your name, one of the room languages and confirm consent.");
      if(r.members.length>=ROOM_MAX_MEMBERS)return fail(409,`The room is full (${ROOM_MAX_MEMBERS} people, including the host).`);
      member={id:id(),name:n,language:l,host:false,hash:h,lastSent:0};
      const updated=next(r,{members:[...r.members,member]});
      if(await store.cas(r,updated))return ok({room:view(updated,member)});
      continue;
    }
    if(!member)return fail(403,"You are not a member of this room.");
    if(action==="poll")return ok({room:view(r,member)});
    if(action==="close"||action==="leave"){
      if(action==="close"&&!member.host)return fail(403,"Only the host can close the room.");
      if(member.host){
        const updated=next(r,{closed:true,members:[],messages:[],inviteHash:"",usedChars:0,usedMessages:0});
        if(await store.cas(r,updated))return ok({closed:true});
      }else{
        const updated=next(r,{members:r.members.filter(x=>x.id!==member!.id)});
        if(await store.cas(r,updated))return ok({left:true});
      }
      continue;
    }
    const text=typeof body?.text==="string"?body.text.trim():"";
    if(!isId(body?.messageId)||!text||text.length>ROOM_MAX_PHRASE)return fail(400,"Enter a phrase of up to 600 characters.");
    // Reserve the message before invoking DeepL; duplicates never cause another translation.
    const duplicate=r.messages.find(x=>x.id===body.messageId);
    if(duplicate)return duplicate.sender===member.id?ok({room:view(r,member)}):fail(409,"Message ID already used.");
    const targets=roomTargetLanguages(r.mode,r.languages,r.members,member.language);
    const cost=roomTranslationCost(text,targets);
    if(r.usedMessages>=ROOM_MAX_MESSAGES||r.usedChars+cost>ROOM_MAX_CHARS)return fail(429,"Room translation budget reached for these languages. Ask your host to start a new room.");
    if(now()-member.lastSent<2500)return fail(429,"Wait a moment before sending another phrase.");
    if(r.messages.some(x=>x.sender===member!.id&&x.status==="pending"&&now()-x.time<30000))return fail(409,"Your previous phrase is still translating.");
    const message:RoomMessage={id:body.messageId,sender:member.id,name:member.name,source:member.language,target:r.mode==="multi"?undefined:targets[0],targets,translations:{},original:text,translated:"",time:now(),status:"pending"};
    const reserved=next(r,{messages:[...r.messages,message],members:r.members.map(x=>x.id===member!.id?{...x,lastSent:now()}:x),usedChars:r.usedChars+cost,usedMessages:r.usedMessages+1});
    if(!await store.cas(r,reserved))continue;
    // One call for each unique target language. A duplicate member never adds a charge.
    // Parallel requests avoid serial latency. Failures are isolated; no automatic re-billing.
    const outcomes=await Promise.all(targets.map(async target=>{
      try{return {target,translated:(await deps.translate(text,message.source,target)).trim().slice(0,4000)};}
      catch{return {target,translated:""};}
    }));
    const translations:Partial<Record<VoiceLanguage,string>>={};
    const failedTargets:VoiceLanguage[]=[];
    for(const result of outcomes){if(result.translated)translations[result.target]=result.translated;else failedTargets.push(result.target);}
    const translated=message.target?translations[message.target]??"":"";
    const status=r.mode==="multi"||translated?"ready":"failed";
    for(let finish=0;finish<ROOM_WRITE_ATTEMPTS;finish++){
      const current=await store.read(roomId);
      if(!current||current.closed||current.expiresAt<=now())return fail(410,"The room ended during translation.");
      const currentMember=current.members.find(x=>equal(x.hash,h));
      const updated=next(current,{messages:current.messages.map(x=>x.id===message.id?{...x,translated,translations,failedTargets,status}:x)});
      if(await store.cas(current,updated)){
        if(!currentMember)return fail(403,"You left the room.");
        if(status==="failed")return {status:502,body:{error:"DeepL could not translate this phrase. Try again.",room:view(updated,currentMember)}};
        return ok({room:view(updated,currentMember),...(failedTargets.length?{warning:"Some language translations could not be delivered. Original text remains available."}:{})});
      }
    }
    return fail(503,"The translation could not be saved. Check your conversation before retrying.");
  }
  return fail(409,"The room changed while processing. Try again.");
}
// Discover only the room's language pair. Never return names, messages or credentials to nonmembers.
export async function inspectInvitation(idValue:unknown,invite:unknown,store:RoomStore,now=Date.now()):Promise<Reply>{
  if(!isId(idValue)||!isToken(invite))return fail(400,"Invalid invitation.");
  const r=await store.read(idValue);
  if(!r||r.closed||r.expiresAt<=now)return fail(410,"This room has ended or expired.");
  if(!equal(r.inviteHash,hash(invite)))return fail(403,"Invalid invitation.");
  return ok({languages:r.languages,expiresAt:r.expiresAt,...(r.mode==="multi"?{mode:"multi"}:{})});
}
