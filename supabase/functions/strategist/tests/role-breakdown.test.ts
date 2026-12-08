import {
  assert,
  assertEquals,
  assertStringIncludes,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  detectHeuristicRoleSlugs,
  isRoleAllowedForCardType,
} from "../../_shared/engine/card-role-heuristics.ts";
import {
  buildDeckManifest,
  buildDeckRoleBreakdown,
  formatDeckRolesForPrompt,
  isRoleQuestion,
  type GroundingCard,
} from "../grounding.ts";
import {
  clampAnswerAtBoundary,
  DeckCoachResponseSchema,
  MAX_COACH_ANSWER_CHARS,
} from "../assistant-contract.ts";

/**
 * T-09 Blue-Eyes regression cards with YGOPRODeck-style `type` strings and
 * official effect wording (Extra Deck materials condensed).
 */
const CARDS: GroundingCard[] = [
  {
    id: 89631139,
    name: "Blue-Eyes White Dragon",
    type: "Normal Monster",
    desc:
      "This legendary dragon is a powerful engine of destruction. Virtually invincible, very few have faced this awesome creature and lived to tell the tale.",
  },
  {
    id: 6853254,
    name: "Blue-Eyes Jet Dragon",
    type: "Effect Monster",
    desc:
      'While you have "Blue-Eyes White Dragon" in your field or GY, other cards you control cannot be destroyed by card effects. You can only use each of the following effects of "Blue-Eyes Jet Dragon" once per turn. If a card(s) on the field is destroyed by battle or card effect: You can Special Summon this card from your hand or GY. At the start of the Damage Step, if your "Blue-Eyes" monster battles an opponent\'s monster (Quick Effect): You can return that opponent\'s monster to the hand.',
  },
  {
    id: 8240199,
    name: "Sage with Eyes of Blue",
    type: "Tuner Monster",
    desc:
      'When this card is Normal Summoned: You can add 1 Level 1 LIGHT Tuner monster from your Deck to your hand, except "Sage with Eyes of Blue". You can discard this card, then target 1 Effect Monster you control; send it to the GY, and if you do, Special Summon 1 "Blue-Eyes" monster from your Deck.',
  },
  {
    id: 48800175,
    name: "The Melody of Awakening Dragon",
    type: "Spell Card",
    desc:
      "Discard 1 card; add up to 2 Dragon monsters with 3000 or more ATK and 2500 or less DEF from your Deck to your hand.",
  },
  {
    id: 23434538,
    name: 'Maxx "C"',
    type: "Effect Monster",
    desc:
      'During either player\'s turn: You can send this card from your hand to the GY; this turn, each time your opponent Special Summons a monster(s), immediately draw 1 card. You can only use 1 "Maxx "C"" per turn.',
  },
  {
    id: 27204311,
    name: "Nibiru, the Primal Being",
    type: "Effect Monster",
    desc:
      'During the Main Phase, if your opponent Normal or Special Summoned 5 or more monsters this turn (Quick Effect): You can Tribute as many face-up monsters on the field as possible, and if you do, Special Summon this card from your hand, then Special Summon 1 "Primal Being Token" (Rock/LIGHT/Level 11/ATK ?/DEF ?) to your opponent\'s field. You can only use this effect of "Nibiru, the Primal Being" once per turn.',
  },
  {
    id: 14558127,
    name: "Ash Blossom & Joyous Spring",
    type: "Tuner Monster",
    desc:
      'When a card or effect is activated that includes any of these effects (Quick Effect): You can discard this card; negate that activation. ● Add a card from the Deck to the hand. ● Special Summon from the Deck. ● Send a card from the Deck to the GY. You can only use this effect of "Ash Blossom & Joyous Spring" once per turn.',
  },
  {
    id: 24224830,
    name: "Called by the Grave",
    type: "Spell Card",
    desc:
      'Target 1 monster in your opponent\'s GY; banish it, and if you do, until the end of the next turn, its effects are negated, as well as the activated effects and effects on the field of monsters with the same original name. You can only activate 1 "Called by the Grave" per turn.',
  },
  {
    id: 59822133,
    name: "Blue-Eyes Spirit Dragon",
    type: "Synchro Monster",
    desc:
      '2 Tuners + 1+ non-Tuner monsters. Neither player can Special Summon 2 or more monsters at the same time. Once per turn, when a card or effect is activated in the GY (Quick Effect): You can negate the activation. During either player\'s turn: You can Tribute this Synchro Summoned card; Special Summon 1 LIGHT Dragon Synchro Monster from your Extra Deck, except "Blue-Eyes Spirit Dragon", in Defense Position.',
  },
  {
    id: 11443677,
    name: "Blue-Eyes Ultimate Spirit Dragon",
    type: "Synchro Monster",
    desc:
      '3 Tuners + 1 non-Tuner "Blue-Eyes" monster. Once per Chain, when your opponent activates a card or effect (Quick Effect): You can negate the activation, and if you do, destroy that card.',
  },
  {
    id: 50588353,
    name: "Crystron Halqifibrax",
    type: "Link Monster",
    desc:
      "2 monsters, including a Tuner. When this card is Link Summoned: You can Special Summon 1 Level 3 or lower monster that can be Normal Summoned/Set from your hand or Deck in Defense Position, but it cannot activate its effects this turn. During your opponent's Main Phase or Battle Phase (Quick Effect): You can banish this card; Special Summon 1 Tuner Synchro Monster from your Extra Deck.",
  },
];

