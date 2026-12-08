import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  fetchQueryAwareCandidatePool,
  refineCandidatesForIntent,
} from "../candidate-pool.ts";
import {
  buildDeckManifest,
  buildIntentAwareCacheKey,
  classifyQueryIntent,
  filterCandidatePool,
  STRATEGIST_ADVICE_CACHE_SCHEMA,
} from "../grounding.ts";

interface CardRow {
  id: number;
  name: string;
  type: string;
  desc: string;
  archetype: string | null;
}

interface WeightRow {
  card_id: string;
  format: string;
  role: string;
  synergy_weight: number;
}

const SAMPLE_CARDS: CardRow[] = [
  {
    id: 14558127,
    name: "Ash Blossom & Joyous Spring",
    type: "Tuner Monster",
    desc:
      "When a card or effect is activated that includes any of these effects (Quick Effect): You can discard this card; negate that effect.",
    archetype: null,
  },
  {
    id: 23434538,
    name: 'Maxx "C"',
    type: "Effect Monster",
    desc:
      "During either player's turn: You can send this card from your hand to the GY; this turn, each time your opponent Special Summons a monster(s), immediately draw 1 card.",
    archetype: '"C"',
  },
  {
    id: 10045474,
    name: "Infinite Impermanence",
    type: "Trap Card",
    desc:
      "Target 1 face-up monster your opponent controls; negate its effects. If you control no cards, you can activate this card from your hand.",
    archetype: null,
  },
  {
    id: 97268402,
    name: "Effect Veiler",
    type: "Tuner Monster",
    desc:
      "During your opponent's Main Phase (Quick Effect): You can send this card from your hand to the GY, then target 1 Effect Monster your opponent controls; negate its effects.",
    archetype: null,
  },
  {
    id: 27204311,
    name: "Nibiru, the Primal Being",
    type: "Effect Monster",
    desc:
      "During the Main Phase, if your opponent Normal or Special Summoned 5 or more monsters this turn (Quick Effect): You can Tribute as many face-up monsters on the field as possible, and if you do, Special Summon this card from your hand.",
    archetype: null,
  },
  {
    id: 94145021,
    name: "Droll & Lock Bird",
    type: "Effect Monster",
    desc:
      "If a card(s) is added from the Main Deck to your opponent's hand, except during the Draw Phase (Quick Effect): You can send this card from your hand to the GY; for the rest of this turn, cards cannot be added from either player's Main Deck to the hand.",
    archetype: null,
  },
  {
    id: 54693926,
    name: "Dark Ruler No More",
    type: "Spell Card",
    desc:
      "Negate the effects of all face-up monsters your opponent currently controls, until the end of this turn.",
    archetype: null,
  },
  {
    id: 24299458,
    name: "Forbidden Droplet",
    type: "Spell Card",
    desc:
      "Send any number of other cards from your hand and/or field to the GY; choose that many Effect Monsters your opponent controls, and until the end of this turn, halve their ATK, also their effects are negated.",
    archetype: null,
  },
  {
    id: 24224830,
    name: "Called by the Grave",
    type: "Spell Card",
    desc:
      "Target 1 monster in your opponent's GY; banish it, and if you do, negate its effects.",
    archetype: null,
  },
  {
    id: 572850,
    name: "Tearlaments Cryme",
    type: "Trap Card",
    desc:
      "When a Spell/Trap Card, or monster effect, is activated, while you control a Tearlaments monster or Visas Starfrost: Negate the activation, and if you do, shuffle that card into the Deck, then send 1 monster from your hand to the GY.",
    archetype: "Tearlaments",
  },
];

const SAMPLE_WEIGHTS: WeightRow[] = [
  { card_id: "14558127", format: "MASTER_DUEL", role: "Hand Trap", synergy_weight: 0.99 },
  { card_id: "23434538", format: "MASTER_DUEL", role: "Hand Trap", synergy_weight: 0.99 },
  { card_id: "10045474", format: "MASTER_DUEL", role: "Hand Trap", synergy_weight: 0.96 },
  { card_id: "97268402", format: "MASTER_DUEL", role: "Hand Trap", synergy_weight: 0.92 },
  { card_id: "27204311", format: "MASTER_DUEL", role: "Hand Trap", synergy_weight: 0.91 },
  { card_id: "94145021", format: "MASTER_DUEL", role: "Hand Trap", synergy_weight: 0.90 },
  { card_id: "54693926", format: "MASTER_DUEL", role: "Board Breaker", synergy_weight: 0.90 },
  { card_id: "24299458", format: "MASTER_DUEL", role: "Board Breaker", synergy_weight: 0.93 },
];

