/**
 * @jest-environment jsdom
 */
import React, { StrictMode } from "react";
import { TextDecoder, TextEncoder } from "util";
import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { Badge } from "@/components/ui/badge";

Object.assign(globalThis, { TextEncoder, TextDecoder });
// react-dom/server's browser build needs TextEncoder at import time (absent in jsdom).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { renderToString } = require("react-dom/server") as typeof import("react-dom/server");

function BetaBadge() {
  return (
    <Badge variant="outline" className="text-xs">
      Beta
    </Badge>
  );
}

describe("Badge SSR hydration", () => {
  beforeAll(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        addListener: jest.fn(),
        removeListener: jest.fn(),
      }),
    });
  });

  it("hydrates the Workshop Beta badge in StrictMode without a server/client mismatch", async () => {
    const tree = (
      <StrictMode>
        <BetaBadge />
      </StrictMode>
    );
    const container = document.createElement("div");
    container.innerHTML = renderToString(tree);
    document.body.appendChild(container);
    const serverHtml = container.innerHTML;

    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      await act(async () => {
        hydrateRoot(container, tree);
      });
      const hydrationErrors = errorSpy.mock.calls.filter((args) =>
        /hydrat|did not match|server rendered/i.test(args.map(String).join(" ")),
      );
      expect(hydrationErrors).toEqual([]);
    } finally {
      errorSpy.mockRestore();
      container.remove();
    }

    // Server markup renders the settled state, so first paint needs no animation
    // and React 19's StrictMode double render cannot flip `initial` mid-hydration.
    expect(serverHtml).toContain("Beta");
    expect(serverHtml).not.toMatch(/opacity:\s*0\.8/);
    expect(serverHtml).not.toMatch(/scale\(0\.9\)/);
  });

  it("still plays the entrance animation for badges mounted after hydration", async () => {
    const { render } = await import("@testing-library/react");
    const { container } = render(<BetaBadge />);
    const style = (container.firstElementChild as HTMLElement).getAttribute("style") ?? "";
    expect(style).toMatch(/opacity:\s*0\.8|scale\(0\.9\)/);
  });
});
