import { describe, expect, it } from "vitest";
import defaultCapability from "../../src-tauri/capabilities/default.json";

describe("main window opener capability", () => {
  it("allows the main window to open http and https links", () => {
    const openerPermission = defaultCapability.permissions.find(
      (permission) =>
        typeof permission === "object" &&
        permission.identifier === "opener:allow-open-url",
    ) as { identifier: string; allow?: Array<{ url: string }> } | undefined;

    expect(openerPermission?.identifier).toBe("opener:allow-open-url");
    expect(openerPermission?.allow).toEqual([
      { url: "http://*" },
      { url: "https://*" },
    ]);
  });
});