function createFakeServiceSupabase(opts: {
  cards: CardRow[];
  weights?: WeightRow[];
  intelligence?: Array<{ card_id: number; role_bitmask: number; utility_score: number }>;
}) {
  const weights = opts.weights ?? SAMPLE_WEIGHTS;
  const intelligence = opts.intelligence ?? [];

  const client = {
    from(table: string) {
      if (table === "card_strategy_weights") {
        let formatFilter: string | null = null;
        let roleFilter: string[] | null = null;
        const builder = {
          select() {
            return builder;
          },
          eq(col: string, val: string) {
            if (col === "format") formatFilter = val;
            return builder;
          },
          in(col: string, vals: string[]) {
            if (col === "role") roleFilter = vals;
            return builder;
          },
          order() {
            return builder;
          },
          limit(n: number) {
            const data = weights
              .filter(
                (w) =>
                  (!formatFilter || w.format === formatFilter) &&
                  (!roleFilter || roleFilter.includes(w.role)),
              )
              .sort((a, b) => b.synergy_weight - a.synergy_weight)
              .slice(0, n);
            return Promise.resolve({ data, error: null });
          },
        };
        return builder;
      }

      if (table === "card_intelligence") {
        const builder = {
          select() {
            return builder;
          },
          gt() {
            return builder;
          },
          order() {
            return builder;
          },
          limit(n: number) {
            return Promise.resolve({
              data: intelligence.slice(0, n),
              error: null,
            });
          },
        };
        return builder;
      }

      if (table === "cards") {
        const builder = {
          select() {
            return builder;
          },
          ilike(col: string, pattern: string) {
            const needle = pattern.replace(/%/g, "").toLowerCase();
            return {
              limit(n: number) {
                const data = opts.cards
                  .filter((c) => {
                    const val =
                      col === "archetype"
                        ? c.archetype || ""
                        : col === "desc"
                        ? c.desc || ""
                        : c.name || "";
                    return val.toLowerCase().includes(needle);
                  })
                  .slice(0, n);
                return Promise.resolve({ data, error: null });
              },
            };
          },
          in(_col: string, ids: number[]) {
            const idSet = new Set(ids.map(Number));
            return Promise.resolve({
              data: opts.cards.filter((c) => idSet.has(c.id)),
              error: null,
            });
          },
        };
        return builder;
      }

      throw new Error(`Unexpected table: ${table}`);
    },
  };

  return client as unknown as SupabaseClient;
}

function createFailingRpcClient() {
  return {
    rpc(_fn: string) {
      return Promise.resolve({
        data: null,
        error: {
          code: "42804",
          message: "structure of query does not match function result type",
          details:
            "Returned type integer does not match expected type bigint in column 1.",
          hint: null,
        },
      });
    },
  } as unknown as SupabaseClient;
}

