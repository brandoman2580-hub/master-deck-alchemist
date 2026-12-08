import { collectDiagnostics, type DiagnosticContext } from "@/lib/diagnostics";
import {
  HELP_RATE_LIMIT,
  buildIssueBody,
  buildIssueTitle,
  categoryLabel,
  isHelpCategory,
  labelsForCategory,
  sanitizePlainText,
  screenshotErrorMessage,
  validateHelpReportFields,
  type HelpFormState,
} from "@/lib/help/option-b";
import { buildHelpEmailHtml, buildHelpEmailText } from "@/lib/help/email-template";
import {
  ScreenshotReject,
  stripImageMetadata,
  type StrippedScreenshot,
} from "@/lib/help/strip-image";

export type HelpSubmission = {
  category: string;
  message: string;
  pathname: string;
  deckTitle: string | null;
  deckCardCount: number | null;
  deckFormat: string | null;
  lastClientError: string | null;
  viewport: string | null;
  userAgent: string | null;
  screenshot: Uint8Array | null;
};

export type HelpPorts = {
  getUser: () => Promise<{ id: string; email: string | null } | null>;
  countRecent: (userId: string) => Promise<number>;
  createGitHubIssue: (input: {
    title: string;
    body: string;
    labels: string[];
  }) => Promise<{ url: string; number: number }>;
  uploadScreenshot: (
    path: string,
    file: StrippedScreenshot,
  ) => Promise<{ signedUrl: string | null }>;
  screenshotStorageReady: boolean;
  sendEmail: (input: {
    subject: string;
    html: string;
    text: string;
    screenshot: StrippedScreenshot | null;
    logoBytes: Uint8Array;
    logoContentType: string;
  }) => Promise<void>;
  readLogo: () => Promise<{ bytes: Uint8Array; contentType: string }>;
};

/**
 * Authenticated Help Option B submit: validate → screenshot → GitHub → email.
 * Never writes to feedback_reports.
 */
export async function submitHelpReport(
  input: HelpSubmission,
  ports: HelpPorts,
): Promise<HelpFormState> {
  const user = await ports.getUser();
  if (!user) {
    return { success: false, error: "Sign in to send feedback." };
  }

  const fieldErrors = validateHelpReportFields(input);
  if (fieldErrors) return { success: false, fieldErrors };
  if (!isHelpCategory(input.category)) {
    return { success: false, fieldErrors: { category: "Select a category." } };
  }
  const category = input.category;
  const message = sanitizePlainText(input.message);

  let screenshot: StrippedScreenshot | null = null;
  if (input.screenshot && input.screenshot.byteLength > 0) {
    try {
      screenshot = stripImageMetadata(input.screenshot);
    } catch (error) {
      const msg =
        error instanceof ScreenshotReject
          ? error.messageText
          : screenshotErrorMessage("type");
      return { success: false, fieldErrors: { screenshot: msg } };
    }
  }

  const recent = await ports.countRecent(user.id);
  if (recent >= HELP_RATE_LIMIT) {
    return {
      success: false,
      error: "You can send 5 reports an hour. Try again later.",
    };
  }

  const diagnostics: DiagnosticContext = collectDiagnostics({
    pathname: input.pathname,
    deckTitle: input.deckTitle,
    deckCardCount: input.deckCardCount,
    deckFormat: input.deckFormat,
    lastClientError: input.lastClientError,
    viewport: input.viewport,
    userAgent: input.userAgent,
  });

  let screenshotUrl: string | null = null;
  if (screenshot && ports.screenshotStorageReady) {
    const path = `${user.id}/${Date.now()}.${screenshot.extension}`;
    try {
      const uploaded = await ports.uploadScreenshot(path, screenshot);
      screenshotUrl = uploaded.signedUrl;
    } catch (error) {
      // Email still carries the file; GitHub issue proceeds without an image URL.
      console.error("Help screenshot upload failed; continuing with email attachment.", error);
    }
  }

  const title = buildIssueTitle(category, message);
  const body = buildIssueBody({
    category,
    message,
    diagnostics,
    screenshotUrl,
    reporterEmail: user.email,
    reporterId: user.id,
  });
  const labels = [...labelsForCategory(category)];

  let issueUrl: string | null = null;
  try {
    const issue = await ports.createGitHubIssue({ title, body, labels });
    issueUrl = issue.url;
  } catch (error) {
    console.error("Help GitHub issue failed.", error);
    const detail = error instanceof Error ? error.message : "";
    if (detail.includes("HELP_GITHUB_TOKEN is not configured")) {
      return {
        success: false,
        error:
          "Help is not configured on this deployment (missing HELP_GITHUB_TOKEN). Set it for Preview, then redeploy.",
      };
    }
    if (/\b401\b/.test(detail)) {
      return {
        success: false,
        error:
          "GitHub rejected HELP_GITHUB_TOKEN (401 Bad credentials). Token is present but invalid — check for quotes/Bearer prefix in Vercel, regenerate the PAT, update Preview+Production, and redeploy.",
      };
    }
    if (/\b403\b/.test(detail)) {
      return {
        success: false,
        error:
          "GitHub rejected HELP_GITHUB_TOKEN (403). Fine-grained PAT must use Resource owner brandoman2580-hub, Repository access “Only select repositories” → master-deck-alchemist (not “Public repositories”), and Issues → Read and write. Then redeploy.",
      };
    }
    return {
      success: false,
      error: "Could not create the GitHub issue. Try again later.",
    };
  }

  try {
    const logo = await ports.readLogo();
    const emailModel = {
      category,
      message,
      issueUrl,
      diagnostics,
      reporterEmail: user.email,
      logoCid: "mda-logo",
    };
    await ports.sendEmail({
      subject: `MDA Help · ${categoryLabel(category)} · ${title.replace(/^\[[^\]]+\]\s*/, "").slice(0, 60)}`,
      html: buildHelpEmailHtml(emailModel),
      text: buildHelpEmailText(emailModel),
      screenshot,
      logoBytes: logo.bytes,
      logoContentType: logo.contentType,
    });
  } catch (error) {
    // Issue already created — surface partial success with the issue link.
    console.error("Help email failed after GitHub issue was created.", error);
    return {
      success: true,
      issueUrl: issueUrl ?? undefined,
      error: "Issue created, but the notification email could not be sent.",
    };
  }

  return { success: true, issueUrl: issueUrl ?? undefined };
}
