import { useEffect, useState } from "react";
import type { PlatformBridge } from "../platform/bridge";
import { formatCombo } from "./hotkey";
import { shouldShowPrintScreenNotice } from "./noticeRule";
import { printScreenSetting } from "./printScreenSetting";

/**
 * One-time notice: Print Screen still opens Snipping Tool. The user flips the Windows toggle
 * themselves (via the deep link); the app never writes that setting.
 */
export function PrintScreenNotice({ bridge }: { bridge: PlatformBridge }) {
  const [visible, setVisible] = useState(false);
  const [keepLabel, setKeepLabel] = useState("Ctrl+Shift+S");
  const [windows10, setWindows10] = useState(false);

  useEffect(() => {
    void Promise.all([bridge.getPrintScreenNotice(), bridge.getHotkey()]).then(([notice, hotkey]) => {
      setKeepLabel(formatCombo(hotkey.accelerator));
      setWindows10(notice.windows10);
      setVisible(shouldShowPrintScreenNotice(notice));
    });
  }, [bridge]);

  if (!visible) return null;
  const setting = printScreenSetting(windows10);
  const answer = (open: boolean) => async () => {
    if (open) await bridge.openKeyboardSettings();
    await bridge.dismissPrintScreenNotice();
    setVisible(false);
  };
  return (
    <section aria-labelledby="ps-heading" className="notice">
      <h2 id="ps-heading" style={{ fontSize: 15 }}>
        Print Screen
      </h2>
      <p>
        Print Screen opens Snipping Tool. Use it for Sigil instead? Open the Windows setting, turn off
        &ldquo;{setting.toggle}&rdquo; (Settings &gt; {setting.path}), then record Print Screen as the capture hotkey
        above.
      </p>
      <p>
        {setting.openHint} The app never changes that setting itself. Either button closes this notice for good: it only appears once. If Print
        Screen is your hotkey while Windows still owns the key, a warning stays under the hotkey field until the
        setting is off.
      </p>
      <button type="button" onClick={answer(true)}>
        Open Windows setting
      </button>{" "}
      <button type="button" onClick={answer(false)}>
        Keep {keepLabel}
      </button>
    </section>
  );
}
