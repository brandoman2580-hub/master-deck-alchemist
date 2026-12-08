import nextConfig from "../../next.config.mjs";

describe("legacy route redirects", () => {
  it("redirects old builder and archives paths to canonical routes", async () => {
    const redirects =
      typeof nextConfig.redirects === "function"
        ? await nextConfig.redirects()
        : [];

    expect(redirects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "/deck-builder",
          destination: "/workshop",
        }),
        expect.objectContaining({
          source: "/saved-decks",
          destination: "/deck-archives",
        }),
      ]),
    );

    expect(redirects).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "/workshop",
          destination: "/deck-builder",
        }),
      ]),
    );
  });
});
