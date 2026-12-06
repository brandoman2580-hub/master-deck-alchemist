import { readFileSync } from "fs";
import { join } from "path";
import {
  alignRecommendationsToAnswer,
  buildDeckManifest,
  buildIntentAwareCacheKey,
  candidateSearchTermsForIntent,
  classifyQueryIntent,
  extractQueryCardNames,
  filterCandidatePool,
  formatDeckManifestForPrompt,
  formatQueryCandidatePoolForPrompt,
  formatRelevantCardTextsForPrompt,
  roleMaskForQueryIntent,
  sanitizeUserFacingAnswer,
  selectRelevantCardTexts,
  TOKEN_BUDGET_CHARS,
  type GroundedCandidate,
  type GroundingCard,
  type GroundingDeck,
} from "@/lib/strategist/grounding";
import { detectHeuristicRoleSlugs } from "@/lib/engine/card-role-heuristics";
import { classifyOutOfBoundsHeuristic } from "@/lib/engine/mode-router";
import { isValidUuid } from "@/lib/utils/uuid";
import {
  commitUncachedStrategistCall,
  createInMemoryGroqGuardrailStore,
  evaluateStrategistCall,
  GROQ_UNCACHED_CALL_LIMIT,
} from "@/lib/groq-guardrails";
import { buildLiveDeckSnapshot } from "@/lib/engine/deck-snapshot";
import type { DeckType } from "@/types/deck";

const BLUE_EYES_CARDS: GroundingCard[] = [
  {
    id: 89631139,
    name: "Blue-Eyes White Dragon",
    type: "Normal Monster",
    desc: "This legendary dragon is a powerful engine of destruction.",
    archetype: "Blue-Eyes",
  },
  {
    id: 89631140, // Alt-art passcode of Blue-Eyes White Dragon
    name: "Blue-Eyes White Dragon",
    type: "Normal Monster",
    desc: "This legendary dragon is a powerful engine of destruction.",
    archetype: "Blue-Eyes",
  },
  {
    id: 38517737,
    name: "Blue-Eyes Alternative White Dragon",
    type: "Effect Monster",
    desc: "Cannot be Normal Summoned/Set. Must first be Special Summoned (from your hand) by revealing 1 Blue-Eyes White Dragon in your hand.",
    archetype: "Blue-Eyes",
  },
  {
    id: 8240199,
    name: "Sage with Eyes of Blue",
    type: "Tuner Monster",
    desc: "When this card is Normal Summoned: You can add 1 Level 1 LIGHT Tuner from your Deck to your hand, except Sage with Eyes of Blue.",
    archetype: "Blue-Eyes",
  },
  {
    id: 30576089,
    name: "Blue-Eyes Jet Dragon",
    type: "Effect Monster",
    desc: "Other cards you control cannot be destroyed by your opponent's card effects. At the start of the Damage Step, if this card battles: You can target 1 card your opponent controls; return it to the hand.",
    archetype: "Blue-Eyes",
  },
  {
    id: 97268402,
    name: "Effect Veiler",
    type: "Tuner Monster",
    desc: "During your opponent's Main Phase (Quick Effect): You can send this card from your hand to the GY, then target 1 Effect Monster your opponent controls; negate the effects of that face-up monster your opponent controls, until the end of this turn.",
  },
  {
    id: 12580477,
    name: "Raigeki",
    type: "Spell Card",
    desc: "Destroy all monsters your opponent controls.",
  },
  {
    id: 59822133,
    name: "Blue-Eyes Spirit Dragon",
    type: "Synchro Monster",
    desc: "1 Tuner + 1+ non-Tuner Blue-Eyes monsters. Neither player can Special Summon 2 or more monsters at the same time. (Quick Effect): You can Tribute this Synchro Summoned card; Special Summon 1 LIGHT Dragon Synchro Monster from your Extra Deck in Defense Position, except Blue-Eyes Spirit Dragon, but destroy it during the End Phase of this turn.",
    archetype: "Blue-Eyes",
  },
  {
    id: 11443677,
    name: "Blue-Eyes Ultimate Spirit Dragon",
    type: "Synchro Monster",
    desc: "2+ Tuners + 1 non-Tuner Blue-Eyes monster. Your opponent cannot banish cards from your GY. Once per turn, when a card or effect is activated on the field (Quick Effect): You can negate the activation, and if you do, this card gains 1000 ATK until the end of this turn.",
    archetype: "Blue-Eyes",
  },
];

