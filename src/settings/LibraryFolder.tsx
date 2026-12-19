import { useCallback, useEffect, useState } from "react";
import type { LibraryFolderStatus, PickedLibraryFolder, PlatformBridge } from "../platform/bridge";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Where the Library lives (Microsoft Store ticket 19): the folder, Open in Explorer, Change folder… and Reset to
 * default. Changing it moves no file: the old folder's images stay where they are and just leave the Library.
 * Re-read when the window regains focus, since a chosen folder on a drive can go missing and come back.
 */
export function LibraryFolder({ bridge }: { bridge: PlatformBridge }) {
  const [status, setStatus] = useState<LibraryFolderStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<PickedLibraryFolder | null>(null);

  const refresh = useCallback(
    () =>
      bridge.getLibraryFolderStatus().then(setStatus, (e) => void bridge.logSettings(`getLibraryFolderStatus failed: ${e}`)),
    [bridge],
  );
  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  const switchTo = async (folder: string | null) => {
    setConfirming(null);
    try {
      setStatus(await bridge.setLibraryFolder(folder));
      setProblem(null);
      setNotice(
        folder === null
          ? "The Library is back in Pictures. Images in the other folder stay where they are."
          : "The Library now uses this folder. Images in the old folder stay where they are, but Sigil no longer shows them.",
      );
    } catch (e) {
      setProblem(message(e));
    }
  };

  const change = async () => {
    setNotice(null);
    let picked: PickedLibraryFolder | null;
    try {
      picked = await bridge.pickLibraryFolder();
    } catch (e) {
      setProblem(`Could not open the folder picker: ${message(e)}`);
      return;
    }
    if (picked === null) return;
    if (picked.refusal) {
      setProblem(picked.refusal);
      return;
    }
    setProblem(null);
    if (picked.many) setConfirming(picked);
    else await switchTo(picked.folder);
  };

  return (
    <section aria-labelledby="library-heading">
      <h2 id="library-heading" style={{ fontSize: 15 }}>
        Library
      </h2>
      <label>
        Library folder
        <input
          type="text"
          readOnly
          value={status?.folder ?? ""}
          style={{ display: "block", width: "100%", boxSizing: "border-box" }}
        />
      </label>
      {status?.missing && (
        <p role="alert">
          Sigil can't find your Library folder, {status.missing}. Until it is back (for example, plug the drive in) or
          you change it, the Library uses the folder above.
        </p>
      )}
      <div style={{ marginTop: 6, display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() =>
            bridge.openLibraryFolder().then(
              () => setProblem(null),
              (e) => setProblem(`Could not open the folder: ${message(e)}`),
            )
          }
        >
          Open in Explorer
        </button>
        <button type="button" onClick={() => void change()}>
          Change folder…
        </button>
        {(status?.custom || status?.missing) && (
          <button type="button" onClick={() => void switchTo(null)}>
            Reset to default
          </button>
        )}
      </div>
      {confirming && (
        <div role="alertdialog" aria-label="Use this folder?" style={{ marginTop: 6 }}>
          <p>
            {confirming.folder} holds {confirming.pngCount.toLocaleString("en-US")} PNG images. The Library will list
            every one of them, which can make it slow. Use this folder?
          </p>
          <button type="button" onClick={() => void switchTo(confirming.folder)}>
            Use this folder
          </button>{" "}
          <button type="button" onClick={() => setConfirming(null)}>
            Cancel
          </button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}
