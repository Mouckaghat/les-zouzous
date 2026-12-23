import Image from "next/image";
import type {ReactNode} from "react";
import type {Preferences} from "./zouzousPreferences";

export type ProductMode=Preferences["mode"];
export type InterfaceLanguage=NonNullable<Preferences["uiLang"]>;
export const productModes:readonly ProductMode[]=["translator","communicator","academy","lili_visual","usage"];
const labels:Record<InterfaceLanguage,Record<ProductMode,string>>={
  en:{translator:"Translator",communicator:"Communicator",academy:"Academy",lili_visual:"Lili Visual",usage:"Usage"},
  fr:{translator:"Traducteur",communicator:"Communicateur",academy:"Académie",lili_visual:"Lili Visual",usage:"Utilisation"},
  de:{translator:"Übersetzer",communicator:"Kommunikator",academy:"Akademie",lili_visual:"Lili Visual",usage:"Verbrauch"}
};
export function requestedProduct(value:string|null):ProductMode|null{
  return productModes.includes(value as ProductMode)?value as ProductMode:null;
}
export function productHref(mode:ProductMode){return "/?mode="+mode;}
export function AuroraBrand({language,onLanguage,expanded,onChoose,actions,notice,homeHref}:{
  language:InterfaceLanguage; onLanguage?:()=>void;expanded?:boolean;onChoose?:(v:InterfaceLanguage)=>void;actions?:ReactNode;notice?:ReactNode;homeHref?:string;
}){
  const brand=<><span className="aurora-brand-logo"><Image src="/blue_lobster.png" alt="" width={38} height={38}/></span><span><strong>Les Zouzous</strong><small>Jura Technology</small></span></>;
  return <header className="aurora-brand" aria-label="Les Zouzous">
    {onLanguage?<button type="button" className="aurora-brand-button" aria-label={language==="fr"?"Ouvrir le choix de langue":language==="de"?"Sprachauswahl öffnen":"Open language selector"} aria-expanded={Boolean(expanded)} onClick={onLanguage}>{brand}</button>:<a className="aurora-brand-button" href={homeHref??"/"}>{brand}</a>}
    <div className="aurora-brand-actions">
      {onLanguage&&<button type="button" className="aurora-text-button" aria-label={language==="fr"?"Langue de l’interface":language==="de"?"Sprache der Oberfläche":"Interface language"} aria-expanded={Boolean(expanded)} onClick={onLanguage}>{language.toUpperCase()} ▾</button>}
      {actions}
    </div>
    {expanded&&onChoose&&<div className="aurora-brand-languages"><button className="secondary-btn" onClick={()=>onChoose("en")}>🇬🇧 English</button><button className="secondary-btn" onClick={()=>onChoose("fr")}>🇫🇷 Français</button><button className="secondary-btn" onClick={()=>onChoose("de")}>🇩🇪 Deutsch</button></div>}
    {notice&&<p role="status" className="aurora-share-status">{notice}</p>}
  </header>;
}
export function AuroraNavigation({mode,language,onSelect}:{
  mode:ProductMode;language:InterfaceLanguage;onSelect?:(mode:ProductMode)=>void;
}){
  return <nav className="aurora-main-nav" aria-label="Main navigation">
    <div className="mode-row mode-row-large">
    {productModes.map(id=>onSelect?<button type="button" key={id} aria-current={mode===id?"page":undefined} className={"mode-button"+(mode===id?" active":"")} onClick={()=>onSelect(id)}>{labels[language][id]}</button>:<a key={id} href={productHref(id)} aria-current={mode===id?"page":undefined} className={"mode-button"+(mode===id?" active":"")}>{labels[language][id]}</a>)}
    </div>
  </nav>;
}
export function AuroraFooter({text}:{text:string}){
  const commit=process.env.NEXT_PUBLIC_BUILD_COMMIT;
  return <footer className="app-footer aurora-app-footer"><div>{text}</div><div className="aurora-build">{commit&&commit!=="local"?<a href={`https://github.com/Mouckaghat/les-zouzous/commit/${commit}`} target="_blank" rel="noreferrer" title={commit}>Commit {commit.slice(0,7)}</a>:"Commit unavailable · local build"}</div></footer>;
}
