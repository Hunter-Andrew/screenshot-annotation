/**
 * Where Windows keeps the "Print Screen opens Snipping Tool" toggle, and what it is called. Windows 11 and
 * Windows 10 differ (Microsoft Store ticket 02); the backend says which one this is.
 */
export interface PrintScreenSetting {
  /** The toggle's label in Windows Settings. */
  toggle: string;
  /** The path to the toggle in Windows Settings, ending with the toggle's label. */
  path: string;
  /** What "Open Windows setting" opens, and what to click next. */
  openHint: string;
}

export function printScreenSetting(windows10: boolean): PrintScreenSetting {
  if (windows10) {
    const toggle = "Use the PrtScn button to open screen snipping";
    return {
      toggle,
      path: `Ease of Access > Keyboard > ${toggle}`,
      openHint: `“Open Windows setting” opens Windows Settings at Ease of Access > Keyboard, where “${toggle}” is.`,
    };
  }
  const toggle = "Use the Print screen button to open screen capturing";
  return {
    toggle,
    path: `Bluetooth & devices > Keyboard > ${toggle}`,
    openHint:
      `“Open Windows setting” opens Windows Settings at Bluetooth & devices: click Keyboard, then ` +
      `“${toggle}”. On some Windows builds it is under Accessibility > Keyboard instead.`,
  };
}
