import { PRIMARY_NAV_ITEMS } from "@/components/navbar";

/**
 * Canonical primary nav: `/workshop`, `/deck-archives`, `/deck-tester`.
 * Legacy `/deck-builder` and `/saved-decks` redirect via next.config.
 */
describe("PRIMARY_NAV_ITEMS", () => {
  it("includes canonical destinations only", () => {
    expect(PRIMARY_NAV_ITEMS.map((item) => item.href)).toEqual([
      "/workshop",
      "/deck-archives",
      "/deck-tester",
    ]);
  });

  it("does not expose legacy path names in primary nav", () => {
    const hrefs = PRIMARY_NAV_ITEMS.map((item) => item.href);
    expect(hrefs).not.toContain("/deck-builder");
    expect(hrefs).not.toContain("/saved-decks");
  });
});
