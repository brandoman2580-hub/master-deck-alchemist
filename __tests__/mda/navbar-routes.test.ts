import { PRIMARY_NAV_ITEMS } from "@/components/navbar";

/**
 * PR 1b restores production v1 chrome. Primary nav is Builder / Saved / Tester.
 * Workshop is no longer a primary destination (URL redirects to /deck-builder).
 */
describe("PRIMARY_NAV_ITEMS", () => {
  it("includes production v1 destinations", () => {
    expect(PRIMARY_NAV_ITEMS.map((item) => item.href)).toEqual([
      "/deck-builder",
      "/saved-decks",
      "/deck-tester",
    ]);
  });

  it("does not expose Workshop as a primary nav item", () => {
    const hrefs = PRIMARY_NAV_ITEMS.map((item) => item.href);
    expect(hrefs).not.toContain("/workshop");
    expect(
      PRIMARY_NAV_ITEMS.some((item) => item.name === "Workshop"),
    ).toBe(false);
  });
});
