import type {MemoryStore,Notebook} from "./memoryService";
import type {Word} from "./zouzousVocabulary";
export const memoryStorageConfigured=()=>Boolean(process.env.LZ_ROOMS_DB_URL&&process.env.LZ_ROOMS_DB_KEY&&process.env.LZ_MEMORY_SERVER_SECRET);
async function rpc<T>(method:string,id:string,body:Record<string,unknown>):Promise<T>{
  const response=await fetch(`${process.env.LZ_ROOMS_DB_URL}/rest/v1/rpc/lz_memory_${method}`,{method:"POST",cache:"no-store",signal:AbortSignal.timeout(12000),headers:{apikey:process.env.LZ_ROOMS_DB_KEY!,"x-lz-memory-secret":process.env.LZ_MEMORY_SERVER_SECRET!,"x-lz-memory-id":id,"Content-Type":"application/json"},body:JSON.stringify({p_id:id,...body})});
  if(!response.ok)throw new Error("Memory storage request failed.");
  return response.json();
}
export function memoryStore():MemoryStore{
  if(!memoryStorageConfigured())throw new Error("Memory storage is not configured.");
  return {read:id=>rpc<Notebook|null>("read",id,{}),write:(id,expectedVersion,words:Word[])=>rpc<boolean>("write",id,{p_version:expectedVersion,p_words:words})};
}
