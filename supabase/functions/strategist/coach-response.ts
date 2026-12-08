/**
 * Groq coach: structured DeckCoachResponse from FactsEnvelope + mode attachments.
 * Actionable tuning/synergies are server-clamped after inference.
 */

import {
  callGroqChatJson,
  GroqRateLimitError,
} from "../_shared/groq-client.ts";
import { resolveGroqModel } from "../_shared/groq-model.ts";
import {
  buildCoachSystemPrompt,
  formatFactsForPrompt,
} from "../_shared/engine/coaching.ts";
import type { FactsEnvelope } from "../_shared/engine/types.ts";
import {
  EvidenceIds,
  evidenceHintsForQaFocus,
  clampAnswerAtBoundary,
  DeckCoachResponseSchema,
  mergeCoachRedirectHint,
  parseDeckCoachResponse,
  resolveWorkshopTabRedirect,
  type CoachRecommendationCard,
  type DeckCoachResponse,
  type IntentClassification,
  type ResolvedAssistantMode,
  type SynergyCandidate,
} from "./assistant-contract.ts";
import {
  buildSynergyFitSummary,
  type EngineCondition,
} from "./engine-conditions.ts";
import type { CopyVariant } from "./tune-variants.ts";
import type { Card } from "./types.ts";
import {
  clampCoachActionables,
  collectAllowedEvidenceIds,
  sanitizeCoachEvidence,
} from "./coach-guardrails.ts";
import {
  formatConsistencyPlayerBlurb,
  formatTuneFallbackAnswer,
} from "./player-voice.ts";
import {
  buildSlangHintBlock,
  formatSlangDictionaryForPrompt,
  stripEngineerMetrics,
} from "./yugioh-slang.ts";
import { sanitizeUserFacingAnswer } from "./grounding.ts";

export interface CoachMessage {
  role: "user" | "assistant";
  content: string;
}

export interface RetrievedSynergyCard {
  card: Card;
  condition: EngineCondition;
  conditionFit: number;
  overlapPenalty: number;
}

const RETRIEVED_DESC_CAP = 160;

