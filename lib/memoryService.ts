import {createHash,randomBytes} from "node:crypto";
import {sanitizeWords,type Word} from "./zouzousVocabulary";

export const MEMORY_COOKIE="lz_memory";
export const MEMORY_MAX_WORDS=3000;
export const MEMORY_MAX_BYTES=950000;
export type Notebook={version:number;words:Word[];updatedAt:string};
export type MemoryStore={read(id:string):Promise<Notebook|null>;write(id:string,expectedVersion:number,words:Word[]):Promise<boolean>};
type Reply={status:number;body:Record<string,unknown>;session?:string|null};
const fail=(status:number,error:string,extras:Record<string,unknown>={}):Reply=>({status,body:{error,...extras}});
const ok=(body:Record<string,unknown>,session?:string|null):Reply=>({status:200,body,session});
export const validMemoryKey=(v:unknown):v is string=>typeof v==="string"&&/^lzmem_[A-Za-z0-9_-]{43}$/.test(v);
export const notebookId=(key:string)=>createHash("sha256").update(key).digest("hex");
const newKey=()=>"lzmem_"+randomBytes(32).toString("base64url");
export async function memoryAction(body:any,session:unknown,store:MemoryStore,ownerAuthorized=false):Promise<Reply>{
  const action=body?.action;
  if(action==="disconnect")return ok({connected:false},null);
  if(action==="create"){
    if(!ownerAuthorized)return fail(401,"Enter your private owner access code to create a notebook.");
    const key=newKey(),id=notebookId(key);
    if(!await store.write(id,0,[]))return fail(503,"A private notebook could not be created.");
    const notebook=await store.read(id);
    if(!notebook)return fail(503,"Notebook setup was interrupted.");
    return ok({connected:true,notebook,recoveryKey:key},key);
  }
  if(action==="connect"){
    const key=typeof body.key==="string"?body.key.trim():"";
    if(!validMemoryKey(key))return fail(401,"Invalid notebook access key.");
    const notebook=await store.read(notebookId(key));
    if(!notebook)return fail(401,"Notebook access key was not recognised.");
    return ok({connected:true,notebook},key);
  }
  if(!["load","write","recovery"].includes(action))return fail(400,"Invalid memory request.");
  if(!validMemoryKey(session))return action==="load"?ok({connected:false},null):fail(401,"Connect to your private notebook first.");
  const id=notebookId(session),current=await store.read(id);
  if(!current)return {...fail(401,"Notebook session is unavailable. Connect again."),session:null};
  if(action==="load")return ok({connected:true,notebook:current});
  if(action==="recovery")return ok({connected:true,recoveryKey:session});
  if(!Number.isSafeInteger(body.version)||body.version<1||!Array.isArray(body.words)||body.words.length>MEMORY_MAX_WORDS)return fail(400,"Invalid vocabulary or notebook version.");
  const words=sanitizeWords(body.words);
  if(words.length!==body.words.length||Buffer.byteLength(JSON.stringify(words),"utf8")>MEMORY_MAX_BYTES)return fail(413,"Notebook too large or invalid. Your previous saved vocabulary has not been changed.");
  if(body.version!==current.version||!await store.write(id,body.version,words)){
    const latest=await store.read(id);
    return fail(409,"Another device updated your notebook. Your change was not saved; review the latest notebook and try again.",{connected:true,notebook:latest??current});
  }
  // Return the committed version, not a stale version from another parallel update.
  const saved=await store.read(id);
  if(!saved)return fail(503,"Notebook save could not be confirmed. Refresh before retrying.");
  return ok({connected:true,notebook:saved});
}
