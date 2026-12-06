import { HELP_ANSWERS } from "@/lib/help/feedback";
import {
  HELP_CATEGORIES,
  HELP_SUPPORT_EMAIL,
  buildIssueBody,
  buildIssueTitle,
  escapeHtml,
  labelsForCategory,
  sanitizePlainText,
  validateHelpReportFields,
} from "@/lib/help/option-b";
import { buildHelpEmailHtml } from "@/lib/help/email-template";
import { APP_VERSION_HARDENED, collectDiagnostics } from "@/lib/diagnostics";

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

describe("Help Option B redesign", () => {
  it("lists FAQ answers including submit copy", () => {
    expect(HELP_ANSWERS.map((answer) => answer.title)).toEqual([
      "Where a deck opens",
      "How share import works",
      "Banlist and format",
      "What the Strategist will and will not do",
      "How to resume an unfinished deck",
      "How to send feedback",
    ]);
    expect(HELP_ANSWERS.find((a) => a.id === "report")?.body).toMatch(/Submit Feedback/i);
    expect(HELP_ANSWERS.find((a) => a.id === "open")?.body).toMatch(/Saved Decks/i);
    expect(HELP_ANSWERS.find((a) => a.id === "open")?.body).toMatch(/Deck Builder/i);
    expect(HELP_ANSWERS.find((a) => a.id === "open")?.body).not.toMatch(/Archives|Workshop/i);
  });

  it("uses Brandin's radio labels and GitHub label pairs", () => {
    expect(HELP_CATEGORIES.map((c) => c.label)).toEqual([
      "Bug",
      "Card Data Issue",
      "App Feedback",
    ]);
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

  it("sanitizes and escapes untrusted input", () => {
    expect(sanitizePlainText("  hello\u0000<script>  ")).toBe("hello<script>");
    expect(escapeHtml(`<img src=x onerror=alert(1)>`)).toBe(
      "&lt;img src=x onerror=alert(1)&gt;",
    );
    expect(HELP_SUPPORT_EMAIL).toBe("barmenta.dev@gmail.com");
  });

  it("builds a GitHub issue body with diagnostics and reporter marker", () => {
    const body = buildIssueBody({
      category: "bug",
      message: "Hand trap chip showed poison.",
      diagnostics: sampleDiagnostics(),
      screenshotUrl: "https://example.com/shot.png",
      reporterEmail: "duelist@example.com",
      reporterId: "user-1",
    });
    expect(buildIssueTitle("bug", "Hand trap chip showed poison.")).toContain("[Bug]");
    expect(body).toContain("Hand trap chip showed poison.");
    expect(body).toContain("![screenshot](https://example.com/shot.png)");
    expect(body).toContain("App version: v1-hardened");
    expect(body).toContain("<!-- mda-user:user-1 -->");
  });

  it("builds branded HTML email with escaped user content", () => {
    const html = buildHelpEmailHtml({
      category: "feedback",
      message: "Please add <b>dark mode</b>",
      issueUrl: "https://github.com/brandoman2580-hub/master-deck-alchemist/issues/1",
      diagnostics: sampleDiagnostics(),
      reporterEmail: "duelist@example.com",
      logoCid: "mda-logo",
    });
    expect(html).toContain("Master Deck Alchemist");
    expect(html).toContain("cid:mda-logo");
    expect(html).toContain("App Feedback");
    expect(html).toContain("Please add &lt;b&gt;dark mode&lt;/b&gt;");
    expect(html).not.toContain("<b>dark mode</b>");
  });
});
