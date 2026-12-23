const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
require.extensions['.ts']=(module,path)=>module._compile(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,path);
const {memoryAction,validMemoryKey,notebookId}=require('../lib/memoryService.ts');
const {findWord,parseTeachingQuestion,parseStudyQuestion,sanitizeWords}=require('../lib/zouzousVocabulary.ts');
const word={id:'test-1',term:'Attiéké',language:'fr',meaning:'A cassava dish',meaningLanguage:'en',note:'Personal example',aliases:['Achieke'],addedAt:1000,reviewedAt:0,dueAt:1000,stage:0};
function fakeStore(){const m=new Map();return {read:async id=>structuredClone(m.get(id)??null),write:async(id,expected,words)=>{const prev=m.get(id);if((prev?.version??0)!==expected)return false;m.set(id,{version:expected+1,words:structuredClone(words),updatedAt:new Date().toISOString()});return true;}};}
test('owner-controlled creation, independent credentials, and unauthenticated rejection',async()=>{
 const s=fakeStore();assert.equal((await memoryAction({action:'create'},null,s)).status,401);
 const a=await memoryAction({action:'create'},null,s,true),b=await memoryAction({action:'create'},null,s,true);
 assert.equal(a.status,200);assert(validMemoryKey(a.session));assert.notEqual(a.session,b.session);assert.notEqual(notebookId(a.session),a.session);
 assert.equal((await memoryAction({action:'write',version:1,words:[word]},null,s)).status,401);
 assert.equal((await memoryAction({action:'connect',key:'wrong'},null,s)).status,401);
});
test('two devices recall the same personal vocabulary and stale writes cannot overwrite',async()=>{
 const s=fakeStore(),a=await memoryAction({action:'create'},null,s,true),key=a.session;
 const b=await memoryAction({action:'connect',key},null,s);
 assert.equal(b.body.notebook.version,1);
 const saved=await memoryAction({action:'write',version:1,words:[word]},key,s);assert.equal(saved.body.notebook.version,2);
 const fresh=await memoryAction({action:'load'},b.session,s);assert.equal(findWord(fresh.body.notebook.words,'Achieke').meaning,word.meaning);
 const stale=await memoryAction({action:'write',version:1,words:[]},b.session,s);assert.equal(stale.status,409);assert.equal(stale.body.notebook.words.length,1);
 const unrelated=await memoryAction({action:'create'},null,s,true);assert.equal((await memoryAction({action:'load'},unrelated.session,s)).body.notebook.words.length,0);
 assert.equal((await memoryAction({action:'recovery'},key,s)).body.recoveryKey,key);
 assert.equal((await memoryAction({action:'disconnect'},key,s)).session,null);
 assert.equal((await memoryAction({action:'load'},null,s)).body.connected,false);
});
test('invalid and oversized notebooks cannot replace a saved notebook',async()=>{
 const s=fakeStore(),a=await memoryAction({action:'create'},null,s,true);
 assert.equal((await memoryAction({action:'write',version:1,words:[{id:'bad'}]},a.session,s)).status,413);
 assert.equal((await memoryAction({action:'write',version:1,words:Array(3001).fill(word)},a.session,s)).status,400);
 assert.equal((await memoryAction({action:'load'},a.session,s)).body.notebook.version,1);
});
test('teaching commands require a complete word and explanation; memory matches aliases and accent variants',()=>{
 assert.deepEqual(parseTeachingQuestion('Hey Les Zouzous, remember that Attiéké means a cassava dish.'),{term:'Attiéké',meaning:'a cassava dish.'});
 assert.deepEqual(parseTeachingQuestion('Mémorise Attiéké : un plat de manioc'),{term:'Attiéké',meaning:'un plat de manioc'});
 assert.deepEqual(parseTeachingQuestion('Merke dir Attiéké bedeutet ein Maniokgericht'),{term:'Attiéké',meaning:'ein Maniokgericht'});
 assert.equal(parseTeachingQuestion('Remember Attiéké'),null);
 const w=sanitizeWords([word]);assert.equal(findWord(w,'attieke').id,'test-1');assert.equal(findWord(w,'ACHIEKE').id,'test-1');
 assert.equal(parseStudyQuestion('Do you remember Achieke?').phrase,'Achieke');
 assert.equal(findWord([...w,{...word,id:'other',language:'de'}],'attieke'),undefined);
 assert.equal(findWord([...w,{...word,id:'other',meaningLanguage:'de'}],'attieke','de').id,'other');
});
