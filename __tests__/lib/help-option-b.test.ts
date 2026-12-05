import { APP_VERSION_HARDENED, collectDiagnostics } from "@/lib/diagnostics";
import { HELP_ANSWERS } from "@/lib/help/feedback";
import {
  GITHUB_URL_MAX_CHARS,
  HELP_CATEGORIES,
  HELP_GITHUB_ISSUES_NEW,
  HELP_SUPPORT_EMAIL,
  MAILTO_URL_MAX_CHARS,
  buildDiagnosticsCopyText,
  buildGitHubIssueUrl,
  buildMailtoUrl,
  labelsForCategory,
  validateHelpReportFields,
} from "@/lib/help/option-b";

function sampleDiagnostics() {
  return collectDiagnostics({
    pathname: "/workshop",
    deckTitle: "Tearlaments",
    deckCardCount: 40,
    deckFormat: "TCG",
    lastClientError: null,
    viewport: "1440x900",
    userAgent: "Mozilla/5.0 Test",
    appVersion: APP_VERSION_HARDENED,
  });
}

describe("Help Option B URL generation", () => {
  it("lists the six locked answers including Option B report copy", () => {
    expect(HELP_ANSWERS.map((answer) => answer.title)).toEqual([
      "Where a deck opens",
      "How share import works",
      "Banlist and format",
      "What the Strategist will and will not do",
      "How to resume an unfinished deck",
      "How to send a report",
    ]);
    expect(HELP_ANSWERS.find((a) => a.id === "report")?.body).toMatch(/GitHub/i);
  });

  it("maps categories to the locked GitHub labels", () => {
    expect(HELP_CATEGORIES.map((c) => c.value)).toEqual(["bug", "card-data", "feedback"]);
    expect(labelsForCategory("bug")).toEqual(["bug", "needs-triage"]);
    expect(labelsForCategory("card-data")).toEqual(["card-data", "needs-triage"]);
    expect(labelsForCategory("feedback")).toEqual(["feedback", "needs-triage"]);
  });

  it("validates category and message", () => {
    expect(validateHelpReportFields({ category: "", message: "   " })).toEqual({
      category: "Select a category.",
      message: "Describe what happened.",
    });
  });

  it("builds a pre-filled GitHub Issues URL with labels and diagnostics", () => {
    const url = buildGitHubIssueUrl({
      category: "bug",
      message: "Hand trap chip showed poison.",
      includeDiagnostics: true,
      diagnostics: sampleDiagnostics(),
    });

    expect(url.startsWith(`${HELP_GITHUB_ISSUES_NEW}?`)).toBe(true);
    const parsed = new URL(url);
    expect(parsed.searchParams.get("title")).toContain("[Bug Report]");
    expect(parsed.searchParams.get("title")).toContain("Hand trap chip showed poison.");
    expect(parsed.searchParams.get("labels")).toBe("bug,needs-triage");
    const body = parsed.searchParams.get("body") ?? "";
    expect(body).toContain("## Summary / steps");
    expect(body).toContain("Hand trap chip showed poison.");
    expect(body).toContain("App version: v1-hardened");
    expect(body).toContain("Route: /workshop");
    expect(body).toContain("Tearlaments (40 cards)");
    expect(url.length).toBeLessThanOrEqual(GITHUB_URL_MAX_CHARS);
  });

  it("omits diagnostics from the GitHub body when unchecked", () => {
    const url = buildGitHubIssueUrl({
      category: "feedback",
      message: "Please add a dark mode toggle for Archives.",
      includeDiagnostics: false,
      diagnostics: sampleDiagnostics(),
    });
    const body = new URL(url).searchParams.get("body") ?? "";
    expect(body).not.toContain("## Diagnostics");
    expect(new URL(url).searchParams.get("labels")).toBe("feedback,needs-triage");
  });

  it("builds a mailto URL to the support inbox", () => {
    const url = buildMailtoUrl({
      category: "card-data",
      message: "Ash Blossom bitmask looks wrong.",
      includeDiagnostics: true,
      diagnostics: sampleDiagnostics(),
    });

    expect(url.startsWith(`mailto:${HELP_SUPPORT_EMAIL}?`)).toBe(true);
    const parsed = new URL(url);
    expect(parsed.searchParams.get("subject")).toContain("[Card Data / Bitmask]");
    expect(parsed.searchParams.get("body")).toContain("Ash Blossom bitmask looks wrong.");
    expect(parsed.searchParams.get("body")).toContain("App version: v1-hardened");
    expect(url.length).toBeLessThanOrEqual(MAILTO_URL_MAX_CHARS);
  });

  it("truncates oversized GitHub and mailto bodies safely", () => {
    // Prefer characters that expand under encodeURIComponent so caps trip reliably.
    const huge = "🎉\n".repeat(5000);
    const github = buildGitHubIssueUrl({
      category: "bug",
      message: huge,
      includeDiagnostics: true,
      diagnostics: sampleDiagnostics(),
    });
    const mailto = buildMailtoUrl({
      category: "bug",
      message: huge,
      includeDiagnostics: true,
      diagnostics: sampleDiagnostics(),
    });

    expect(github.length).toBeLessThanOrEqual(GITHUB_URL_MAX_CHARS);
    expect(mailto.length).toBeLessThanOrEqual(MAILTO_URL_MAX_CHARS);
    expect(github).toMatch(/Truncated/);
    expect(mailto).toMatch(/Truncated/);
  });

  it("builds clipboard diagnostics text", () => {
    const text = buildDiagnosticsCopyText("bug", "Broken save", sampleDiagnostics());
    expect(text).toContain("Category: Bug Report");
    expect(text).toContain("Broken save");
    expect(text).toContain("App version: v1-hardened");
  });
});
