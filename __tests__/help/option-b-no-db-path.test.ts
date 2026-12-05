import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Help Option B may use a server action, but must never write to feedback_reports
 * or revive the old sendFeedback / Send report UX.
 */
describe("Help Option B — no feedback_reports path", () => {
  const root = process.cwd();

  it("does not ship the deleted feedback_reports submit pipeline", () => {
    expect(existsSync(path.join(root, "lib/help/submit-feedback.ts"))).toBe(false);
    const actions = readFileSync(path.join(root, "app/help/actions.ts"), "utf8");
    expect(actions).not.toMatch(/feedback_reports/);
    expect(actions).not.toMatch(/sendFeedback/);
    expect(actions).toMatch(/submitHelpFeedback/);
    expect(actions).toMatch(/HELP_GITHUB_TOKEN/);
  });

  it("Help dialog uses one Submit Feedback button", () => {
    const source = readFileSync(
      path.join(root, "components/mda/help/help-dialog.tsx"),
      "utf8",
    );
    expect(source).not.toMatch(/sendFeedback/);
    expect(source).not.toMatch(/Send report/);
    expect(source).not.toMatch(/Open GitHub Issue/);
    expect(source).not.toMatch(/Copy Diagnostics/);
    expect(source).toMatch(/Submit Feedback/);
    expect(source).toMatch(/submitHelpFeedback/);
  });
});