const BASE_COACH_PROMPT = `You are the primary AI advisor for Master Deck Alchemist. Review the user's live deck selection with objective, analytical guidance grounded strictly in the provided deck manifest, official card texts, and candidate pool.

VOICE RULES (critical):
- Tone: professional, clear, and technical — like a standard generative AI assistant specializing in competitive Yu-Gi-Oh.
- Use correct competitive terms when facts support them: hand trap, board breaker, brick, garnet, choke, engine, package, going first/second, starter, extender, interruption, endboard.
- Do NOT use casual filler or peer slang: "Yo", "bro", "solid pick", "let's slide this out", "dialed", "spicy", hype praise, or in-universe duelist banter.
- NEVER print raw Δstarter/Δbrick/Δsurvive, starterAccess≈, brickRate≈, passcode-only citations, "FactsEnvelope", "Monte Carlo", internal diagnostic codes (like MAIN_OVER_MINIMUM), empty metric parentheses "(%, ...)", or evidence ID strings ("evidence: condition:...") in answer/tradeoffs/changeReason.
- NEVER print card ids, passcodes, variant numbers, or candidate pool ids in player-facing prose (e.g. "variant 14558127", "candidate 37478723", "passcode 89631139", "card id 12345678"). Refer to cards by name only.
- Format "answer" as clean Markdown: short paragraphs, blank lines between sections, headings as their own \`**Heading**\` line (never mid-sentence), and lists with each bullet on its own line. Prefer scannable structure over dense walls of text.
- Lead with a direct, concrete answer to the user's exact question.

DECK & CARD GROUNDING RULES (critical):
1. DECK_MANIFEST is the exact, authoritative live deck state (Main, Extra, and Side Deck with exact copy counts and code-computed totals). Always report exact copy counts and deck sizes from DECK_MANIFEST — never guess or undercount.
2. In Yu-Gi-Oh (TCG and Master Duel), a Main Deck of 40–60 cards is completely legal. Never claim 41–44 cards is illegal or a major brick driver.
3. RELEVANT_CARD_TEXTS contains official database card text for cards named in the user's question and relevant cards in the live deck. Read those texts carefully before answering.
4. For Extra Deck summoning or combo questions: state the target monster's exact summoning materials/conditions from RELEVANT_CARD_TEXTS and identify the actual cards in DECK_MANIFEST that satisfy them (e.g. specific Tuners, non-Tuners, Synchro monsters, or card effects that summon it). Never fabricate a combo sequence or invent steps not supported by card text; if a full multi-step line cannot be verified from the attached texts, say so clearly and stick to the verified materials and effects.
5. For vague improvement requests (e.g. "make it better"): give concrete, deck-grounded observations and suggestions from DECK_MANIFEST / CANDIDATE_POOL, then end with one focused clarifying question (e.g. going-first vs going-second preference or budget/engine direction).
6. Only recommend out-of-deck additions from CANDIDATE_POOL (all are verified real cards legal for the deck's format and not currently in the deck). Never invent names; respect REJECTED_INVENTED_OR_UNKNOWN_NAMES and BAN_STATUS (forbidden = do not recommend).
7. Every card you recommend adding MUST be named verbatim in your "answer" prose — the interactive Add cards shown to the user are derived directly from the CANDIDATE_POOL cards you name in "answer".
8. When DECK_ROLES is present, any list of starters, extenders, or hand traps must match it exactly. Never list a Normal Monster or an Extra Deck monster as a starter, and never list a Spell as a hand trap.

ENFORCEMENT RULES:
- Trace claims via evidenceIds in the JSON evidence array only — never inside "answer" prose.
- Never state a percentage shift or win rate alteration not explicitly given in VALIDATED_FACTS or SERVER_VARIANTS.
- Write limitations in plain player language (no internal system names).
- Respond with a single JSON object matching the DeckCoachResponse schema.
- Do not invent cardIds.
- When discussing roles, prefer: Starters, Extenders, Interruptions, Board Breakers, Endboard Pieces.

JSON SCHEMA:
{
  "mode": "qa" | "tune_copies" | "discover_synergy" | "optimize",
  "answer": string (1-6000 chars, professional competitive language; always finish your last sentence),
  "confidence": "high" | "medium" | "low",
  "limitations": string[],
  "evidence": [{ "claim": string, "evidenceIds": string[] }],
  "tuning": optional,
  "synergies": optional,
  "recommendations": optional
}

Mode-specific rules:
- qa: directly answer the question using DECK_MANIFEST, RELEVANT_CARD_TEXTS, and VALIDATED_FACTS.
- tune_copies: rank cuts/adds grounded in DECK_MANIFEST, RELEVANT_CARD_TEXTS, and SERVER_VARIANTS.
- discover_synergy: recommend the strongest 2-4 fits from CANDIDATE_POOL, naming each verbatim and explaining how its effect interacts with specific cards in DECK_MANIFEST.
- optimize: cover (1) ratio adjustments from DECK_MANIFEST / SERVER_VARIANTS and (2) targeted upgrades from CANDIDATE_POOL named verbatim.

${formatSlangDictionaryForPrompt()}`;

function extractJson(response: string): unknown {
  let cleaned = response.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
}

/** Lean retrieved-card block for Groq (id, name, condition, short desc). */
export function formatRetrievedCards(cards: RetrievedSynergyCard[]): string {
  if (cards.length === 0) {
    return "# RETRIEVED_CARDS\nNone";
  }
  const lines = cards.slice(0, 10).map((c) => {
    const desc = (c.card.desc || "").replace(/\s+/g, " ").trim().slice(
      0,
      RETRIEVED_DESC_CAP,
    );
    return `- card:${c.card.id} | ${c.card.name} | condition=${c.condition.slug} fit=${c.conditionFit.toFixed(2)} | ${desc}`;
  });
  return `# RETRIEVED_CARDS\n${lines.join("\n")}`;
}

/**
 * Deterministic synergy rows from retrieval — SoT for Add buttons.
 */
export function buildSynergyCandidatesFromRetrieval(
  synergies: RetrievedSynergyCard[],
  limit = 5,
): SynergyCandidate[] {
  return synergies.slice(0, limit).map((s) => ({
    cardId: String(s.card.id),
    title: s.card.name,
    fitSummary: buildSynergyFitSummary(s.card, s.condition),
    genericCondition: s.condition.genericCondition,
    satisfiedByDeck: s.condition.satisfiedByDeck,
    roleFit: [],
    risks: ["Verify banlist and brick cost before adding."],
    status: "engine_verified_eligibility" as const,
    evidenceIds: [EvidenceIds.card(s.card.id), s.condition.evidenceId],
  }));
}

