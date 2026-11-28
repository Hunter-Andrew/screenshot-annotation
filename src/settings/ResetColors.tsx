import { useState } from "react";
import type { PlatformBridge } from "../platform/bridge";

/**
 * "Reset colors": the Saved colors go back to the 8 defaults. It asks first (inline, since the user's own
 * colors are lost), and is separate from Reset tool styles. Annotations and tool styles keep their colors.
 */
export function ResetColors({ bridge }: { bridge: PlatformBridge }) {
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);

  const reset = async () => {
    setAsking(false);
    try {
      await bridge.resetSavedColors();
      setMessage({ text: "Colors reset.", failed: false });
    } catch (e) {
      setMessage({ text: `Could not reset colors: ${e instanceof Error ? e.message : String(e)}`, failed: true });
    }
  };

  return (
    <section aria-labelledby="colors-heading">
      <h2 id="colors-heading" style={{ fontSize: 15 }}>
        Colors
      </h2>
      <p style={{ margin: "4px 0" }}>Put back the 8 default saved colors in place of yours:</p>
      {asking ? (
        <div role="group" aria-label="Confirm reset colors">
          <p style={{ margin: "4px 0" }}>Replace all your saved colors with the defaults?</p>
          <button type="button" onClick={() => void reset()}>
            Yes, reset colors
          </button>{" "}
          <button type="button" onClick={() => setAsking(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setMessage(null);
            setAsking(true);
          }}
        >
          Reset colors
        </button>
      )}
      {message && <p role={message.failed ? "alert" : "status"}>{message.text}</p>}
    </section>
  );
}
