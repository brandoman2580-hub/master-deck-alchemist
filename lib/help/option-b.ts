/**
 * Help Option B — single secure submit → GitHub Issue + branded email.
 * No feedback_reports table. Screenshots go to private object storage when configured.
 */

import {
  formatDiagnosticsBlock,
  type DiagnosticContext,
} from "@/lib/diagnostics";

export const HELP_GITHUB_REPO = "brandoman2580-hub/master-deck-alchemist";
export const HELP_SUPPORT_EMAIL = "barmenta.dev@gmail.com";
export const HELP_MESSAGE_MAX = 2000;
export const HELP_RATE_LIMIT = 5;
export const SCREENSHOT_MAX_BYTES = 2 * 1024 * 1024;
export const HELP_SCREENSHOT_BUCKET = "help-screenshots";

export const HELP_CATEGORIES = [
  {
    value: "bug",
    label: "Bug",
    labels: ["bug", "needs-triage"] as const,
  },
  {
    value: "card-data",
    label: "Card Data Issue",
    labels: ["card-data", "needs-triage"] as const,
  },
  {
    value: "feedback",
    label: "App Feedback",
    labels: ["feedback", "needs-triage"] as const,
  },
] as const;

export type HelpCategoryValue = (typeof HELP_CATEGORIES)[number]["value"];

export type HelpFieldErrors = Partial<
  Record<"category" | "message" | "screenshot", string>
>;

export type HelpFormState = {
  success: boolean;
  issueUrl?: string;
  error?: string;
  fieldErrors?: HelpFieldErrors;
};

export const HELP_INITIAL_STATE: HelpFormState = { success: false };

export function isHelpCategory(value: string): value is HelpCategoryValue {
  return HELP_CATEGORIES.some((category) => category.value === value);
}

export function labelsForCategory(category: HelpCategoryValue): readonly string[] {
  const match = HELP_CATEGORIES.find((entry) => entry.value === category);
  return match?.labels ?? ["needs-triage"];
}

export function categoryLabel(category: HelpCategoryValue): string {
  return HELP_CATEGORIES.find((entry) => entry.value === category)?.label ?? category;
}

export function validateHelpReportFields(input: {
  category: string;
  message: string;
}): HelpFieldErrors | null {
  const fieldErrors: HelpFieldErrors = {};
  if (!isHelpCategory(input.category)) {
    fieldErrors.category = "Select a category.";
  }
  const message = input.message.trim();
  if (!message) {
    fieldErrors.message = "Describe what happened.";
  } else if (message.length > HELP_MESSAGE_MAX) {
    fieldErrors.message = "The message must be 2,000 characters or fewer.";
  }
  return Object.keys(fieldErrors).length > 0 ? fieldErrors : null;
}

export function screenshotErrorMessage(
  kind: "empty" | "type" | "too-big" | "upload",
): string {
  if (kind === "empty") return "The selected file is empty.";
  if (kind === "too-big") return "The selected file must be smaller than 2 MB.";
  if (kind === "upload") return "The screenshot could not be uploaded. Try again.";
  return "The selected file must be a PNG, JPEG, or WebP.";
}

/** Escape text for safe inclusion in HTML email bodies. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Strip control chars and normalize newlines for GitHub / plain text. */
export function sanitizePlainText(value: string, max = HELP_MESSAGE_MAX): string {
  return value
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max);
}

export function buildIssueTitle(category: HelpCategoryValue, message: string): string {
  const summary = firstLine(message).slice(0, 80);
  return `[${categoryLabel(category)}] ${summary}`.trim().slice(0, 120);
}

export function buildIssueBody(input: {
  category: HelpCategoryValue;
  message: string;
  diagnostics: DiagnosticContext | null;
  screenshotUrl?: string | null;
  reporterEmail?: string | null;
  reporterId?: string | null;
}): string {
  const sections = [
    `## Category`,
    categoryLabel(input.category),
    "",
    `## Summary / steps`,
    sanitizePlainText(input.message),
  ];
  if (input.screenshotUrl) {
    sections.push("", "## Screenshot", `![screenshot](${input.screenshotUrl})`);
  }
  if (input.diagnostics) {
    sections.push(
      "",
      "## Diagnostics",
      "```",
      formatDiagnosticsBlock(input.diagnostics),
      "```",
    );
  }
  if (input.reporterEmail || input.reporterId) {
    sections.push(
      "",
      "---",
      `<!-- mda-user:${input.reporterId ?? "unknown"} -->`,
      `Reporter: ${input.reporterEmail ?? "(no email)"}`,
    );
  }
  return sections.join("\n");
}

function firstLine(message: string): string {
  return message.trim().split(/\r?\n/, 1)[0]?.trim() ?? "";
}