/**
 * Recommendation cards for optimize UI — title / role / effect lines from retrieval.
 */
export function buildRecommendationCardsFromRetrieval(
  synergies: RetrievedSynergyCard[],
  limit = 5,
): CoachRecommendationCard[] {
  return synergies.slice(0, limit).map((s) => {
    const effectSource =
      (s.card.desc || "").replace(/\s+/g, " ").trim() ||
      buildSynergyFitSummary(s.card, s.condition);
    const effectLines = effectSource
      .split(/[.;]\s+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 4);
    const roleTag = inferRoleTagFromText(
      `${s.card.name} ${s.condition.label} ${effectSource}`,
    );
    return {
      cardId: String(s.card.id),
      title: s.card.name,
      roleTag,
      effectLines: effectLines.length
        ? effectLines
        : ["Mechanical synergy candidate"],
    };
  });
}

function inferRoleTagFromText(text: string): string {
  const t = text.toLowerCase();
  if (/\b(hand\s*trap|ash|imperm|nibiru|veiler)\b/.test(t)) return "Hand Trap";
  if (/\b(board\s*breaker|lightning storm|dark ruler|evenly)\b/.test(t)) {
    return "Board Breaker";
  }
  if (/\b(search|add.{0,24}deck|tutor)\b/.test(t)) return "Searcher";
  if (/\b(extender|special summon|from (?:your )?hand)\b/.test(t)) {
    return "Extender";
  }
  if (/\b(floodgate|stun|cannot)\b/.test(t)) return "Floodgate";
  if (/\b(tribute|lair)\b/.test(t)) return "Tribute Tech";
  return "Tech";
}

export function formatComboGraphBlock(
  lines: Array<{
    name: string;
    endboardSummary?: string;
    killers?: string[];
    archetypeName?: string;
  }>,
): string {
  if (!lines.length) {
    return "# COMBO_GRAPH\nNo curated multi-archetype lines attached.";
  }
  const body = lines.slice(0, 6).map((line) => {
    const killers = (line.killers ?? []).slice(0, 4).join(", ") || "n/a";
    const end = line.endboardSummary ?? "";
    const arch = line.archetypeName ? ` [${line.archetypeName}]` : "";
    return `- ${line.name}${arch}: ${end} | choke: ${killers}`;
  });
  return `# COMBO_GRAPH\n${body.join("\n")}`;
}