const byName = (name: string) => {
  const card = CARDS.find((c) => c.name === name);
  if (!card) throw new Error(`fixture missing: ${name}`);
  return detectHeuristicRoleSlugs({ type: card.type ?? "", desc: card.desc });
};

Deno.test("T-09: Normal Monsters and Blue-Eyes Jet Dragon are never starters", () => {
  assertEquals(byName("Blue-Eyes White Dragon"), []);
  const jet = byName("Blue-Eyes Jet Dragon");
  assert(!jet.includes("starter"), `Jet Dragon tagged ${jet}`);
  // Quick Effect and "from your hand" sit in different clauses.
  assert(!jet.includes("hand_trap"), `Jet Dragon tagged ${jet}`);
});

Deno.test("T-09: Extra Deck monsters never get starter, extender, or hand-trap roles", () => {
  for (const name of [
    "Blue-Eyes Spirit Dragon",
    "Blue-Eyes Ultimate Spirit Dragon",
    "Crystron Halqifibrax",
  ]) {
    const roles = byName(name);
    for (const banned of ["starter", "extender", "hand_trap"] as const) {
      assert(!roles.includes(banned), `${name} tagged ${banned}`);
    }
  }
});

Deno.test("T-09: hand traps follow card text; Called by the Grave (Spell) is not one", () => {
  assert(byName('Maxx "C"').includes("hand_trap"));
  assert(byName("Nibiru, the Primal Being").includes("hand_trap"));
  assert(byName("Ash Blossom & Joyous Spring").includes("hand_trap"));
  const calledBy = byName("Called by the Grave");
  assert(!calledBy.includes("hand_trap"), `Called by the Grave tagged ${calledBy}`);
  assert(!calledBy.includes("starter"));
});

Deno.test("T-09: real starters stay starters", () => {
  const sage = byName("Sage with Eyes of Blue");
  assert(sage.includes("starter"));
  assert(!sage.includes("hand_trap"), "Sage's ignition discard is not a hand trap");
  assert(byName("The Melody of Awakening Dragon").includes("starter"));
});

Deno.test("isRoleAllowedForCardType rejects impossible curated tags", () => {
  assertEquals(isRoleAllowedForCardType("Starter", "Synchro Monster"), false);
  assertEquals(isRoleAllowedForCardType("Extender", "Link Monster"), false);
  assertEquals(isRoleAllowedForCardType("Starter", "Normal Monster"), false);
  assertEquals(isRoleAllowedForCardType("Hand Trap", "Spell Card"), false);
  assertEquals(isRoleAllowedForCardType("Hand Trap", "Effect Monster"), true);
  assertEquals(isRoleAllowedForCardType("Endboard", "Synchro Monster"), true);
});