Deno.test("T-13 regression: vs snake-eye falls back cleanly when RPC fails, returns hand traps & breakers, and excludes Tearlaments Cryme", async () => {
  const intent = classifyQueryIntent("vs snake-eye what do i do");
  assertEquals(intent, "matchup");

  const warnings: unknown[][] = [];
  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args);

  try {
    const rawPool = await fetchQueryAwareCandidatePool({
      supabaseUrl: "https://example.supabase.co",
      authHeader: "Bearer test",
      serviceSupabase: createFakeServiceSupabase({ cards: SAMPLE_CARDS }),
      userClient: createFailingRpcClient(),
      deckId: "550e8400-e29b-41d4-a716-446655440000",
      format: "MASTER_DUEL",
      queryIntent: intent,
      primaryArchetype: "Blue-Eyes",
    });

    // Structured fallback warning was logged
    assertEquals(
      warnings.some(
        (args) =>
          typeof args[0] === "string" &&
          args[0].includes("get_replacement_candidates failed"),
      ),
      true,
    );

    // Filter against a Blue-Eyes deck that already runs Ash Blossom and Maxx "C"
    const manifest = buildDeckManifest(
      {
        mainDeck: [
          { cardId: 14558127, count: 3 }, // Ash Blossom already in deck
          { cardId: 23434538, count: 2 }, // Maxx "C" already in deck
        ],
        extraDeck: [],
        sideDeck: [],
      },
      [
        {
          id: 14558127,
          name: "Ash Blossom & Joyous Spring",
          type: "Tuner Monster",
          desc: SAMPLE_CARDS[0].desc,
        },
        {
          id: 23434538,
          name: 'Maxx "C"',
          type: "Effect Monster",
          desc: SAMPLE_CARDS[1].desc,
        },
      ],
    );

    const filtered = filterCandidatePool({
      candidates: rawPool,
      manifest,
      banlist: {},
      limit: 14,
    });

    const names = filtered.map((c) => c.name);
    // Must contain real out-of-deck hand traps AND board breakers
    assertEquals(names.includes("Infinite Impermanence"), true);
    assertEquals(names.includes("Effect Veiler"), true);
    assertEquals(names.includes("Nibiru, the Primal Being"), true);
    assertEquals(names.includes("Droll & Lock Bird"), true);
    assertEquals(names.includes("Dark Ruler No More"), true);
    assertEquals(names.includes("Forbidden Droplet"), true);
    // Must NOT include off-archetype Tearlaments Cryme or already-in-deck staples
    assertEquals(names.includes("Tearlaments Cryme"), false);
    assertEquals(names.includes("Ash Blossom & Joyous Spring"), false);
    assertEquals(names.includes('Maxx "C"'), false);
  } finally {
    console.warn = origWarn;
  }
});

Deno.test("hand_traps intent builds a pure hand-trap pool even when RPC and strategy weights are empty", async () => {
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    const rawPool = await fetchQueryAwareCandidatePool({
      supabaseUrl: "https://example.supabase.co",
      authHeader: "Bearer test",
      serviceSupabase: createFakeServiceSupabase({
        cards: SAMPLE_CARDS,
        weights: [],
      }),
      userClient: createFailingRpcClient(),
      deckId: "550e8400-e29b-41d4-a716-446655440000",
      format: "MASTER_DUEL",
      queryIntent: "hand_traps",
      primaryArchetype: "Blue-Eyes",
    });

    const names = rawPool.map((c) => c.name);
    assertEquals(names.includes("Infinite Impermanence"), true);
    assertEquals(names.includes("Effect Veiler"), true);
    assertEquals(names.includes("Droll & Lock Bird"), true);
    assertEquals(names.includes("Ash Blossom & Joyous Spring"), true);
    // Spells and off-archetype Counter Traps must never enter hand_traps pool
    assertEquals(names.includes("Tearlaments Cryme"), false);
    assertEquals(names.includes("Called by the Grave"), false);
    assertEquals(names.includes("Dark Ruler No More"), false);
  } finally {
    console.warn = origWarn;
  }
});

Deno.test("successful RPC path hydrates descriptions and returns intent candidates", async () => {
  const okRpcClient = {
    rpc(_fn: string) {
      return Promise.resolve({
        data: [
          { card_id: 97268402, name: "Effect Veiler", role_bitmask: 8 },
          { card_id: 10045474, name: "Infinite Impermanence", role_bitmask: 8 },
        ],
        error: null,
      });
    },
  } as unknown as SupabaseClient;

  const pool = await fetchQueryAwareCandidatePool({
    supabaseUrl: "https://example.supabase.co",
    authHeader: "Bearer test",
    serviceSupabase: createFakeServiceSupabase({
      cards: SAMPLE_CARDS,
      weights: [],
    }),
    userClient: okRpcClient,
    deckId: "550e8400-e29b-41d4-a716-446655440000",
    format: "MASTER_DUEL",
    queryIntent: "hand_traps",
    primaryArchetype: "Blue-Eyes",
  });

  const veiler = pool.find((c) => c.name === "Effect Veiler");
  assertEquals(Boolean(veiler), true);
  assertEquals(Boolean(veiler?.desc?.includes("Main Phase")), true);
});

Deno.test("hand_traps chip prompt classifies to hand_traps intent", () => {
  assertEquals(
    classifyQueryIntent(
      "Which hand traps should I consider adding from legal candidates?",
    ),
    "hand_traps",
  );
});

