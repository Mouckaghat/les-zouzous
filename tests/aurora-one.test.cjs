const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const React = require("react");
const {renderToStaticMarkup} = require("react-dom/server");
for (const ext of [".ts", ".tsx"]) require.extensions[ext] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,path);
const {AuroraNavigation,AuroraBrand,AuroraFooter,productModes,productHref,requestedProduct} = require("../components/AuroraShell.tsx");
const h=React.createElement;
test("Aurora One gives each product one active navigation state in EN, FR and DE",()=>{
  for(const language of ["en","fr","de"])for(const mode of productModes){
    const html=renderToStaticMarkup(h(AuroraNavigation,{mode,language,onSelect:()=>{}}));
    assert.equal((html.match(/<button /g)||[]).length,5);
    assert.equal((html.match(/aria-current="page"/g)||[]).length,1);
  }
});
test("room navigation routes explicitly to all five products and rejects invalid modes",()=>{
  const html=renderToStaticMarkup(h(AuroraNavigation,{mode:"communicator",language:"en"}));
  for(const mode of productModes){assert.equal(requestedProduct(mode),mode);assert(html.includes('href="'+productHref(mode)+'"'));}
  for(const invalid of ["rooms","",null,"https://example.com","Translator"])assert.equal(requestedProduct(invalid),null);
});
test("common brand retains Lobster, language menu and share action",()=>{
  const html=renderToStaticMarkup(h(AuroraBrand,{language:"en",expanded:true,onLanguage:()=>{},onChoose:()=>{},actions:h("button",null,"Share")}));
  for(const marker of ["blue_lobster.png","Les Zouzous","Jura Technology","English","Français","Deutsch","Share",'aria-expanded="true"'])assert(html.includes(marker),marker);
});
test("common footer exposes a real deployed commit link or an honest local-build status",()=>{
  const previous=process.env.NEXT_PUBLIC_BUILD_COMMIT;
  try{
    process.env.NEXT_PUBLIC_BUILD_COMMIT="abcdef123456789";
    let html=renderToStaticMarkup(h(AuroraFooter,{text:"© Lobster Inc. / Jura Technology"}));
    assert(html.includes("Commit abcdef1")&&html.includes("/commit/abcdef123456789"));
    delete process.env.NEXT_PUBLIC_BUILD_COMMIT;
    html=renderToStaticMarkup(h(AuroraFooter,{text:"© Lobster Inc. / Jura Technology"}));assert(html.includes("Commit unavailable"));
  }finally{if(previous===undefined)delete process.env.NEXT_PUBLIC_BUILD_COMMIT;else process.env.NEXT_PUBLIC_BUILD_COMMIT=previous;}
});
test("translator, Lili and rooms reuse Aurora shell while retaining their functional controls",()=>{
  const page=fs.readFileSync("app/page.tsx","utf8"),rooms=fs.readFileSync("app/rooms/page.tsx","utf8");
  for(const source of [page,rooms])for(const marker of ["AuroraBrand","AuroraNavigation","AuroraFooter","page-aurora"])assert(source.includes(marker),marker);
  for(const marker of ['id="single-source"','id="single-target"','id="single-text"','id="ocr-lang"','id="lili-upload"','id="lili-target"',"runOcr","openCamera","saveTranslatedAsPdf","translateExtractedText"])assert(page.includes(marker),marker);
  assert(!page.includes('className="hero-centered"'));
  assert(page.includes('if(mode==="lili_visual")stopCamera()'));
});
