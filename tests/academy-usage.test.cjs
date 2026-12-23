const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
// Compile the pure TypeScript modules for the dependency-free Node test runner.
require.extensions['.ts'] = (module,path) => module._compile(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,path);
const {parseVoiceUsage,gauge}=require('../lib/voiceUsage.ts');
const {VOICE_LANGUAGES,languageCodes,normalizeVoiceLanguage,otherLanguage}=require('../lib/voiceLanguages.ts');
const {sanitizeWords,mergeWords,scheduleReview,parseStudyQuestion,findWord}=require('../lib/zouzousVocabulary.ts');
test('usage preserves real zero, misses unknown values, and handles unlimited sentinel',()=>{
  const u=parseVoiceUsage({character_count:42,character_limit:1000000000000,speech_to_text_minutes_count:0,speech_to_text_minutes_limit:600,speech_to_speech_minutes_count:95,speech_to_speech_minutes_limit:100});
  assert.equal(u.characters.limit,null);assert.equal(u.speechToText.count,0);assert.equal(gauge(u.speechToText).remaining,600);assert.equal(gauge(u.speechToSpeech).level,'critical');assert.equal(gauge(parseVoiceUsage({}).speechToSpeech).percent,null);
  assert.equal(gauge({count:60,limit:50}).remaining,0);assert.equal(gauge({count:85,limit:100}).level,'warning');
});
test('all requested Voice languages map to supported codes and pair routing',()=>{
  for(const l of ['fr','de','en','sv','ru','ja','ko','es','zh'])assert(languageCodes.includes(l));assert.equal(VOICE_LANGUAGES.zh.textTarget,'ZH-HANS');assert.equal(VOICE_LANGUAGES.en.voiceTarget,'en-US');assert.equal(normalizeVoiceLanguage('ja-JP'),'ja');assert.equal(otherLanguage('ja','fr','ja'),'fr');assert.equal(normalizeVoiceLanguage('xx'),undefined);
});
test('ask parser recognizes translations and saved-word recall',()=>{
  assert.deepEqual(parseStudyQuestion('Hey Les Zouzous, how do you say rendez-vous in Japanese?'),{phrase:'rendez-vous',target:'ja',memoryOnly:false});
  assert.equal(parseStudyQuestion('What does Achieke mean?').phrase,'Achieke');assert.equal(parseStudyQuestion('What does Achieke mean?').memoryOnly,true);
});
test('vocabulary survives JSON serialization, merges without overwrite and schedules review',()=>{
  const w={id:'one',term:'Achieke',language:'fr',meaning:'My saved explanation',meaningLanguage:'en',note:'Example',addedAt:1000,reviewedAt:0,dueAt:1000,stage:0};
  const saved=sanitizeWords(JSON.parse(JSON.stringify([w])));assert.equal(findWord(saved,'achieke').meaning,w.meaning);assert.equal(mergeWords(saved,[{...w,id:'different',meaning:'Do not overwrite'}])[0].meaning,w.meaning);
  assert.equal(scheduleReview(w,true,2000).dueAt,86402000);assert.equal(scheduleReview(w,false,2000).dueAt,602000);assert.deepEqual(sanitizeWords([{id:'bad',language:'xx'}]),[]);
});