Deno.test(
  "hand_traps chip cache key includes schema version so pre-#35 Cryme answers miss",
  () => {
    const key = buildIntentAwareCacheKey({
      deckHash: "8d034e25",
      intent: "hand_traps",
      userQuery:
        "Which hand traps should I consider adding from legal candidates?",
    });
    assertEquals(STRATEGIST_ADVICE_CACHE_SCHEMA >= 3, true);
    assertEquals(
      key,
      `8d034e25|v${STRATEGIST_ADVICE_CACHE_SCHEMA}:hand_traps:which hand traps should i consider adding from legal candidates`,
    );
    // Legacy pre-version cache key must miss.
    assertEquals(
      key ===
        "8d034e25|hand_traps:which hand traps should i consider adding from legal candidates",
      false,
    );
  },
);

Deno.test(
  "T-13 hand-traps chip: poisoned RPC HAND_TRAP bits never admit Tearlaments Cryme; curated staples still fill the pool",
  async () => {
    // Simulate live failure mode: RPC "succeeds" with many false HAND_TRAP
    // bitmasks (Cryme + unrelated cards) after real staples were already
    // excluded by deck ownership. Weights + heuristics must still win.
    const poisonedRpcClient = {
      rpc(_fn: string) {
        return Promise.resolve({
          data: [
            {
              card_id: 572850,
              name: "Tearlaments Cryme",
              role_bitmask: 9,
            },
            {
              card_id: 24224830,
              name: "Called by the Grave",
              role_bitmask: 8,
            },
            {
              card_id: 54693926,
              name: "Dark Ruler No More",
              role_bitmask: 8,
            },
          ],
          error: null,
        });
      },
    } as unknown as SupabaseClient;

    const rawPool = await fetchQueryAwareCandidatePool({
      supabaseUrl: "https://example.supabase.co",
      authHeader: "Bearer test",
      serviceSupabase: createFakeServiceSupabase({ cards: SAMPLE_CARDS }),
      userClient: poisonedRpcClient,
      deckId: "550e8400-e29b-41d4-a716-446655440000",
      format: "MASTER_DUEL",
      queryIntent: "hand_traps",
      primaryArchetype: "Blue-Eyes",
    });

    const names = rawPool.map((c) => c.name);
    assertEquals(names.includes("Ash Blossom & Joyous Spring"), true);
    assertEquals(names.includes('Maxx "C"'), true);
    assertEquals(names.includes("Infinite Impermanence"), true);
    assertEquals(names.includes("Nibiru, the Primal Being"), true);
    assertEquals(names.includes("Effect Veiler"), true);
    assertEquals(names.includes("Tearlaments Cryme"), false);
    assertEquals(names.includes("Called by the Grave"), false);
    assertEquals(names.includes("Dark Ruler No More"), false);

    // Deck already runs Ash — remaining legal out-of-deck HTs must survive.
    const manifest = buildDeckManifest(
      {
        mainDeck: [{ cardId: 14558127, count: 3 }],
        extraDeck: [],
        sideDeck: [],
      },
      [
        {
          id: 14558127,
          name: "Ash Blossom & Joyous Spring",
          type: "Tuner Monster",
          desc: SAMPLE_CARDS[0].desc,
        },
      ],
    );
    const filtered = filterCandidatePool({
      candidates: rawPool,
      manifest,
      banlist: {},
      limit: 14,
    });
    const filteredNames = filtered.map((c) => c.name);
    assertEquals(filteredNames.includes("Ash Blossom & Joyous Spring"), false);
    assertEquals(filteredNames.includes("Infinite Impermanence"), true);
    assertEquals(filteredNames.includes("Tearlaments Cryme"), false);
  },
);

Deno.test(
  "refineCandidatesForIntent strips synergy-smuggled Cryme from hand_traps pools",
  () => {
    const cleaned = refineCandidatesForIntent(
      [
        {
          cardId: "10045474",
          name: "Infinite Impermanence",
          type: "Trap Card",
          desc: SAMPLE_CARDS[2].desc,
          archetype: null,
          roleBitmask: 8,
          source: "rpc",
        },
        {
          cardId: "572850",
          name: "Tearlaments Cryme",
          type: "Trap Card",
          desc: SAMPLE_CARDS[9].desc,
          archetype: "Tearlaments",
          roleBitmask: 9,
          source: "text_search",
        },
      ],
      "hand_traps",
      "Blue-Eyes",
    );
    const names = cleaned.map((c) => c.name);
    assertEquals(names.includes("Infinite Impermanence"), true);
    assertEquals(names.includes("Tearlaments Cryme"), false);
  },
);
