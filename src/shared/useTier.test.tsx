import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createFakeBridge, fakeTier } from "../platform/fakeBridge";
import { isLimited, useTier } from "./useTier";

describe("useTier", () => {
  it("reads the tier, then follows changes", async () => {
    const bridge = createFakeBridge({ tier: fakeTier("trial") });
    const { result } = renderHook(() => useTier(bridge, () => {}));
    await waitFor(() => expect(result.current?.tier).toBe("trial"));
    act(() => bridge.setTier(fakeTier("free")));
    expect(result.current?.tier).toBe("free");
  });

  it("the Expired notice clears once acknowledged", async () => {
    const bridge = createFakeBridge({ tier: fakeTier("expired") });
    const { result } = renderHook(() => useTier(bridge, () => {}));
    await waitFor(() => expect(result.current?.expiredNotice).toBe("trial"));
    await act(() => bridge.acknowledgeExpiredNotice());
    expect(result.current?.expiredNotice).toBeNull();
  });
});

describe("isLimited", () => {
  it("is true for Free only, and never before the tier is known", () => {
    expect(isLimited(fakeTier("free"))).toBe(true);
    expect(isLimited(fakeTier("expired"))).toBe(true);
    for (const name of ["trial", "premium", "offline", "unlimited"]) expect(isLimited(fakeTier(name)), name).toBe(false);
    expect(isLimited(null)).toBe(false);
  });
});
