/**
 * Help Option B — GitHub Issues + mailto + Copy Diagnostics.
 * No Supabase tables or Edge Functions.
 */

import {
  formatDiagnosticsBlock,
  type DiagnosticContext,
} from "@/lib/diagnostics";

export const HELP_GITHUB_REPO = "brandoman2580-hub/master-deck-alchemist";
export const HELP_GITHUB_ISSUES_NEW = `https://github.com/${HELP_GITHUB_REPO}/issues/new`;
export const HELP_SUPPORT_EMAIL = "barmenta.dev@gmail.com";

/** Soft caps so generated links stay usable across browsers / mail clients. */
export const GITHUB_URL_MAX_CHARS = 7000;
export const MAILTO_URL_MAX_CHARS = 1800;
export const HELP_MESSAGE_MAX = 2000;

export const HELP_CATEGORIES = [
  {
    value: "bug",
    label: "Bug Report",
    labels: ["bug", "needs-triage"] as const,
  },
  {
    value: "card-data",
    label: "Card Data / Bitmask",
    labels: ["card-data", "needs-triage"] as const,
  },
  {
    value: "feedback",
    label: "Feature Feedback",
    labels: ["feedback", "needs-triage"] as const,
  },
] as const;

export type HelpCategoryValue = (typeof HELP_CATEGORIES)[number]["value"];

export type HelpReportDraft = {
  category: string;
  message: string;
  includeDiagnostics: boolean;
  diagnostics: DiagnosticContext;
};

export type HelpFieldErrors = Partial<Record<"category" | "message", string>>;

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

export function buildIssueTitle(category: HelpCategoryValue, message: string): string {
  const summary = firstLine(message).slice(0, 80);
  return `[${categoryLabel(category)}] ${summary}`.trim().slice(0, 120);
}

export function buildIssueBody(
  category: HelpCategoryValue,
  message: string,
  diagnostics: DiagnosticContext | null,
): string {
  const sections = [
    `## Category`,
    categoryLabel(category),
    "",
    `## Summary / steps`,
    message.trim(),
  ];
  if (diagnostics) {
    sections.push("", "## Diagnostics", "```", formatDiagnosticsBlock(diagnostics), "```");
  }
  return sections.join("\n");
}

export function buildDiagnosticsCopyText(
  category: HelpCategoryValue | null,
  message: string,
  diagnostics: DiagnosticContext,
): string {
  const lines = [
    "Master Deck Alchemist — Help diagnostics",
    category ? `Category: ${categoryLabel(category)}` : "Category: (not selected)",
    "",
    "Report:",
    message.trim() || "(empty)",
    "",
    "Diagnostics:",
    formatDiagnosticsBlock(diagnostics),
  ];
  return lines.join("\n");
}

export function buildGitHubIssueUrl(draft: HelpReportDraft): string {
  if (!isHelpCategory(draft.category)) {
    throw new Error("Invalid help category");
  }
  const category = draft.category;
  const title = buildIssueTitle(category, draft.message);
  const diagnostics = draft.includeDiagnostics ? draft.diagnostics : null;
  let body = buildIssueBody(category, draft.message, diagnostics);
  const labels = labelsForCategory(category).join(",");

  let url = composeGitHubUrl(title, body, labels);
  while (url.length > GITHUB_URL_MAX_CHARS && body.length > 120) {
    body = truncateWithNote(body, Math.floor(body.length * 0.85));
    url = composeGitHubUrl(title, body, labels);
  }
  if (url.length > GITHUB_URL_MAX_CHARS) {
    body = truncateWithNote(body, 200);
    url = composeGitHubUrl(title.slice(0, 60), body, labels);
  }
  return url;
}

export function buildMailtoUrl(draft: HelpReportDraft): string {
  if (!isHelpCategory(draft.category)) {
    throw new Error("Invalid help category");
  }
  const category = draft.category;
  const subject = buildIssueTitle(category, draft.message);
  const diagnostics = draft.includeDiagnostics ? draft.diagnostics : null;
  let body = buildIssueBody(category, draft.message, diagnostics).replace(/```/g, "");

  let url = composeMailtoUrl(subject, body);
  while (url.length > MAILTO_URL_MAX_CHARS && body.length > 80) {
    body = truncateWithNote(body, Math.floor(body.length * 0.8));
    url = composeMailtoUrl(subject, body);
  }
  if (url.length > MAILTO_URL_MAX_CHARS) {
    body = truncateWithNote(body, 120);
    url = composeMailtoUrl(subject.slice(0, 60), body);
  }
  return url;
}

function composeGitHubUrl(title: string, body: string, labels: string): string {
  const params = new URLSearchParams({ title, body, labels });
  return `${HELP_GITHUB_ISSUES_NEW}?${params.toString()}`;
}

function composeMailtoUrl(subject: string, body: string): string {
  const params = new URLSearchParams({ subject, body });
  return `mailto:${HELP_SUPPORT_EMAIL}?${params.toString()}`;
}

function firstLine(message: string): string {
  return message.trim().split(/\r?\n/, 1)[0]?.trim() ?? "";
}

function truncateWithNote(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  const note = "\n\n[Truncated for URL length — use Copy Diagnostics for the full block.]";
  const budget = Math.max(0, maxChars - note.length);
  return `${value.slice(0, budget).trimEnd()}${note}`;
}