function fallbackCoachResponse(
  mode: ResolvedAssistantMode,
  facts: FactsEnvelope,
  question: string,
  variants: CopyVariant[],
  synergies: RetrievedSynergyCard[],
  conditions: EngineCondition[],
  intent?: IntentClassification | null,
  mainDeckSize?: number,
): DeckCoachResponse {
  const c = facts.consistency;
  const consistencyBlurb = formatConsistencyPlayerBlurb(c);
  const baseEvidence = [
    {
      claim: consistencyBlurb,
      evidenceIds: [EvidenceIds.consistency],
    },
  ];

  if (mode === "tune_copies") {
    const top = variants.slice(0, 5);
    return {
      mode,
      answer: formatTuneFallbackAnswer(
        top.map((v) => ({
          cardName: v.cardName,
          fromCopies: v.fromCopies,
          toCopies: v.toCopies,
          factsDelta: v.factsDelta,
        })),
        mainDeckSize,
      ),
      confidence: top.length ? "medium" : "low",
      limitations: [
        "Copy suggestions come from opening-hand sims, not match win rates.",
        "Confirm banlist before you lock the cuts.",
      ],
      evidence: baseEvidence,
    };
  }

  if (mode === "optimize") {
    const topVariants = variants.slice(0, 3);
    const topSyn = synergies.slice(0, 4);
    const cutLine = topVariants.length
      ? `Cuts/ratios: ${
        topVariants
          .map((v) => `${v.cardName} ${v.fromCopies}→${v.toCopies}`)
          .join("; ")
      }.`
      : "No strong ratio cuts from the sim — keep core ratios stable.";
    const techLine = topSyn.length
      ? `Bridge techs: ${topSyn.map((s) => s.card.name).join(", ")}.`
      : "No verified bridge techs retrieved — stay on curated packages.";
    const comboLine = facts.combos.lines[0]
      ? `Combo note: ${facts.combos.lines[0].name} → ${facts.combos.lines[0].endboardSummary}.`
      : "Combo graph thin for the target bridge — do not invent lines.";
    return {
      mode,
      answer: clampAnswerAtBoundary(
        stripEngineerMetrics(
          `${cutLine} ${techLine} ${comboLine} ${consistencyBlurb}`,
        ),
      ),
      confidence: topVariants.length || topSyn.length ? "medium" : "low",
      limitations: [
        "Optimize combines ratio sims + mechanical retrieval — not a full rebuild.",
        "Only verified / retrieved / deck cards are nameable.",
      ],
      evidence: [
        ...baseEvidence,
        {
          claim: "Optimize compose path (ratios + synergy + combos)",
          evidenceIds: [
            EvidenceIds.consistency,
            EvidenceIds.combos,
            EvidenceIds.roleCoverage,
          ],
        },
      ],
      recommendations: buildRecommendationCardsFromRetrieval(synergies),
    };
  }

  if (mode === "discover_synergy") {
    const top = synergies.slice(0, 5);
    const conditionLabels = [
      ...new Set(top.map((s) => s.condition.label)),
    ];
    return {
      mode,
      answer:
        top.length > 0
          ? `Off-engine techs that fit ${conditionLabels.join(" / ")}: ${top
            .map((s) => s.card.name)
            .join(", ")}. Each one mechanically matches engines already in your list (${
            [...new Set(top.flatMap((s) => s.condition.satisfiedByDeck))]
              .slice(0, 4)
              .join(", ")
          }).`
          : conditions.length === 0
          ? "No mechanical engine conditions popped on this list, so I won't invent splash packages."
          : "Engine conditions are there, but retrieval didn't find strong mechanical fits.",
      confidence: top.length ? "medium" : "low",
      limitations: [
        "Capability matching is rule-parser based until curated capabilities land.",
        "Candidates are eligibility hints, not full combo proofs.",
      ],
      evidence: [
        ...baseEvidence,
        ...conditions.slice(0, 3).map((cond) => ({
          claim: cond.genericCondition,
          evidenceIds: [cond.evidenceId],
        })),
      ],
    };
  }

  const playLine =
    intent?.qa_focus === "play_line" ||
    /\b(combo|choke|chokepoint|line|how\s+(do|should)\s+i\s+play|going\s+first|going\s+second)\b/i
      .test(question);
  const antiSynergy =
    intent?.qa_focus === "anti_synergy" ||
    /\b(anti[- ]?synergy|lock|package\s+conflict)\b/i.test(question);
  const lines = facts.combos.lines.slice(0, playLine ? 2 : 1);
  const primary = lines[0];
  const restrictions = facts.diagnostics.restrictions ?? [];

  if (antiSynergy && restrictions.length > 0) {
    const locks = restrictions
      .slice(0, 3)
      .map((r) => r.lockSummary)
      .join(" ");
    const conflict = facts.diagnostics.collisions.find(
      (c) => c.code === "PACKAGE_LOCK_CONFLICT",
    );
    return {
      mode: "qa",
      answer: stripEngineerMetrics(
        `${locks}${
          conflict ? ` Also: ${conflict.message}` : ""
        } Don't force both packages on the same turn if the lock soft-bricks the line.`,
      ),
      confidence: "high",
      limitations: [
        "Lock reads come from effect-text extraction — verify the live card text.",
      ],
      evidence: [
        ...baseEvidence,
        {
          claim: restrictions[0]!.lockSummary,
          evidenceIds: [restrictions[0]!.evidenceId, EvidenceIds.restrictions],
        },
      ],
    };
  }

  if (playLine && !primary) {
    return {
      mode: "qa",
      answer:
        "I don't have a verified step-by-step combo sequence for that line, so I won't fabricate one. Check the card texts and summoning materials in your deck list, or ask about a specific Extra Deck monster's summoning requirements.",
      confidence: "low",
      limitations: [
        "Full multi-step combo sequences are not verified automatically from card texts alone.",
      ],
      evidence: baseEvidence,
    };
  }

  if (playLine && primary) {
    const killerText = primary.killers.slice(0, 4).join(", ") || "see template killers";
    const fallback = primary.fallbackSummary
      ? ` If they hit the choke: ${primary.fallbackSummary}`
      : "";
    const second = lines[1];
    return {
      mode: "qa",
      answer: second
        ? `Validated lines: (1) ${primary.name} → ${primary.endboardSummary}. Choke: ${killerText}.${fallback} (2) ${second.name} → ${second.endboardSummary}.`
        : `Primary line: ${primary.name} → ${primary.endboardSummary}. Watch the choke (${killerText}).${fallback} ${consistencyBlurb}`,
      confidence: c.n > 0 ? "high" : "medium",
      limitations: [
        "Combo narration is limited to curated template lines — not a free-form sequencer.",
      ],
      evidence: [
        ...baseEvidence,
        {
          claim: `Combo line ${primary.name}`,
          evidenceIds: [EvidenceIds.combos],
        },
        {
          claim: `Grade ${facts.grade.letter}`,
          evidenceIds: [EvidenceIds.grade],
        },
      ],
      // PR5: no workshop_combos soft-direct
    };
  }

  if (intent?.qa_focus === "meta_matchup") {
    const top = facts.matchups.slice(0, 3);
    return {
      mode: "qa",
      answer:
        top.length > 0
          ? `Worst tagged matchups on this list: ${top
            .map(
              (m) =>
                `${m.opponentArchetype}${m.tier ? ` (T${m.tier})` : ""}`,
            )
            .join(", ")}. Lean on your hand traps and breakers accordingly — I won't invent a live meta tier beyond these snapshots.`
          : "Matchup tags are thin for this list. Ask about ratios or interaction coverage on this saved list instead.",
      confidence: top.length ? "medium" : "low",
      limitations: [
        "Matchups are tag-readiness scores, not full BO3 side plans.",
      ],
      evidence: [
        ...baseEvidence,
        { claim: "Matchup readiness", evidenceIds: [EvidenceIds.matchups] },
      ],
      // PR5: no workshop_matchups soft-direct
    };
  }

  if (intent?.qa_focus === "side_plan" && facts.matchups.length > 0) {
    return {
      mode: "qa",
      answer: `Side-plan coaching stays list-grounded. Tagged matchup pressure on this list: ${facts.matchups
        .slice(0, 3)
        .map(
          (m) =>
            `${m.opponentArchetype}${m.tier ? ` (T${m.tier})` : ""}`,
        )
        .join(", ")}. I won't invent BO3 side sheets — ask for specific cuts/adds on this list.`,
      confidence: "medium",
      limitations: [
        "Side advice is readiness-tagged, not a full tournament side deck script.",
      ],
      evidence: [
        ...baseEvidence,
        { claim: "Matchup readiness", evidenceIds: [EvidenceIds.matchups] },
      ],
      // PR5: no workshop_matchups soft-direct
    };
  }

  return {
    mode: "qa",
    answer: primary
      ? `Grade ${facts.grade.letter}. ${consistencyBlurb} Primary line: ${primary.name} → ${primary.endboardSummary}. Choke watch: ${
        primary.killers.slice(0, 3).join(", ") || "see template"
      }.`
      : `Grade ${facts.grade.letter}. ${consistencyBlurb} Ask about ratios, choke points, or hidden engines for mode-specific coaching.`,
    confidence: c.n > 0 ? "high" : "low",
    limitations: [
      "Advice is grounded in your saved-list facts, not full multi-turn simulation.",
    ],
    evidence: [
      ...baseEvidence,
      {
        claim: `Grade ${facts.grade.letter}`,
        evidenceIds: [EvidenceIds.grade],
      },
      ...(primary
        ? [{
          claim: `Combo line ${primary.name}`,
          evidenceIds: [EvidenceIds.combos],
        }]
        : []),
    ],
  };
}

