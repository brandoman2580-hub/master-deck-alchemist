"use server";

import { createClient as createServiceClient } from "@supabase/supabase-js";
import path from "node:path";
import process from "node:process";
import { headers } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import {
  HELP_GITHUB_REPO,
  HELP_SCREENSHOT_BUCKET,
  HELP_SUPPORT_EMAIL,
  type HelpFormState,
} from "@/lib/help/option-b";
import { submitHelpReport, type HelpPorts } from "@/lib/help/submit-help";

const SIGNED_URL_SECONDS = 60 * 60 * 24 * 7;
const LOGO_CID = "mda-logo";

/**
 * Single Help Option B submit — GitHub Issue + branded Resend email.
 * Resend pattern: https://resend.com/docs/send-with-nextjs
 *
 * Env (server only):
 * - HELP_GITHUB_TOKEN
 * - RESEND_API_KEY
 * - HELP_FROM — must be a Resend-verified domain address, e.g.
 *   `Master Deck Alchemist <noreply@masterdeckalchemist.com>`
 *   (cannot be @gmail.com)
 * - optional HELP_TO — inbox that receives mail (Gmail OK), defaults to
 *   barmenta.dev@gmail.com; also used as replyTo
 * - SUPABASE_SERVICE_ROLE_KEY for private screenshot storage
 *
 * Note: this file may only export async functions (`"use server"` rule).
 * Import HELP_INITIAL_STATE from `@/lib/help/option-b`, not from here.
 */
export async function submitHelpFeedback(
  _prev: HelpFormState,
  formData: FormData,
): Promise<HelpFormState> {
  // Entire body must be catchable — uncaught throws become opaque RSC digests.
  try {
    if (!formData) return _prev;

    if (!(await isTrustedOrigin())) {
      return { success: false, error: "Invalid request origin." };
    }

    const file = formData.get("screenshot");
    let screenshot: Uint8Array | null = null;
    if (file instanceof File && file.size > 0) {
      screenshot = new Uint8Array(await file.arrayBuffer());
    }

    return await submitHelpReport(
      {
        category: String(formData.get("category") ?? ""),
        message: String(formData.get("message") ?? ""),
        pathname: String(formData.get("pathname") ?? ""),
        deckTitle: emptyToNull(String(formData.get("deckTitle") ?? "")),
        deckCardCount: parseOptionalCount(formData.get("deckCardCount")),
        deckFormat: emptyToNull(String(formData.get("deckFormat") ?? "")),
        lastClientError: emptyToNull(String(formData.get("lastClientError") ?? "")),
        viewport: emptyToNull(String(formData.get("viewport") ?? "")),
        userAgent: emptyToNull(String(formData.get("userAgent") ?? "")),
        screenshot,
      },
      await createHelpPorts(),
    );
  } catch (error) {
    console.error("Help submit failed.", error);
    const detail = error instanceof Error ? error.message : "";
    if (detail.includes("HELP_GITHUB_TOKEN is not configured")) {
      return {
        success: false,
        error:
          "Help is not configured on this deployment (missing HELP_GITHUB_TOKEN). Set it for Preview, then redeploy.",
      };
    }
    return { success: false, error: "Feedback could not be sent. Try again." };
  }
}

/**
 * Soft same-origin check (returns false instead of throwing).
 * Next.js also enforces Origin vs x-forwarded-host before the action runs;
 * see experimental.serverActions.allowedOrigins in next.config.mjs.
 */
async function isTrustedOrigin(): Promise<boolean> {
  const h = await headers();
  const origin = h.get("origin");
  if (!origin) return true;
  const hostRaw = h.get("x-forwarded-host") ?? h.get("host");
  if (!hostRaw) return true;

  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }

  // x-forwarded-host can be a comma-separated list; compare against each.
  const hosts = hostRaw.split(",").map((part) => part.trim().toLowerCase());
  if (hosts.some((host) => host === originHost)) return true;

  // Same registrable Vercel preview family (branch alias vs deployment URL).
  if (originHost.endsWith(".vercel.app") && hosts.some((host) => host.endsWith(".vercel.app"))) {
    return true;
  }

  return false;
}

