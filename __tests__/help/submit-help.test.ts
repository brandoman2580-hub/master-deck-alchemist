import { submitHelpReport, type HelpPorts } from "@/lib/help/submit-help";
import type { StrippedScreenshot } from "@/lib/help/strip-image";

const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);

function ports(overrides: Partial<HelpPorts> = {}): HelpPorts {
  const base: HelpPorts = {
    screenshotStorageReady: true,
    async getUser() {
      return { id: "user-1", email: "duelist@example.com" };
    },
    async countRecent() {
      return 0;
    },
    async createGitHubIssue() {
      return {
        url: "https://github.com/brandoman2580-hub/master-deck-alchemist/issues/99",
        number: 99,
      };
    },
    async uploadScreenshot() {
      return { signedUrl: "https://signed.example/shot.jpg" };
    },
    async sendEmail() {},
    async readLogo() {
      return { bytes: Uint8Array.from([1, 2, 3]), contentType: "image/svg+xml" };
    },
  };
  return { ...base, ...overrides };
}

function draft(overrides: Partial<Parameters<typeof submitHelpReport>[0]> = {}) {
  return {
    category: "bug",
    message: "Save failed after rename.",
    pathname: "/workshop",
    deckTitle: "Blue-Eyes",
    deckCardCount: 41,
    deckFormat: "TCG",
    lastClientError: null,
    viewport: "1280x720",
    userAgent: "Jest",
    screenshot: null as Uint8Array | null,
    ...overrides,
  };
}

describe("submitHelpReport", () => {
  it("requires sign-in", async () => {
    const result = await submitHelpReport(
      draft(),
      ports({ getUser: async () => null }),
    );
    expect(result).toEqual({ success: false, error: "Sign in to send feedback." });
  });

  it("creates a GitHub issue and sends email", async () => {
    const createGitHubIssue = jest.fn(async () => ({
      url: "https://github.com/brandoman2580-hub/master-deck-alchemist/issues/99",
      number: 99,
    }));
    const sendEmail = jest.fn(async () => undefined);
    const result = await submitHelpReport(
      draft({ screenshot: jpeg }),
      ports({ createGitHubIssue, sendEmail }),
    );
    expect(result.success).toBe(true);
    expect(result.issueUrl).toContain("/issues/99");
    expect(createGitHubIssue).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringContaining("[Bug]"),
        labels: ["bug", "needs-triage"],
      }),
    );
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: expect.stringContaining("MDA Help"),
        screenshot: expect.objectContaining({
          extension: "jpg",
        }) as StrippedScreenshot,
      }),
    );
  });

  it("rate-limits after five reports", async () => {
    const result = await submitHelpReport(
      draft(),
      ports({ countRecent: async () => 5 }),
    );
    expect(result.error).toMatch(/5 reports/i);
  });

  it("rejects non-image screenshots", async () => {
    const result = await submitHelpReport(
      draft({ screenshot: Uint8Array.from([1, 2, 3]) }),
      ports(),
    );
    expect(result.fieldErrors?.screenshot).toMatch(/PNG, JPEG, or WebP/i);
  });

  it("still succeeds when email fails after the issue is created", async () => {
    const result = await submitHelpReport(
      draft(),
      ports({
        sendEmail: async () => {
          throw new Error("resend down");
        },
      }),
    );
    expect(result.success).toBe(true);
    expect(result.issueUrl).toContain("/issues/99");
    expect(result.error).toMatch(/email/i);
  });

  it("surfaces a clear error when HELP_GITHUB_TOKEN is missing", async () => {
    const result = await submitHelpReport(
      draft(),
      ports({
        createGitHubIssue: async () => {
          throw new Error("HELP_GITHUB_TOKEN is not configured.");
        },
      }),
    );
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/HELP_GITHUB_TOKEN/i);
  });

  it("surfaces a clear error when GitHub returns 401", async () => {
    const result = await submitHelpReport(
      draft(),
      ports({
        createGitHubIssue: async () => {
          throw new Error("GitHub issue create failed: 401 Bad credentials");
        },
      }),
    );
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/401 Bad credentials/i);
  });

  it("surfaces a clear error when GitHub returns 403", async () => {
    const result = await submitHelpReport(
      draft(),
      ports({
        createGitHubIssue: async () => {
          throw new Error(
            'GitHub issue create failed: 403 {"message":"Resource not accessible by personal access token"}',
          );
        },
      }),
    );
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/403/i);
    expect(result.error).toMatch(/Only select repositories|Issues/i);
  });
});