function blueEyesManifest() {
  const id = (name: string) => CARDS.find((c) => c.name === name)!.id;
  return buildDeckManifest(
    {
      mainDeck: [
        { cardId: id("Blue-Eyes White Dragon"), count: 3 },
        { cardId: id("Blue-Eyes Jet Dragon"), count: 1 },
        { cardId: id("Sage with Eyes of Blue"), count: 3 },
        { cardId: id("The Melody of Awakening Dragon"), count: 2 },
        { cardId: id('Maxx "C"'), count: 1 },
        { cardId: id("Nibiru, the Primal Being"), count: 1 },
        { cardId: id("Ash Blossom & Joyous Spring"), count: 3 },
        { cardId: id("Called by the Grave"), count: 1 },
      ],
      extraDeck: [
        { cardId: id("Blue-Eyes Spirit Dragon"), count: 1 },
        { cardId: id("Blue-Eyes Ultimate Spirit Dragon"), count: 1 },
        { cardId: id("Crystron Halqifibrax"), count: 1 },
      ],
      sideDeck: [],
    },
    CARDS,
  );
}

Deno.test("buildDeckRoleBreakdown lists only Main Deck engine cards as starters/hand traps", () => {
  const roles = buildDeckRoleBreakdown(blueEyesManifest());
  const names = (list: { name: string }[]) => list.map((e) => e.name).sort();

  assertEquals(names(roles.starters), [
    "Sage with Eyes of Blue",
    "The Melody of Awakening Dragon",
  ]);
  assertEquals(names(roles.handTraps), [
    "Ash Blossom & Joyous Spring",
    'Maxx "C"',
    "Nibiru, the Primal Being",
  ]);
  assert(names(roles.other).includes("Blue-Eyes White Dragon"));
  assert(names(roles.other).includes("Called by the Grave"));
  assertEquals(names(roles.extraDeck), [
    "Blue-Eyes Spirit Dragon",
    "Blue-Eyes Ultimate Spirit Dragon",
    "Crystron Halqifibrax",
  ]);
  for (const ed of roles.extraDeck) {
    assert(!roles.starters.includes(ed) && !roles.extenders.includes(ed));
  }
});

Deno.test("formatDeckRolesForPrompt keeps blunder cards out of the starter and hand-trap lines", () => {
  const block = formatDeckRolesForPrompt(buildDeckRoleBreakdown(blueEyesManifest()));
  const line = (prefix: string) =>
    block.split("\n").find((l) => l.startsWith(prefix)) ?? "";
  const starters = line("- Starters:");
  const handTraps = line("- Hand traps:");

  assertStringIncludes(starters, "5 copies");
  for (const name of [
    "Blue-Eyes White Dragon",
    "Blue-Eyes Jet Dragon",
    "Spirit Dragon",
    "Halqifibrax",
  ]) {
    assert(!starters.includes(name), `${name} in starters: ${starters}`);
  }
  assertStringIncludes(handTraps, 'Maxx "C" x1');
  assertStringIncludes(handTraps, "Nibiru, the Primal Being x1");
  assert(!handTraps.includes("Called by the Grave"));
  assertStringIncludes(line("- Extra Deck"), "Blue-Eyes Ultimate Spirit Dragon x1");
});

Deno.test("isRoleQuestion routes the T-09 prompt to the role block", () => {
  assert(
    isRoleQuestion(
      "Which cards in my Main Deck are starters, extenders, or hand traps? Only cite cards actually in my deck.",
      "hand_traps",
    ),
  );
  assert(!isRoleQuestion("How many copies of Blue-Eyes White Dragon?", "general_qa"));
});

Deno.test("T-09 truncation: long answers pass the schema and are never cut mid-word", () => {
  const sentence = "Effect Veiler negates the opponent's hand-trap activation on their turn. ";
  const longAnswer = sentence.repeat(40).trim(); // ~2.9k chars, past the old 2,400 cap
  const parsed = DeckCoachResponseSchema.safeParse({
    mode: "qa",
    answer: longAnswer,
    confidence: "medium",
    limitations: [],
    evidence: [{ claim: "Deck roles", evidenceIds: ["deck:manifest"] }],
  });
  assert(parsed.success, "a 2.9k-char answer must not fall into the repair path");
  assertEquals(clampAnswerAtBoundary(longAnswer), longAnswer);

  const huge = sentence.repeat(120);
  const clamped = clampAnswerAtBoundary(huge);
  assert(clamped.length <= MAX_COACH_ANSWER_CHARS);
  assert(clamped.endsWith("turn."), `ends with: ${clamped.slice(-30)}`);
  assert(!/activat$/.test(clamped));

  const noBreaks = "x".repeat(MAX_COACH_ANSWER_CHARS - 10) + " tail words here";
  assert(clampAnswerAtBoundary(noBreaks).endsWith("…"));
});
