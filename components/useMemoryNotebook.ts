"use client";
import {useEffect,useRef,useState} from "react";
import {VOCAB_KEY,sanitizeWords,mergeWords,type Word} from "../lib/zouzousVocabulary";
type Snapshot={version:number;words:Word[];updatedAt:string};
type Reply={connected?:boolean;notebook?:Snapshot;recoveryKey?:string;error?:string};
async function request(action:string,body:Record<string,unknown>={}){
  const r=await fetch("/api/memory",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...body}),cache:"no-store",signal:AbortSignal.timeout(28000)});
  const data=await r.json() as Reply;
  return {ok:r.ok,status:r.status,data};
}
export function useMemoryNotebook(setError:(v:string)=>void,setMessage:(v:string)=>void){
  const [words,setWords]=useState<Word[]>([]),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[version,setVersion]=useState<number|null>(null),[updatedAt,setUpdatedAt]=useState(""),[available,setAvailable]=useState(true),[recoveryKey,setRecoveryKey]=useState("");
  const local=useRef<Word[]>([]),lock=useRef(false),mounted=useRef(false),snapshot=useRef<Snapshot|null>(null);
  function adopt(n:Snapshot){snapshot.current=n;setVersion(n.version);setWords(sanitizeWords(n.words));setUpdatedAt(n.updatedAt);}
  function localMode(){snapshot.current=null;setVersion(null);setUpdatedAt("");setRecoveryKey("");setWords(local.current);}
  useEffect(()=>{
    mounted.current=true;
    try{const raw=localStorage.getItem(VOCAB_KEY);local.current=raw?sanitizeWords(JSON.parse(raw)):[];setWords(local.current);}catch{setError("Could not access saved local vocabulary. Import a backup if needed.");}
    void (async()=>{try{const r=await request("load");if(!mounted.current)return;if(r.ok&&r.data.notebook)adopt(r.data.notebook);else if(!r.ok){setAvailable(false);setError("Cloud memory could not be reached. Local vocabulary remains separate. Reconnect or refresh before editing a cloud notebook.");}}catch{if(mounted.current){setAvailable(false);setError("Cloud memory unavailable. Local vocabulary remains separate.");}}finally{if(mounted.current)setReady(true);}})();
    return()=>{mounted.current=false;};
  },[]);
  async function run<T>(work:()=>Promise<T>):Promise<T|undefined>{
    if(lock.current||!ready)return undefined;
    lock.current=true;setBusy(true);setError("");setMessage("");
    try{return await work();}catch(e){setError(e instanceof Error?e.message:"Cloud memory unavailable.");return undefined;}finally{lock.current=false;setBusy(false);}
  }
  const renderedSnapshot=snapshot.current,renderedLocal=local.current;
  async function persist(next:Word[]):Promise<boolean>{
    const saved=await run(async()=>{
      if(snapshot.current!==renderedSnapshot||(!snapshot.current&&local.current!==renderedLocal))throw Error("The notebook changed while you were editing. Review the current notebook before saving.");
      if(snapshot.current){
        const r=await request("write",{version:snapshot.current.version,words:next});
        if(r.data.notebook)adopt(r.data.notebook);
        if(!r.ok)throw Error(r.data.error??"Cloud save failed.");
        if(!r.data.notebook)throw Error("Save not confirmed. Refresh your notebook.");
      }else{
        localStorage.setItem(VOCAB_KEY,JSON.stringify(next));local.current=next;setWords(next);
      }
      return true;
    });return saved===true;
  }
  async function refresh():Promise<Word[]|undefined>{
    return run(async()=>{const r=await request("load");if(!r.ok)throw Error(r.data.error??"Cloud refresh failed.");setAvailable(true);if(r.data.notebook){adopt(r.data.notebook);return sanitizeWords(r.data.notebook.words);}if(snapshot.current)throw Error("Your cloud session expired. Disconnect and reconnect with your access key.");return local.current;});
  }
  async function connect(action:"create"|"connect",credential:string){
    return run(async()=>{const r=await request(action,action==="create"?{accessCode:credential}:{key:credential});if(!r.ok||!r.data.notebook)throw Error(r.data.error??"Unable to connect.");adopt(r.data.notebook);setAvailable(true);setRecoveryKey(r.data.recoveryKey??"");setMessage(action==="create"?"Private cloud notebook created. Save your recovery key securely.":"Private cloud notebook connected.");return true;});
  }
  async function disconnect(){return run(async()=>{const r=await request("disconnect");if(!r.ok)throw Error("Unable to disconnect.");localMode();setMessage("Disconnected. Your existing local vocabulary is unchanged.");return true;});}
  async function revealRecovery(){return run(async()=>{const r=await request("recovery");if(!r.ok||!r.data.recoveryKey)throw Error(r.data.error??"Unable to retrieve key.");setRecoveryKey(r.data.recoveryKey);return true;});}
  async function importLocal(){if(!snapshot.current||!local.current.length)return;const next=mergeWords(words,local.current);if(await persist(next))setMessage(`Imported ${next.length-words.length} local entries. Existing cloud entries were preserved.`);}
  return {words,ready,busy,version,updatedAt,available,recoveryKey,hideRecovery:()=>setRecoveryKey(""),persist,refresh,connect,disconnect,revealRecovery,importLocal,localCount:local.current.length};
}
