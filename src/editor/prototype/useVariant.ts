// PROTOTYPE (throwaway): reads a `?<param>=` variant key from the URL and re-renders when the switcher changes it.
import { useSyncExternalStore } from "react";

const EVENT = "prototype-variant";

function read(param: string): string | null {
  return new URLSearchParams(window.location.search).get(param);
}

export function setVariant(param: string, value: string) {
  const url = new URL(window.location.href);
  url.searchParams.set(param, value);
  window.history.replaceState(null, "", url);
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("popstate", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("popstate", cb);
  };
}

/** The variant key, or null when the prototype is off (no param, or a production build). */
export function useVariant(param: string): string | null {
  const value = useSyncExternalStore(subscribe, () => read(param));
  return import.meta.env.DEV ? value : null;
}
