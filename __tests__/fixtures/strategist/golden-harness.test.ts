/**
 * Golden fixture harness (PR5 / PR7).
 * Loads draft-*.json fixtures; Brandin-approved rows use status: "approved".
 */

import fs from "node:fs";
import path from "node:path";
import {
  classifyFlags,
  scoreScenario,
  type GoldenScenario,
  type ScoreableResult,
} from "@/lib/eval/strategist-golden-score";
import {
  groundRecommendationsInPool,
  hardenCoachPayload,
  type CandidateCard,
} from "@/lib/strategist/hardening";

const FIXTURE_DIR = __dirname;

type DraftFixture = {
  id: string;
  status: string;
  request: { deckHash: string; intent: string; hand: string | null };
  candidatePool?: CandidateCard[];
  response: {
    mode: string;
    answer: string;
    redirectHint: string | null;
    recommendations?: Array<{
      cardId: string;
      cardName?: string;
      action?: string;
    }>;
    mustContainAnswer?: string[];
    forbidRedirectHints?: string[];
  };
};

function loadDrafts(): DraftFixture[] {
  return fs
    .readdirSync(FIXTURE_DIR)
    .filter((f) => f.startsWith("draft-") && f.endsWith(".json"))
    .map((f) =>
      JSON.parse(
        fs.readFileSync(path.join(FIXTURE_DIR, f), "utf8"),
      ) as DraftFixture,
    );
}

describe("strategist golden harness (plan #8 draft)", () => {
  const drafts = loadDrafts();

  it("loads at least one draft fixture", () => {
    expect(drafts.length).toBeGreaterThanOrEqual(1);
  });

  it.each(drafts.map((d) => [d.id, d] as const))(
    "scores draft fixture %s with soft anchors",
    (_id, fixture) => {
      const pool = fixture.candidatePool ?? [];
      const hardened = hardenCoachPayload(
        {
          answer: fixture.response.answer,
          redirectHint: fixture.response.redirectHint,
          recommendations: fixture.response.recommendations ?? [],
        },
        pool,
      );

      if (pool.length && fixture.response.recommendations?.length) {
        const grounded = groundRecommendationsInPool(
          fixture.response.recommendations,
          pool,
        );
        expect(grounded.length).toBe(
          fixture.response.recommendations.filter((r) => r.action !== "cut")
            .length,
        );
      }

      const scenario: GoldenScenario = {
        id: fixture.id,
        prompt: fixture.request.intent,
        constraints: {
          modes: [fixture.response.mode],
          mustContainAnswer: fixture.response.mustContainAnswer,
          forbidRedirectHints: fixture.response.forbidRedirectHints,
          forbidCasualTone: true,
        },
      };

      const result: ScoreableResult = {
        _httpStatus: 200,
        mode: fixture.response.mode,
        answer: hardened.answer,
        redirectHint: hardened.redirectHint ?? null,
        recommendations: (hardened.recommendations ?? []).map((r) => ({
          cardName: r.cardName,
          title: r.cardName,
        })),
      };

      const flags = scoreScenario(scenario, result);
      expect(classifyFlags(flags)).not.toBe("fail");
      expect(hardened.redirectHint).not.toBe("workshop_combos");
      expect(hardened.redirectHint).not.toBe("workshop_matchups");
    },
  );
});
