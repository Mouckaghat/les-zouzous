import {get,put,BlobPreconditionFailedError} from "@vercel/blob";
import type {RoomState,RoomStore} from "./roomService";
const blobConfigured=()=>Boolean(process.env.BLOB_READ_WRITE_TOKEN||process.env.BLOB_STORE_ID);
const supabaseConfigured=()=>Boolean(process.env.LZ_ROOMS_DB_URL&&process.env.LZ_ROOMS_DB_KEY&&process.env.LZ_ROOMS_SERVER_SECRET);
export const roomsConfigured=()=>supabaseConfigured()||blobConfigured();
const path=(id:string)=>`rooms/${id}.json`;
function blobStore():RoomStore{
  const etags=new WeakMap<RoomState,string>();
  return {
    async read(id){const r=await get(path(id),{access:"private",useCache:false});if(!r||r.statusCode!==200)return null;const state=await new Response(r.stream).json() as RoomState;etags.set(state,r.blob.etag);return state;},
    async insert(state){try{await put(path(state.id),JSON.stringify(state),{access:"private",addRandomSuffix:false,allowOverwrite:false,contentType:"application/json",ttlDays:1});return true;}catch(e){throw e;}},
    async cas(before,state){const tag=etags.get(before);if(!tag)return false;try{await put(path(state.id),JSON.stringify(state),{access:"private",addRandomSuffix:false,ifMatch:tag,contentType:"application/json",ttlDays:1});return true;}catch(e){if(e instanceof BlobPreconditionFailedError)return false;throw e;}}
  };
}
async function rpc<T>(method:string,body:Record<string,unknown>):Promise<T>{
  const response=await fetch(`${process.env.LZ_ROOMS_DB_URL}/rest/v1/rpc/lz_rooms_${method}`,{method:"POST",cache:"no-store",signal:AbortSignal.timeout(10000),headers:{apikey:process.env.LZ_ROOMS_DB_KEY!,"x-lz-room-secret":process.env.LZ_ROOMS_SERVER_SECRET!,"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!response.ok)throw new Error("Room storage request failed.");
  return response.json();
}
function supabaseStore():RoomStore{return{
  read:id=>rpc<RoomState|null>("read",{p_id:id}),
  insert:state=>rpc<boolean>("write",{p_id:state.id,p_version:0,p_state:state}),
  cas:(before,state)=>rpc<boolean>("write",{p_id:state.id,p_version:before.version,p_state:state}),
};}
export function roomStore():RoomStore{if(supabaseConfigured())return supabaseStore();if(blobConfigured())return blobStore();throw new Error("Room storage is not configured.");}