const BLUE_EYES_DECK: GroundingDeck = {
  mainDeck: [
    { cardId: 89631139, count: 1 },
    { cardId: 89631140, count: 1 }, // alt-art 2nd copy of Blue-Eyes White Dragon
    { cardId: 38517737, count: 2 },
    { cardId: 8240199, count: 3 },
    { cardId: 30576089, count: 1 },
    { cardId: 97268402, count: 3 },
    { cardId: 12580477, count: 1 },
  ],
  extraDeck: [
    { cardId: 59822133, count: 2 },
    { cardId: 11443677, count: 1 },
  ],
  sideDeck: [],
};

describe("PR5b Strategist grounding", () => {
  it("reports exact deck counts including 2x Blue-Eyes White Dragon across duplicate & alt-art entries", () => {
    const manifest = buildDeckManifest(BLUE_EYES_DECK, BLUE_EYES_CARDS);
    const bewd = manifest.main.find(
      (e) => e.name === "Blue-Eyes White Dragon",
    );
    expect(bewd?.count).toBe(2);
    expect(manifest.summary.mainTotal).toBe(12);
    expect(manifest.summary.extraTotal).toBe(3);
    expect(manifest.summary.sideTotal).toBe(0);
    expect(manifest.summary.totalCards).toBe(15);
    expect(manifest.summary.mainMonsters).toBe(11);
    expect(manifest.summary.mainSpells).toBe(1);
    expect(manifest.summary.extraSynchro).toBe(3);

    const formatted = formatDeckManifestForPrompt(manifest);
    expect(formatted).toContain("Blue-Eyes White Dragon x2");
    expect(formatted).toContain("Blue-Eyes Spirit Dragon x2");
    expect(formatted).toContain("Blue-Eyes Ultimate Spirit Dragon x1");
  });

  it("extracts hyphenated named cards and includes their effect text within token caps", () => {
    const question =
      "How do I summon Blue-Eyes Ultimate Spirit Dragon in this deck?";
    const manifest = buildDeckManifest(BLUE_EYES_DECK, BLUE_EYES_CARDS);
    const allEntries = [...manifest.main, ...manifest.extra, ...manifest.side];
    const extracted = extractQueryCardNames(question, [], allEntries);
    expect(extracted).toContain("Blue-Eyes Ultimate Spirit Dragon");
    expect(extracted).not.toContain("Raigeki");

    const intent = classifyQueryIntent(question);
    expect(intent).toBe("ed_summon");

    const namedTarget = BLUE_EYES_CARDS.find(
      (c) => c.name === "Blue-Eyes Ultimate Spirit Dragon",
    )!;

    const selected = selectRelevantCardTexts({
      question,
      intent,
      manifest,
      namedCards: [namedTarget],
    });

    const target = selected.find(
      (c) => c.name === "Blue-Eyes Ultimate Spirit Dragon",
    );
    expect(target).toBeDefined();
    expect(target?.text).toContain(
      "2+ Tuners + 1 non-Tuner Blue-Eyes monster",
    );
    expect((target?.text.length ?? 0)).toBeLessThanOrEqual(
      TOKEN_BUDGET_CHARS.namedCardDescCap,
    );
    expect(selected.some((c) => c.name === "Blue-Eyes Spirit Dragon")).toBe(
      true,
    );

    const block = formatRelevantCardTextsForPrompt(selected);
    expect(block.length).toBeLessThanOrEqual(
      TOKEN_BUDGET_CHARS.cardTextsMax + 200,
    );
  });

  it("ensures CTA cards are a strict subset of cards explicitly named in the answer", () => {
    const manifest = buildDeckManifest(BLUE_EYES_DECK, BLUE_EYES_CARDS);
    const pool: GroundedCandidate[] = [
      {
        cardId: "14558127",
        name: "Ash Blossom & Joyous Spring",
        type: "Tuner Monster",
        desc: "Negate a deck search, special summon, or foolish effect.",
      },
      {
        cardId: "10045474",
        name: "Infinite Impermanence",
        type: "Trap Card",
        desc: "Target 1 face-up monster your opponent controls; negate its effects.",
      },
      {
        cardId: "24224830",
        name: "Called by the Grave",
        type: "Spell Card",
        desc: "Banish 1 monster from your opponent's GY and negate its effects.",
      },
    ];

    const answer =
      "Consider adding Ash Blossom & Joyous Spring for broad interruption and Infinite Impermanence as a flexible trap.";

    const aligned = alignRecommendationsToAnswer({
      answer,
      candidatePool: pool,
      manifest,
      banlist: {},
    });

    const alignedNames = aligned.map((r) => r.cardName);
    expect(alignedNames).toEqual([
      "Ash Blossom & Joyous Spring",
      "Infinite Impermanence",
    ]);
    // Called by the Grave was in pool, NOT in answer -> must NOT appear in CTA
    expect(alignedNames).not.toContain("Called by the Grave");

    // Pure count question that mentions zero pool cards -> zero CTA cards
    const countAnswer =
      "Your Main Deck currently runs 2 copies of Blue-Eyes White Dragon.";
    const countAligned = alignRecommendationsToAnswer({
      answer: countAnswer,
      candidatePool: pool,
      manifest,
      banlist: {},
    });
    expect(countAligned).toEqual([]);
  });

  it("varies candidate pool across intents and excludes deck cards, prior recommendations, and forbidden cards", () => {
    const manifest = buildDeckManifest(BLUE_EYES_DECK, BLUE_EYES_CARDS);
    const maskHandTraps = roleMaskForQueryIntent("hand_traps");
    const maskConsistency = roleMaskForQueryIntent("starters_consistency");
    const maskEd = roleMaskForQueryIntent("ed_summon");
    expect(maskHandTraps).not.toBe(maskConsistency);
    expect(maskEd).not.toBe(maskHandTraps);

    const termsMatchup = candidateSearchTermsForIntent("matchup", "Blue-Eyes");
    const termsConsistency = candidateSearchTermsForIntent(
      "starters_consistency",
      "Blue-Eyes",
    );
    expect(termsMatchup).not.toEqual(termsConsistency);

    const rawCandidates: GroundedCandidate[] = [
      {
        cardId: "89631139",
        name: "Blue-Eyes White Dragon", // already in deck
        desc: "Normal monster",
      },
      {
        cardId: "14558127",
        name: "Ash Blossom & Joyous Spring", // previously recommended
        desc: "Hand trap",
      },
      {
        cardId: "23434538",
        name: 'Maxx "C"', // forbidden in TCG
        desc: "Draw when opponent special summons",
      },
      {
        cardId: "10045474",
        name: "Infinite Impermanence", // legal, new
        desc: "Negate 1 face-up monster",
      },
      {
        cardId: "27204311",
        name: "Nibiru, the Primal Being", // legal, new
        desc: "Tribute all face-up monsters after 5 summons",
      },
    ];

    const filtered = filterCandidatePool({
      candidates: rawCandidates,
      manifest,
      priorRecommendedCardIds: [14558127],
      rejectedCardIds: [],
      banlist: { 'Maxx "C"': "Forbidden" },
    });

    const ids = filtered.map((c) => c.cardId);
    expect(ids).toEqual(["10045474", "27204311"]);
    const block = formatQueryCandidatePoolForPrompt(filtered, "hand_traps");
    expect(block.length).toBeLessThanOrEqual(
      TOKEN_BUDGET_CHARS.candidatePoolMax + 200,
    );
  });

  it("produces distinct intent-aware cache keys for different questions on the same deck", () => {
    const k1 = buildIntentAwareCacheKey({
      deckHash: "h1",
      intent: "general_qa",
      userQuery: "How many Blue-Eyes White Dragon do I run?",
    });
    const k2 = buildIntentAwareCacheKey({
      deckHash: "h1",
      intent: "ed_summon",
      userQuery: "How do I summon Blue-Eyes Ultimate Spirit Dragon?",
    });
    expect(k1).not.toBe(k2);
  });

  it("versions advice cache keys so pre-#35 hand-trap Cryme answers miss", () => {
    const key = buildIntentAwareCacheKey({
      deckHash: "8d034e25",
      intent: "hand_traps",
      userQuery:
        "Which hand traps should I consider adding from legal candidates?",
    });
    expect(key).toContain("v3:hand_traps:");
    expect(key).not.toBe(
      "8d034e25|hand_traps:which hand traps should i consider adding from legal candidates",
    );
  });

  it("locks on the 6th uncached call and does not consume budget on cache hits", () => {
    const store = createInMemoryGroqGuardrailStore<{ answer: string }>();
    const userId = "user-1";
    const now = Date.now();

    for (let i = 1; i <= GROQ_UNCACHED_CALL_LIMIT; i++) {
      const key = `deck|q-${i}`;
      const evalRes = evaluateStrategistCall(store, {
        userId,
        cacheKey: key,
        nowMs: now + i * 1000,
      });
      expect(evalRes.allowed).toBe(true);
      if (evalRes.allowed && !evalRes.cacheHit) {
        commitUncachedStrategistCall(store, {
          userId,
          cacheKey: key,
          response: { answer: `ans-${i}` },
          nowMs: now + i * 1000,
        });
      }
    }

    // Cache hit on earlier prompt is still allowed and consumes 0 budget
    const hit = evaluateStrategistCall(store, {
      userId,
      cacheKey: "deck|q-1",
      nowMs: now + 6000,
    });
    expect(hit.allowed).toBe(true);
    if (hit.allowed) {
      expect(hit.cacheHit).toBe(true);
      expect(hit.groqCalls).toBe(0);
    }

    // 6th distinct uncached prompt is locked
    const sixth = evaluateStrategistCall(store, {
      userId,
      cacheKey: "deck|q-6",
      nowMs: now + 7000,
    });
    expect(sixth.allowed).toBe(false);
    if (!sixth.allowed) {
      expect(sixth.reason).toBe("budget_exhausted");
      expect(sixth.remainingBudget).toBe(0);
    }
  });

  it("fixes over-broad hand-trap/extender heuristics and strips leaked internal strings", () => {
    const raigeki = BLUE_EYES_CARDS.find((c) => c.name === "Raigeki")!;
    const jet = BLUE_EYES_CARDS.find(
      (c) => c.name === "Blue-Eyes Jet Dragon",
    )!;
    const veiler = BLUE_EYES_CARDS.find((c) => c.name === "Effect Veiler")!;

    expect(detectHeuristicRoleSlugs(raigeki)).not.toContain("hand_trap");
    expect(detectHeuristicRoleSlugs(jet)).not.toContain("hand_trap");
    expect(detectHeuristicRoleSlugs(veiler)).toContain("hand_trap");
    expect(detectHeuristicRoleSlugs(veiler)).not.toContain("extender");

    const cleaned = sanitizeUserFacingAnswer(
      "Your deck has 41 cards (MAIN_OVER_MINIMUM) with (%, ) consistency (evidence: condition:ed_lock). Keep Sage with Eyes of Blue.",
    );
    expect(cleaned).not.toMatch(/MAIN_OVER_MINIMUM/);
    expect(cleaned).not.toMatch(/evidence:/i);
    expect(cleaned).not.toMatch(/condition:/i);
    expect(cleaned).not.toContain("(%, )");
    expect(cleaned).toContain("Sage with Eyes of Blue");
  });

  it("strips variant/candidate/passcode card ids from player-facing answers (T-25)", () => {
    const cleaned = sanitizeUserFacingAnswer(
      "Try Ash Blossom (variant 14558127) or Imperm candidate 27204311; avoid passcode 89631139 and card id 37478723.",
    );
    expect(cleaned).not.toMatch(/14558127/);
    expect(cleaned).not.toMatch(/27204311/);
    expect(cleaned).not.toMatch(/89631139/);
    expect(cleaned).not.toMatch(/37478723/);
    expect(cleaned).not.toMatch(/\bvariant\b/i);
    expect(cleaned).not.toMatch(/\bcandidate\b/i);
    expect(cleaned).not.toMatch(/\bpasscode\b/i);
    expect(cleaned).toContain("Ash Blossom");
    expect(cleaned).toContain("Imperm");
  });

  it("normalizes mid-flow bold headings and cramped lists into scannable markdown (T-12)", () => {
    const cleaned = sanitizeUserFacingAnswer(
      "Here is the plan. **Consistency** Cut Bingo Machine. - Ash Blossom - Infinite Impermanence **Next step** Ask going first or second.",
    );
    expect(cleaned).toContain("**Consistency**");
    expect(cleaned.indexOf("**Consistency**")).toBeGreaterThan(
      cleaned.indexOf("plan."),
    );
    expect(cleaned).toMatch(/\*\*Consistency\*\*\n/);
    expect(cleaned).toMatch(/\n- Ash Blossom/);
    expect(cleaned).toMatch(/\n- Infinite Impermanence/);
    expect(cleaned).toMatch(/\n\n\*\*Next step\*\*/);
  });

  it("keeps bold card titles inside list items (no lone dash lines on tune ratios)", () => {
    const cleaned = sanitizeUserFacingAnswer(
      "**Recommended copy adjustments for consistency**\n\n- **Primite Lordly Lode**: increase from 3 to 4 copies. starter improves.\n- **Sage with Eyes of Blue**: increase from 3 to 4 copies. More Tuners.\n- Add **Ghost Belle & Haunted Mansion** (1 copy) for interruption.",
    );
    expect(cleaned).not.toMatch(/^\s*-\s*$/m);
    expect(cleaned).toMatch(/- \*\*Primite Lordly Lode\*\*:/);
    expect(cleaned).toMatch(/- \*\*Sage with Eyes of Blue\*\*:/);
    expect(cleaned).toMatch(/- Add \*\*Ghost Belle & Haunted Mansion\*\*/);
  });

  it("classifies the Tune ratios chip prompt as cuts_ratios (not starters_consistency)", () => {
    expect(
      classifyQueryIntent(
        "How should I adjust my card ratios for better consistency?",
      ),
    ).toBe("cuts_ratios");
  });

  it("keeps natural-language deck, matchup, and ED summon queries in bounds", () => {
    const prompts = [
      "make it better",
      "vs snake-eye what do i do",
      "How do I summon Blue-Eyes Ultimate Spirit Dragon?",
      "How many Blue-Eyes White Dragon are in my deck?",
    ];
    for (const p of prompts) {
      expect(classifyOutOfBoundsHeuristic(p).isOutOfBounds).toBe(false);
    }
    expect(
      classifyOutOfBoundsHeuristic("What's the weather today?").isOutOfBounds,
    ).toBe(true);
  });

  it("validates UUIDs and rejects mount-gate placeholder IDs", () => {
    expect(isValidUuid("ssr-live-deck-placeholder")).toBe(false);
    expect(isValidUuid("temp")).toBe(false);
    expect(isValidUuid("")).toBe(false);
    expect(isValidUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
  });

  it("builds accurate live deck snapshots with duplicate instances counted", () => {
    const liveDeck = {
      id: "550e8400-e29b-41d4-a716-446655440000",
      name: "Blue-Eyes Live",
      mainDeck: [
        { id: 89631139, name: "Blue-Eyes White Dragon" },
        { id: 89631139, name: "Blue-Eyes White Dragon" },
      ],
      extraDeck: [{ id: 11443677, name: "Blue-Eyes Ultimate Spirit Dragon" }],
      sideDeck: [],
    } as unknown as DeckType;

    const snap = buildLiveDeckSnapshot(liveDeck);
    expect(snap.main).toEqual([{ id: 89631139, count: 2 }]);
    expect(snap.extra).toEqual([{ id: 11443677, count: 1 }]);

    // Confirm live snapshot overrides DB deck in strategist edge function
    // and that client chat hook sends buildLiveDeckSnapshot(currentDeck)
    const strategistSrc = readFileSync(
      join(process.cwd(), "supabase/functions/strategist/index.ts"),
      "utf8",
    );
    const dbIdx = strategistSrc.indexOf("mainDeck: mapZone(savedCards?.main)");
    const liveOverrideIdx = strategistSrc.indexOf("deckData = sanitized.deck;");
    expect(dbIdx).toBeGreaterThan(-1);
    expect(liveOverrideIdx).toBeGreaterThan(dbIdx);

    const hookSrc = readFileSync(
      join(process.cwd(), "hooks/useDeckAssistantChat.ts"),
      "utf8",
    );
    expect(hookSrc).toContain("buildLiveDeckSnapshot(currentDeck)");
  });

  it("verifies edge functions use service_role for budget/cache, both cache payload columns, and CORS OPTIONS on recommendation-feedback", () => {
    const strategistSrc = readFileSync(
      join(process.cwd(), "supabase/functions/strategist/index.ts"),
      "utf8",
    );
    expect(strategistSrc).toContain(
      "const serviceSupabase = createClient(supabaseUrl, supabaseServiceKey);",
    );
    expect(strategistSrc).toContain("commitUncachedEdgeCall(serviceSupabase");
    expect(strategistSrc).not.toContain("item.roleMask");
    expect(strategistSrc).toContain("conversation_id: _omitConvId");

    const storeSrc = readFileSync(
      join(process.cwd(), "supabase/functions/strategist/guardrail-store.ts"),
      "utf8",
    );
    // Live deck_assistant_cache uses `result`; legacy fallback keeps `suggestions` secondary.
    expect(storeSrc).toContain('row?.result ?? row?.suggestions');
    expect(storeSrc).toContain('["result"],');

    const feedbackSrc = readFileSync(
      join(
        process.cwd(),
        "supabase/functions/recommendation-feedback/index.ts",
      ),
      "utf8",
    );
    expect(feedbackSrc).toContain('if (req.method === "OPTIONS")');
    expect(feedbackSrc).toContain("corsHeaders");
    expect(feedbackSrc).toContain("recommendation_telemetry");
  });
});
