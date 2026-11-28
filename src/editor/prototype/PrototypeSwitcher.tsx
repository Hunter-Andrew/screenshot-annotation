// PROTOTYPE (throwaway): the floating bar that cycles `?<param>=` variants. Never shown in a production build.
import { useEffect } from "react";
import { setVariant, useVariant } from "./useVariant";
import "./prototype.css";

export interface VariantInfo {
  key: string;
  name: string;
}

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
}

export function PrototypeSwitcher({ param, title, variants, keyboard = true }: { param: string; title: string; variants: VariantInfo[]; keyboard?: boolean }) {
  const current = useVariant(param);
  const index = Math.max(0, variants.findIndex((v) => v.key === current));
  const go = (step: number) => setVariant(param, variants[(index + step + variants.length) % variants.length]!.key);

  useEffect(() => {
    if (!keyboard || current === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        event.stopPropagation();
        go(event.key === "ArrowLeft" ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  if (current === null) return null;
  const v = variants[index]!;
  return (
    <div className="proto-switcher" role="toolbar" aria-label={`${title} prototype`}>
      <span className="proto-title">{title}</span>
      <button type="button" onClick={() => go(-1)} aria-label="Previous variant">←</button>
      <span className="proto-label">
        <b>{v.key}</b> {v.name} <span className="proto-count">{index + 1}/{variants.length}</span>
      </span>
      <button type="button" onClick={() => go(1)} aria-label="Next variant">→</button>
    </div>
  );
}
