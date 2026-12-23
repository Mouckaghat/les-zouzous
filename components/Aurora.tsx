import type { ReactNode } from "react";

export const auroraFlags: Record<string, string> = {
  "Auto-detect": "🌐", French: "🇫🇷", German: "🇩🇪", English: "🇬🇧",
  Russian: "🇷🇺", Korean: "🇰🇷", Japanese: "🇯🇵", Chinese: "🇨🇳",
  Swedish: "🇸🇪", Spanish: "🇪🇸", Italian: "🇮🇹",
};

export function AuroraHeading({ title, subtitle, status, active = false }: {
  title: string; subtitle: string; status: string; active?: boolean;
}) {
  return <div className="aurora-heading">
    <div><h2>{title}</h2><p>{subtitle}</p></div>
    <div className={"aurora-state" + (active ? " is-active" : "")} role="status"><span className="aurora-state-dot" aria-hidden="true" />{status}</div>
  </div>;
}

export function AuroraPair({ children, swap, disabled, swapLabel = "Swap direction" }: {
  children: [ReactNode, ReactNode]; swap: () => void; disabled?: boolean; swapLabel?: string;
}) {
  return <div className="aurora-pair">
    <div className="aurora-language">{children[0]}</div>
    <button type="button" className="aurora-swap" aria-label={swapLabel} title={swapLabel} disabled={disabled} onClick={swap}>⇆</button>
    <div className="aurora-language">{children[1]}</div>
  </div>;
}

export function AuroraOrb({ phase = "idle" }: { phase?: string }) {
  const moving = ["listening", "speaking", "translating", "connecting", "reconnecting", "starting", "finishing"].includes(phase);
  // The waveform is a state indicator, not a measured microphone-level meter.
  return <div className="aurora-orbit-zone" aria-hidden="true">
    <div className={"aurora-orbit" + (moving ? " aurora-orbit-active" : "")} data-phase={phase}>
      <div className="aurora-ring ring-one" /><div className="aurora-ring ring-two" /><div className="aurora-ring ring-three" />
      <div className="aurora-core"><div className="aurora-wave">
        {Array.from({ length: 9 }, (_, i) => <i key={i} style={{ animationDelay: `${i * -0.11}s` }} />)}
      </div></div>
    </div>
    <div className="aurora-orbit-glow" />
  </div>;
}

export function AuroraCaption({ target, source, translation, original, waiting }: {
  target: string; source: string; translation: string; original: string; waiting?: string;
}) {
  return <div className="aurora-caption">
    <div className="aurora-caption-label"><span aria-hidden="true" />{target}</div>
    <p className={"aurora-translation" + (!translation ? " aurora-empty" : "")} aria-live="polite">{translation || waiting || "Translation appears here…"}</p>
    <div className="aurora-original"><span>{source}</span><p aria-live="polite">{original || "Waiting for speech…"}</p></div>
  </div>;
}

export function AuroraFoot({ voice, note = "Temporary captions" }: { voice: string; note?: string }) {
  return <div className="aurora-foot"><span>{voice}</span><span>{note}</span></div>;
}
