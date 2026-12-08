/**
 * Workshop soft-CTA redirect hints — combo/matchup stripped in PR5.
 */
import {
  mergeCoachRedirectHint,
  resolveWorkshopTabRedirect,
} from "@/lib/engine";

describe("resolveWorkshopTabRedirect (PR5 strip)", () => {
  it("never returns workshop_matchups", () => {
    expect(
      resolveWorkshopTabRedirect({
        mode: "qa",
        qaFocus: "meta_matchup",
        matchupCount: 2,
        comboLineCount: 0,
      }),
    ).toBeUndefined();
  });

  it("never returns workshop_combos", () => {
    expect(
      resolveWorkshopTabRedirect({
        mode: "qa",
        qaFocus: "play_line",
        matchupCount: 2,
        comboLineCount: 1,
      }),
    ).toBeUndefined();
  });

  it("stays undefined for tune / synergy modes", () => {
    expect(
      resolveWorkshopTabRedirect({
        mode: "tune_copies",
        qaFocus: "play_line",
        matchupCount: 2,
        comboLineCount: 2,
      }),
    ).toBeUndefined();
  });
});

describe("mergeCoachRedirectHint (PR5 strip)", () => {
  it("keeps OOB meta_panel when no workshop hint", () => {
    expect(
      mergeCoachRedirectHint({
        existing: "meta_panel",
        workshopHint: undefined,
      }),
    ).toBe("meta_panel");
  });

  it("drops combo / matchup soft-directs", () => {
    expect(
      mergeCoachRedirectHint({
        existing: undefined,
        workshopHint: "workshop_combos",
      }),
    ).toBeUndefined();
    expect(
      mergeCoachRedirectHint({
        existing: "workshop_matchups",
        workshopHint: undefined,
      }),
    ).toBeUndefined();
  });
});
