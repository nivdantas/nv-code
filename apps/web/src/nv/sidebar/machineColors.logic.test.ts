import { describe, expect, it } from "vite-plus/test";

import { assignMachineColors, MACHINE_COLOR_PRESETS } from "./machineColors.logic";

describe("assignMachineColors", () => {
  it("assigns distinct presets in stable sorted-id order", () => {
    const colors = assignMachineColors(["vps-b", "vps-a", "vps-c"], {});
    expect(colors.get("vps-a")).toBe(MACHINE_COLOR_PRESETS[0].id);
    expect(colors.get("vps-b")).toBe(MACHINE_COLOR_PRESETS[1].id);
    expect(colors.get("vps-c")).toBe(MACHINE_COLOR_PRESETS[2].id);
  });

  it("keeps user choices and skips taken presets for auto-assigned machines", () => {
    const colors = assignMachineColors(["vps-a", "vps-b", "vps-c"], {
      "vps-b": "pink",
      "vps-c": "not-a-preset",
    });
    expect(colors.get("vps-b")).toBe("pink");
    expect(colors.get("vps-a")).toBe("sky");
    expect(colors.get("vps-c")).toBe("peach");
  });

  it("wraps around the palette when more than six remote machines exist", () => {
    const ids = Array.from({ length: 7 }, (_, i) => `env-${i}`);
    const colors = assignMachineColors(ids, {});
    expect(colors.get("env-6")).toBe(MACHINE_COLOR_PRESETS[0].id);
  });
});
