import { useCallback, useEffect, useState } from "react";
import type { LaunchAtSignInBlock, PlatformBridge } from "../platform/bridge";

/** Why the checkbox cannot be changed here (Store build, Microsoft Store ticket 05). */
export const BLOCK_NOTES: Record<LaunchAtSignInBlock, string> = {
  user:
    "Windows has launch at sign-in turned off for Sigil. To turn it on, use Windows Settings > Apps > Startup " +
    "(or Task Manager > Startup apps).",
  policy: "Your organization's policy decides whether Sigil starts at sign-in.",
};

/**
 * "Launch at sign-in" (default on): start the app, into the tray, when the user signs in to Windows (a
 * value in the per-user Run key; in the Store build, the package's startup task). Disabled until the
 * stored value has been read; a change Windows refuses puts the box back and says why. In the Store
 * build, a task the user turned off in Windows (or a policy) can't be changed here: the box shows what
 * Windows does, and a note says where to change it. Re-read when the window regains focus, since the
 * user may have just changed it in Windows.
 */
export function LaunchAtSignIn({ bridge }: { bridge: PlatformBridge }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [block, setBlock] = useState<LaunchAtSignInBlock | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useCallback(
    (alive: () => boolean = () => true) =>
      Promise.all([bridge.getLaunchAtSignIn(), bridge.getLaunchAtSignInBlock()]).then(
        ([value, blocked]) => {
          if (!alive()) return;
          setEnabled(value);
          setBlock(blocked);
        },
        (e) => void bridge.logSettings(`getLaunchAtSignIn failed: ${e}`),
      ),
    [bridge],
  );

  useEffect(() => {
    let alive = true;
    void refresh(() => alive);
    const onFocus = () => void refresh(() => alive);
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  const change = async (next: boolean) => {
    const before = enabled;
    setEnabled(next);
    setProblem(null);
    try {
      await bridge.setLaunchAtSignIn(next);
    } catch (e) {
      setEnabled(before);
      const detail = e instanceof Error ? e.message : String(e);
      setProblem(`Could not change launch at sign-in: ${detail}`);
      void bridge.logSettings(`setLaunchAtSignIn(${next}) failed: ${detail}`);
      void refresh();
    }
  };

  return (
    <section aria-labelledby="startup-heading">
      <h2 id="startup-heading" style={{ fontSize: 15 }}>
        Startup
      </h2>
      <label>
        <input
          type="checkbox"
          checked={enabled === true}
          disabled={enabled === null || block !== null}
          onChange={(event) => void change(event.target.checked)}
        />{" "}
        Launch at sign-in
      </label>
      <p className="muted" style={{ margin: "4px 0" }}>
        Starts in the system tray when you sign in to Windows, so the capture hotkey always works.
      </p>
      {block !== null && (
        <p role="status" className="notice" style={{ margin: "4px 0" }}>
          {BLOCK_NOTES[block]}
        </p>
      )}
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}
