import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Hard guard: Help Option B must never reintroduce the DB feedback_reports
 * server-action path. Brandin's failure payload
 * `[{"success":false,"error":"The report could not be sent. Try again."},"$K1"]`
 * is the Next.js Flight wrapper around `sendFeedback` from `app/help/actions.ts`.
 */
describe("Help Option B — no DB report API", () => {
  const root = process.cwd();

  it("does not ship the deleted server action or screenshot pipeline", () => {
    expect(existsSync(path.join(root, "app/help/actions.ts"))).toBe(false);
    expect(existsSync(path.join(root, "lib/help/submit-feedback.ts"))).toBe(false);
    expect(existsSync(path.join(root, "lib/help/strip-image.ts"))).toBe(false);
  });

  it("Help dialog source never calls sendFeedback or Send report", () => {
    const source = readFileSync(
      path.join(root, "components/mda/help/help-dialog.tsx"),
      "utf8",
    );
    expect(source).not.toMatch(/sendFeedback/);
    expect(source).not.toMatch(/app\/help\/actions/);
    expect(source).not.toMatch(/The report could not be sent/);
    expect(source).not.toMatch(/Send report/);
    expect(source).toMatch(/Open GitHub Issue/);
    expect(source).toMatch(/Send via Email/);
    expect(source).toMatch(/Copy Diagnostics/);
    expect(source).toMatch(/buildGitHubIssueUrl/);
    expect(source).toMatch(/buildMailtoUrl/);
  });
});
