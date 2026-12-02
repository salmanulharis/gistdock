import { describe, expect, it } from "vitest";
import { detailsMode, maxPanelWidth, maxSidebarWidth, sidebarFits } from "./layout";
import { layoutMigration } from "@/stores/settings";
import { showHitLine } from "./explorer";

describe("design B responsive rules", () => {
  it("docks details only when the reader keeps 640 px", () => {
    // window − sidebar 320
    expect(detailsMode(1920 - 320, 360, null)).toBe("side");
    expect(detailsMode(1320 - 320, 360, null)).toBe("side");
    expect(detailsMode(1100 - 320, 360, null)).toBe("replace");
    expect(detailsMode(1320 - 420, 360, null)).toBe("replace"); // sidebar dragged to 420
  });
  it("needs 24 px extra to go back to side by side (no flicker)", () => {
    expect(detailsMode(1000, 360, "replace")).toBe("replace");
    expect(detailsMode(1023, 360, "replace")).toBe("replace");
    expect(detailsMode(1024, 360, "replace")).toBe("side");
    expect(detailsMode(1000, 360, "side")).toBe("side");
    expect(detailsMode(999, 360, "side")).toBe("replace");
  });
  it("keeps the sidebar docked down to about 900 px windows", () => {
    expect(sidebarFits(900, 320)).toBe(true);
    expect(sidebarFits(899, 320)).toBe(false);
    expect(sidebarFits(1100, 320)).toBe(true);
  });
  it("clamps drags so they never hide the sidebar or flip the details mode", () => {
    expect(maxSidebarWidth(1000, 520, 280)).toBe(420);
    expect(maxSidebarWidth(1920, 520, 280)).toBe(520);
    expect(maxPanelWidth(1000, 560, 320)).toBe(360);
    expect(maxPanelWidth(1600, 560, 320)).toBe(560);
  });
});

describe("layout migration (1.2, 1.2.1)", () => {
  it("switches the sidebar on and moves old default widths only", () => {
    expect(layoutMigration({ libraryDocked: false, libraryDockedWidth: 340, detailsPanelWidth: 340, explorerCollapsed: true } as never)).toEqual({
      uiLayout: 3,
      libraryDocked: true,
      explorerCollapsed: false,
      libraryDockedWidth: 320,
      detailsPanelWidth: 360,
      readingWidth: "wide",
    });
  });
  it("1.2 → 1.2.1: Preview moves from the old default to Wide 860, keeps a deliberate choice, leaves the sidebar alone", () => {
    expect(layoutMigration({ uiLayout: 2, readingWidth: "comfortable", libraryDocked: false } as never)).toEqual({ uiLayout: 3, readingWidth: "wide" });
    expect(layoutMigration({ uiLayout: 2, readingWidth: "narrow" } as never)).toEqual({ uiLayout: 3 });
    expect(layoutMigration({ uiLayout: 2, readingWidth: "full" } as never)).toEqual({ uiLayout: 3 });
  });
  it("keeps widths the user chose", () => {
    const p = layoutMigration({ libraryDockedWidth: 410, detailsPanelWidth: 500 } as never)!;
    expect(p.libraryDockedWidth).toBeUndefined();
    expect(p.detailsPanelWidth).toBeUndefined();
  });
  it("runs once", () => {
    expect(layoutMigration({ uiLayout: 3, libraryDocked: false, readingWidth: "comfortable" } as never)).toBeNull();
  });
});

describe("filter hit line", () => {
  it("is hidden when only the title matched or the line repeats the title", () => {
    expect(showHitLine("Bug triage prompt", "triage", "Bug triage prompt")).toBe(false);
    expect(showHitLine("Bug triage prompt", "severity", "# Bug triage prompt")).toBe(false);
    expect(showHitLine("Bug triage prompt", "severity", "Rate the severity first")).toBe(true);
    expect(showHitLine("Bug triage prompt", "severity", "")).toBe(false);
  });
});
