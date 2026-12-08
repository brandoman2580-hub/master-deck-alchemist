import {
  categoryLabel,
  escapeHtml,
  type HelpCategoryValue,
} from "@/lib/help/option-b";
import { formatDiagnosticsBlock, type DiagnosticContext } from "@/lib/diagnostics";

export type HelpEmailModel = {
  category: HelpCategoryValue;
  message: string;
  issueUrl: string | null;
  diagnostics: DiagnosticContext | null;
  reporterEmail: string | null;
  /** CID for the logo attachment, e.g. "mda-logo". */
  logoCid: string;
};

/**
 * Professionally designed HTML notification for Help Option B.
 * Wordmark + logo icon; user content is HTML-escaped.
 */
export function buildHelpEmailHtml(model: HelpEmailModel): string {
  const category = escapeHtml(categoryLabel(model.category));
  const message = escapeHtml(model.message).replace(/\n/g, "<br />");
  const reporter = escapeHtml(model.reporterEmail ?? "unknown");
  const issueRow = model.issueUrl
    ? `<p style="margin:0 0 16px;font-size:14px;line-height:1.5;"><a href="${escapeHtml(model.issueUrl)}" style="color:#0c3540;font-weight:600;">View GitHub Issue</a></p>`
    : "";
  const diagnostics = model.diagnostics
    ? `<pre style="margin:0;padding:12px;background:#0c0e12;color:#e2e8f0;font-size:12px;line-height:1.45;white-space:pre-wrap;border:1px solid #28303b;">${escapeHtml(formatDiagnosticsBlock(model.diagnostics))}</pre>`
    : `<p style="margin:0;color:#8a96a6;font-size:14px;">No diagnostics attached.</p>`;

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width" />
<title>Master Deck Alchemist Help</title></head>
<body style="margin:0;padding:0;background:#f3f5f7;font-family:Geist,Segoe UI,Helvetica,Arial,sans-serif;color:#14181f;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f5f7;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border:1px solid #d7dde5;border-collapse:collapse;">
        <tr>
          <td style="background:#0c0e12;padding:20px 24px;">
            <table role="presentation" cellspacing="0" cellpadding="0">
              <tr>
                <td style="vertical-align:middle;padding-right:12px;">
                  <img src="cid:${escapeHtml(model.logoCid)}" width="40" height="40" alt="Master Deck Alchemist" style="display:block;border:0;" />
                </td>
                <td style="vertical-align:middle;">
                  <div style="font-family:Orbitron,Impact,Arial Black,sans-serif;font-size:13px;letter-spacing:0.08em;text-transform:uppercase;color:#bfe5f3;font-weight:700;">Master Deck Alchemist</div>
                  <div style="margin-top:4px;font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#8a96a6;">Help feedback</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:24px;">
            <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#8a96a6;font-weight:700;">Category</p>
            <p style="margin:0 0 20px;font-size:16px;font-weight:600;color:#14181f;">${category}</p>
            <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#8a96a6;font-weight:700;">From</p>
            <p style="margin:0 0 20px;font-size:15px;color:#14181f;">${reporter}</p>
            ${issueRow}
            <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#8a96a6;font-weight:700;">What happened</p>
            <div style="margin:0 0 24px;padding:14px;border:1px solid #d7dde5;background:#f8fafc;font-size:15px;line-height:1.55;color:#14181f;">${message}</div>
            <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#8a96a6;font-weight:700;">Diagnostics</p>
            ${diagnostics}
          </td>
        </tr>
        <tr>
          <td style="padding:14px 24px;background:#14181f;color:#8a96a6;font-size:11px;letter-spacing:0.06em;text-transform:uppercase;">
            Master Deck Alchemist · Help Option B
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export function buildHelpEmailText(model: HelpEmailModel): string {
  const lines = [
    "Master Deck Alchemist — Help feedback",
    `Category: ${categoryLabel(model.category)}`,
    `From: ${model.reporterEmail ?? "unknown"}`,
    model.issueUrl ? `Issue: ${model.issueUrl}` : "Issue: (not created)",
    "",
    "What happened:",
    model.message,
  ];
  if (model.diagnostics) {
    lines.push("", "Diagnostics:", formatDiagnosticsBlock(model.diagnostics));
  }
  return lines.join("\n");
}
