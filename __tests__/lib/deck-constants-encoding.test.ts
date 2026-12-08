import { CARD_ARCHETYPE_FILTERS } from "@/lib/constants";

describe("CARD_ARCHETYPE_FILTERS encoding", () => {
  it("keeps Battlin' Boxer with an ASCII apostrophe and no mojibake duplicate", () => {
    const battlin = CARD_ARCHETYPE_FILTERS.filter((entry) =>
      entry.value.toLowerCase().includes("battlin"),
    );

    expect(battlin.map((entry) => entry.value)).toEqual([
      "Battlin' Boxer",
      "Battlin' Boxing",
    ]);

    for (const entry of CARD_ARCHETYPE_FILTERS) {
      expect(entry.value).not.toMatch(/ΓÇ|â€|�/);
      expect(entry.label).not.toMatch(/ΓÇ|â€|�/);
    }
  });
});
