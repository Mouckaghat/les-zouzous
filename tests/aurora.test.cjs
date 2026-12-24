const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
for (const ext of [".ts", ".tsx"]) {
  require.extensions[ext] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX }
  }).outputText, path);
}
const { AuroraOrb, AuroraPair, AuroraCaption } = require("../components/Aurora.tsx");
const LiveListening = require("../components/CommunicatorLiveListening.tsx").default;
const Interpreter = require("../components/CommunicatorAutoInterpreter.tsx").default;
const h = React.createElement;
test("Aurora renders the approved nine-bar ring, static while idle and animation class only in active phases", () => {
  const idle = renderToStaticMarkup(h(AuroraOrb, { phase: "idle" }));
  const speaking = renderToStaticMarkup(h(AuroraOrb, { phase: "speaking" }));
  assert.equal((idle.match(/<i style=/g) || []).length, 9);
  assert.equal((idle.match(/class="aurora-ring/g) || []).length, 3);
  assert(!idle.includes("aurora-orbit-active"));
  assert(speaking.includes("aurora-orbit-active"));
  assert(speaking.includes('data-phase="speaking"'));
});
test("Aurora caption retains source and target text with accessible live updates", () => {
  const html = renderToStaticMarkup(h(AuroraCaption, { target: "French translation", source: "German original", translation: "Bonjour", original: "Guten Tag" }));
  assert(html.includes("French translation") && html.includes("German original"));
  assert(html.includes("Bonjour") && html.includes("Guten Tag"));
  assert.equal((html.match(/aria-live="polite"/g) || []).length, 2);
});
test("Live Listening keeps language selection, start, history clearing, and voice configuration controls", () => {
  const html = renderToStaticMarkup(h(LiveListening));
  for (const marker of ['id="live-source"', 'id="live-target"', "Start listening", "Voice settings", 'id="live-voice"', "Test voice", "Read translations aloud", "Clear", "Microphone is off"]) assert(html.includes(marker), marker);
  assert(html.includes("aurora-orbit"));
  assert(!html.includes("Preview listening") && !html.includes("Simulated conversation"));
});
test("Interpreter preserves private code, two-way/direct mode, consent and language selectors", () => {
  const html = renderToStaticMarkup(h(Interpreter, { code: "", setCode: () => {} }));
  for (const marker of ['id="auto-src"', 'id="auto-dst"', 'id="voice-access"', 'type="password"', 'id="auto-interpreter-mode"', "Direct DeepL voice", "Everyone agrees", "Start interpreter", "aurora-orbit"]) assert(html.includes(marker), marker);
  assert(!html.includes("Preview listening"));
});
test("Interpreter adds selectable session duration, two-person/family setting and independent voice controls", () => {
  const html = renderToStaticMarkup(h(Interpreter, { code:"", setCode:()=>{} }));
  for(const marker of ['id="interpreter-duration"',"2 hours",'id="interpreter-room"',"Family table · 3–8 people","Interpreter voice settings",'id="interpreter-voice-fr"','id="interpreter-voice-de"',"Test French voice","Test German voice","Speaking speed","3 minutes"])assert(html.includes(marker),marker);
});