async function createHelpPorts(): Promise<HelpPorts> {
  const supabase = await createClient();
  const serviceUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const service =
    serviceUrl && serviceKey
      ? createServiceClient(serviceUrl, serviceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;

  return {
    screenshotStorageReady: service !== null,
    async getUser() {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) return null;
      return { id: data.user.id, email: data.user.email ?? null };
    },
    async countRecent(userId) {
      const token = process.env.HELP_GITHUB_TOKEN;
      if (!token) return 0;
      try {
        const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const q = encodeURIComponent(
          `repo:${HELP_GITHUB_REPO} is:issue created:>=${since.slice(0, 10)}`,
        );
        const res = await fetch(
          `https://api.github.com/search/issues?q=${q}&per_page=50`,
          {
            headers: {
              Accept: "application/vnd.github+json",
              Authorization: `Bearer ${token}`,
              "X-GitHub-Api-Version": "2022-11-28",
              "User-Agent": "master-deck-alchemist-help",
            },
            cache: "no-store",
          },
        );
        if (!res.ok) return 0;
        const json = (await res.json()) as {
          items?: Array<{ body?: string | null }>;
        };
        const marker = `<!-- mda-user:${userId} -->`;
        return (json.items ?? []).filter((item) => item.body?.includes(marker)).length;
      } catch {
        return 0;
      }
    },
    async createGitHubIssue({ title, body, labels }) {
      const token = sanitizeGithubToken(process.env.HELP_GITHUB_TOKEN);
      if (!token) {
        throw new Error("HELP_GITHUB_TOKEN is not configured.");
      }
      const headers = {
        Accept: "application/vnd.github+json",
        // Fine-grained (github_pat_*) and classic (ghp_*) both accept Bearer.
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "master-deck-alchemist-help",
        "Content-Type": "application/json",
      } as const;

      async function postIssue(includeLabels: boolean): Promise<Response> {
        return fetch(`https://api.github.com/repos/${HELP_GITHUB_REPO}/issues`, {
          method: "POST",
          headers,
          body: JSON.stringify(
            includeLabels ? { title, body, labels } : { title, body },
          ),
        });
      }

      // Custom labels (needs-triage, card-data, feedback) may not exist yet.
      // GitHub returns 422 for unknown labels — retry without labels so Help
      // still opens an issue. Category remains in the title/body.
      let res = await postIssue(labels.length > 0);
      if (!res.ok && res.status === 422 && labels.length > 0) {
        console.warn(
          "Help GitHub labels rejected; retrying issue create without labels.",
        );
        res = await postIssue(false);
      }
      if (!res.ok) {
        const text = await res.text();
        // Log status + body only (never the token). Helps distinguish 401 vs 403.
        console.error("Help GitHub issue create failed.", {
          status: res.status,
          repo: HELP_GITHUB_REPO,
          body: text.slice(0, 500),
        });
        throw new Error(`GitHub issue create failed: ${res.status} ${text}`);
      }
      const json = (await res.json()) as { html_url: string; number: number };
      return { url: json.html_url, number: json.number };
    },
    async uploadScreenshot(objectPath, file) {
      if (!service) throw new Error("Screenshot storage is not configured.");
      const { error } = await service.storage
        .from(HELP_SCREENSHOT_BUCKET)
        .upload(objectPath, file.bytes, {
          contentType: file.contentType,
          upsert: false,
        });
      if (error) throw new Error(error.message);
      const { data, error: signError } = await service.storage
        .from(HELP_SCREENSHOT_BUCKET)
        .createSignedUrl(objectPath, SIGNED_URL_SECONDS);
      if (signError) return { signedUrl: null };
      return { signedUrl: data?.signedUrl ?? null };
    },
    async sendEmail({ subject, html, text, screenshot, logoBytes, logoContentType }) {
      const apiKey = process.env.RESEND_API_KEY?.trim();
      // from MUST use a Resend-verified domain (not free Gmail).
      const from = (process.env.HELP_FROM ?? process.env.FEEDBACK_FROM ?? "").trim();
      // to / replyTo MAY be Gmail — Resend only restricts the From domain.
      const to = (
        process.env.HELP_TO ??
        process.env.FEEDBACK_TO ??
        HELP_SUPPORT_EMAIL
      ).trim();
      if (!apiKey || !from) {
        throw new Error("Help email env is not configured (RESEND_API_KEY, HELP_FROM).");
      }
      if (/@gmail\.com\s*>?$/i.test(from) || /@gmail\.com$/i.test(from)) {
        throw new Error(
          "HELP_FROM must use the verified domain (e.g. noreply@masterdeckalchemist.com), not Gmail.",
        );
      }
      // Dynamic import: static `resend` pulls postal-mime (needs TextEncoder) into
      // any Jest graph that loads HelpDialog via menus/navbar.
      const { Resend } = await import("resend");
      const resend = new Resend(apiKey);
      const attachments: Array<{
        filename: string;
        content: Buffer;
        contentType?: string;
        contentId?: string;
      }> = [
        {
          filename: logoContentType.includes("svg") ? "mda-logo.svg" : "mda-logo.png",
          content: Buffer.from(logoBytes),
          contentType: logoContentType,
          contentId: LOGO_CID,
        },
      ];
      if (screenshot) {
        attachments.push({
          filename: `screenshot.${screenshot.extension}`,
          content: Buffer.from(screenshot.bytes),
          contentType: screenshot.contentType,
        });
      }
      const { error } = await resend.emails.send({
        from,
        to: [to],
        replyTo: to,
        subject,
        html,
        text,
        attachments,
      });
      if (error) throw new Error(error.message);
    },
    async readLogo() {
      const { readFile } = await import("node:fs/promises");
      const svgPath = path.join(process.cwd(), "public", "images", "MDA_Logo_One.svg");
      try {
        const bytes = new Uint8Array(await readFile(svgPath));
        return { bytes, contentType: "image/svg+xml" };
      } catch {
        const iconPath = path.join(process.cwd(), "public", "icon.svg");
        const bytes = new Uint8Array(await readFile(iconPath));
        return { bytes, contentType: "image/svg+xml" };
      }
    },
  };
}

/** Strip Vercel paste mistakes: quotes, accidental Bearer/token prefix, whitespace. */
function sanitizeGithubToken(raw: string | undefined): string | null {
  if (!raw) return null;
  let token = raw.trim();
  if (
    (token.startsWith('"') && token.endsWith('"')) ||
    (token.startsWith("'") && token.endsWith("'"))
  ) {
    token = token.slice(1, -1).trim();
  }
  token = token.replace(/^(Bearer|token)\s+/i, "").trim();
  return token || null;
}

function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 500) : null;
}

function parseOptionalCount(value: FormDataEntryValue | null): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.floor(n));
}
