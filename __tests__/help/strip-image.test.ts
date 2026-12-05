import { stripImageMetadata, ScreenshotReject } from "@/lib/help/strip-image";

describe("stripImageMetadata", () => {
  it("accepts a minimal JPEG and returns jpeg bytes", () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
    const result = stripImageMetadata(jpeg);
    expect(result.contentType).toBe("image/jpeg");
    expect(result.extension).toBe("jpg");
  });

  it("rejects empty and unknown payloads", () => {
    expect(() => stripImageMetadata(new Uint8Array())).toThrow(ScreenshotReject);
    expect(() => stripImageMetadata(Uint8Array.from([1, 2, 3]))).toThrow(ScreenshotReject);
  });
});