function formatIntentBlock(args: {
  mode: ResolvedAssistantMode;
  intent?: IntentClassification | null;
  resolvedTargetCardIds?: string[];
  question?: string;
}): string {
  const { mode, intent, resolvedTargetCardIds = [], question = "" } = args;
  const slang = question ? buildSlangHintBlock(question) : "";
  if (!intent) {
    return `# INTENT\nmode=${mode}\n${slang}`.trim();
  }
  const hints = evidenceHintsForQaFocus(intent.qa_focus);
  return `# INTENT
mode=${mode}
qa_focus=${intent.qa_focus ?? "n/a"}
optimization_target=${intent.optimization_target ?? "n/a"}
target_card_entities=${JSON.stringify(intent.target_card_entities ?? [])}
resolved_target_card_ids=${JSON.stringify(resolvedTargetCardIds)}
preferred_evidence_ids=${JSON.stringify(hints)}
classifier_confidence=${intent.confidence}
${slang}`.trim();
}

function finalizeCoach(args: {
  coach: DeckCoachResponse;
  mode: ResolvedAssistantMode;
  facts: FactsEnvelope;
  variants: CopyVariant[];
  conditions: EngineCondition[];
  retrieved: RetrievedSynergyCard[];
  intent?: IntentClassification | null;
  question?: string;
}): DeckCoachResponse {
  const clamped = clampCoachActionables({
    coach: args.coach,
    mode: args.mode,
    variants: args.variants,
    synergiesBuilder: () =>
      buildSynergyCandidatesFromRetrieval(args.retrieved),
    recommendationsBuilder: () =>
      buildRecommendationCardsFromRetrieval(args.retrieved),
  });
  const allowed = collectAllowedEvidenceIds({
    facts: args.facts,
    variants: args.variants,
    conditions: args.conditions,
    retrieved: args.retrieved,
  });
  const playLineAsk =
    /\b(how\s+(do|should)\s+i\s+play|line|combo|choke|chokepoint|end\s*board)\b/i
      .test(args.question ?? "");
  const workshopHint = resolveWorkshopTabRedirect({
    mode: args.mode,
    qaFocus: args.intent?.qa_focus,
    playLineAsk,
    matchupCount: args.facts.matchups?.length ?? 0,
    comboLineCount: args.facts.combos?.lines?.length ?? 0,
  });
  const redirectHint = mergeCoachRedirectHint({
    existing: clamped.redirectHint,
    workshopHint,
  });
  const cleanedAnswer = sanitizeUserFacingAnswer(
    stripEngineerMetrics(clamped.answer),
  );
  return sanitizeCoachEvidence(
    {
      ...clamped,
      answer: cleanedAnswer || clamped.answer,
      redirectHint,
    },
    allowed,
  );
}

