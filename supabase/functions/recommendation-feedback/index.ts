// Recommendation feedback ingestion endpoint for Strategist & deck recommendations.
// Handles CORS preflight (OPTIONS), JWT authentication, rate limiting, spam screening,
// and telemetry/legacy feedback storage.

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { corsHeaders } from "../_shared/cors.ts";

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;

const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const userLimit = rateLimitStore.get(userId);

  if (!userLimit || now > userLimit.resetAt) {
    rateLimitStore.set(userId, {
      count: 1,
      resetAt: now + RATE_LIMIT_WINDOW_MS,
    });
    return true;
  }

  if (userLimit.count >= RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }

  userLimit.count++;
  return true;
}

function detectSpam(feedbackText: string | null): boolean {
  if (!feedbackText) return false;

  const text = feedbackText.toLowerCase();
  const spamPatterns = [
    /(.)\1{10,}/,
    /.{500,}/,
    /(http|www\.|\.com|\.net)/i,
    /(buy|sell|cheap|discount|offer)/i,
  ];

  return spamPatterns.some((pattern) => pattern.test(text));
}

const TelemetryFeedbackZ = z.object({
  deckFingerprint: z.string().min(1),
  suggestionId: z.string().min(1),
  accepted: z.boolean(),
  timestamp: z.string().optional(),
  userId: z.string().optional(),
  cardId: z.string().optional(),
  rejectionReasons: z.array(z.string()).optional(),
  feedbackText: z.string().optional(),
  context: z.record(z.string(), z.unknown()).optional(),
});

const LegacyFeedbackZ = z.object({
  recommendation_id: z.string().min(1),
  feedback_type: z.enum(["approved", "disapproved"]),
  feedback_text: z.string().optional(),
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed." }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !supabaseServiceKey) {
      return new Response(
        JSON.stringify({ error: "Missing Supabase configuration." }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "Authentication required." }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return new Response(
        JSON.stringify({ error: "Invalid authentication token." }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token);

    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Authentication failed." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!checkRateLimit(user.id)) {
      return new Response(
        JSON.stringify({
          error: "Rate limit exceeded. Please try again later.",
        }),
        {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const body = await req.json();
    const telemetryResult = TelemetryFeedbackZ.safeParse(body);
    const legacyResult = LegacyFeedbackZ.safeParse(body);

    if (telemetryResult.success) {
      const telemetry = telemetryResult.data;
      const timestamp = telemetry.timestamp || new Date().toISOString();

      if (detectSpam(telemetry.feedbackText || null)) {
        return new Response(
          JSON.stringify({ error: "Feedback rejected due to spam detection." }),
          {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }

      const { data, error } = await supabase
        .from("recommendation_telemetry")
        .insert({
          deck_fingerprint: telemetry.deckFingerprint,
          suggestion_id: telemetry.suggestionId,
          accepted: telemetry.accepted,
          timestamp,
          user_id: user.id,
          card_id: telemetry.cardId || null,
          rejection_reasons: telemetry.rejectionReasons || null,
          feedback_text: telemetry.feedbackText || null,
          context: telemetry.context || null,
          created_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (error) {
        console.error("[recommendation-feedback] telemetry insert failed:", error);
        return new Response(
          JSON.stringify({
            error: "Failed to save telemetry.",
            details: error.message,
            code: error.code,
          }),
          {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          telemetry_id: data.id,
          message: "Telemetry recorded successfully.",
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if (legacyResult.success) {
      const { recommendation_id, feedback_type, feedback_text } =
        legacyResult.data;

      if (detectSpam(feedback_text ?? null)) {
        return new Response(
          JSON.stringify({ error: "Feedback rejected due to spam detection." }),
          {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }

      const { data, error } = await supabase
        .from("recommendation_feedback")
        .upsert(
          {
            recommendation_id,
            user_id: user.id,
            feedback_type,
            feedback_text: feedback_text || null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "recommendation_id,user_id" },
        )
        .select()
        .single();

      if (error) {
        console.error("[recommendation-feedback] legacy upsert failed:", error);
        return new Response(
          JSON.stringify({ error: "Failed to save feedback." }),
          {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          feedback_id: data.id,
          message: "Feedback recorded successfully.",
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    return new Response(
      JSON.stringify({
        error:
          "Invalid request format. Expected telemetry schema or legacy feedback schema.",
      }),
      {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (error: unknown) {
    console.error("[recommendation-feedback] error:", error);
    const errorMessage =
      error instanceof Error ? error.message : "Internal server error.";
    return new Response(JSON.stringify({ error: errorMessage }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