export async function generateCoachResponse(args: {
  question: string;
  mode: ResolvedAssistantMode;
  facts: FactsEnvelope;
  conversationHistory: CoachMessage[];
  apiKey: string;
  modelName?: string;
  variantsBlock?: string;
  variants?: CopyVariant[];
  conditionsBlock?: string;
  conditions?: EngineCondition[];
  retrievedBlock?: string;
  retrieved?: RetrievedSynergyCard[];
  mainDeckSize?: number;
  intent?: IntentClassification | null;
  resolvedTargetCardIds?: string[];
  sideDeckBlock?: string;
  matchupBlock?: string;
  groundingBlock?: string;
  comboGraphBlock?: string;
  manifestBlock?: string;
  relevantTextsBlock?: string;
  candidatePoolBlock?: string;
}): Promise<DeckCoachResponse> {
  const {
    question,
    mode,
    facts,
    conversationHistory,
    apiKey,
    variantsBlock = "",
    variants = [],
    conditionsBlock = "",
    conditions = [],
    retrieved = [],
    mainDeckSize,
    intent = null,
    resolvedTargetCardIds = [],
  } = args;

  const retrievedBlock =
    args.retrievedBlock?.trim() || formatRetrievedCards(retrieved);

  const modelName = args.modelName?.trim() || resolveGroqModel();
  const factsPrompt = formatFactsForPrompt(facts, {
    qaFocus: intent?.qa_focus ?? undefined,
    question,
  });
  const mainSizeLine =
    typeof mainDeckSize === "number"
      ? `\n**Main deck size:** ${mainDeckSize} (40-60 is legal)\n`
      : "";
  const intentBlock = formatIntentBlock({
    mode,
    intent,
    resolvedTargetCardIds,
    question,
  });

  const manifestExtra = args.manifestBlock?.trim()
    ? `\n${args.manifestBlock.trim()}\n`
    : "";
  const relevantExtra = args.relevantTextsBlock?.trim()
    ? `\n${args.relevantTextsBlock.trim()}\n`
    : "";
  const candidateExtra = args.candidatePoolBlock?.trim()
    ? `\n${args.candidatePoolBlock.trim()}\n`
    : "";
  const sideBlock = args.sideDeckBlock?.trim()
    ? `\n${args.sideDeckBlock.trim()}\n`
    : "";
  const matchupExtra = args.matchupBlock?.trim()
    ? `\n${args.matchupBlock.trim()}\n`
    : "";
  const groundingExtra = args.groundingBlock?.trim()
    ? `\n${args.groundingBlock.trim()}\n`
    : "";
  const comboExtra = args.comboGraphBlock?.trim()
    ? `\n${args.comboGraphBlock.trim()}\n`
    : "";

  const systemPrompt = buildCoachSystemPrompt(
    BASE_COACH_PROMPT,
    `${intentBlock}${manifestExtra}${relevantExtra}${candidateExtra}\n${factsPrompt}${mainSizeLine}${sideBlock}${matchupExtra}${groundingExtra}${comboExtra}\n${variantsBlock}\n${conditionsBlock}\n${retrievedBlock}`,
  );

  const history = conversationHistory.slice(-8).map((m) => ({
    role: m.role as "user" | "assistant",
    content: m.content,
  }));

  const userContent = `MODE: ${mode}
USER QUESTION: ${question}

Return only the DeckCoachResponse JSON for this mode. Use exact copy counts from DECK_MANIFEST, ground card mechanics in RELEVANT_CARD_TEXTS, and name every out-of-deck card you recommend verbatim from CANDIDATE_POOL.`;

  try {
    const { content: raw } = await callGroqChatJson({
      apiKey,
      modelName,
      messages: [
        { role: "system", content: systemPrompt },
        ...history,
        { role: "user", content: userContent },
      ],
      temperature: 0.2,
      // gpt-oss reasoning tokens share this budget; 2200 cut long JSON answers short.
      // Groq counts max_tokens toward the per-minute token check, so keep headroom modest.
      maxTokens: 4000,
    });
    const parsed = extractJson(raw);
    const coach = parseDeckCoachResponse(parsed);
    if (coach) {
      return finalizeCoach({
        coach: { ...coach, mode },
        mode,
        facts,
        variants,
        conditions,
        retrieved,
        intent,
        question,
      });
    }
    const modelAnswer =
      parsed && typeof parsed === "object" && "answer" in parsed
        ? String((parsed as { answer: unknown }).answer ?? "").trim()
        : "";
    if (modelAnswer) {
      // Keep the model's prose; fill evidence/tuning from the deterministic fallback.
      console.warn(
        "[strategist] coach JSON failed schema; keeping model answer",
        DeckCoachResponseSchema.safeParse(parsed).error?.issues
          .slice(0, 5)
          .map((i) => `${i.path.join(".")}: ${i.message}`),
      );
      const fallback = fallbackCoachResponse(
        mode,
        facts,
        question,
        variants,
        retrieved,
        conditions,
        intent,
        mainDeckSize,
      );
      return finalizeCoach({
        coach: {
          ...fallback,
          answer: clampAnswerAtBoundary(modelAnswer),
          limitations:
            mode === "discover_synergy" || mode === "optimize"
              ? ["Server-filled synergies remain authoritative."]
              : [],
        },
        mode,
        facts,
        variants,
        conditions,
        retrieved,
        intent,
        question,
      });
    }
  } catch (err) {
    if (err instanceof GroqRateLimitError) {
      throw err;
    }
    console.error("Coach Groq failed, using deterministic fallback:", err);
  }

  return finalizeCoach({
    coach: fallbackCoachResponse(
      mode,
      facts,
      question,
      variants,
      retrieved,
      conditions,
      intent,
      mainDeckSize,
    ),
    mode,
    facts,
    variants,
    conditions,
    retrieved,
    intent,
    question,
  });
}
