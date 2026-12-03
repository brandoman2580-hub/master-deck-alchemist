/**
 * Phase 3 — shared role heuristics + curated weight coverage.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { detectCardRole } from "@/lib/deck/card-roles";
import {
  detectHeuristicRoleSlugs,
  heuristicSlugsToCardRoleTags,
  isRoleAllowedForCardType,
  measureWeightCoverage,
} from "@/lib/engine/card-role-heuristics";
import { tagMainDeckForConsistency } from "@/lib/engine/tag-main-deck";
import type { StrategyWeightRow } from "@/lib/engine/diagnostics";
import type { Card } from "@/types/card";

function card(partial: Partial<Card> & { id: number; name: string }): Card {
  return {
    type: "Effect Monster",
    desc: "",
    ...partial,
  } as Card;
}

describe("detectHeuristicRoleSlugs (shared)", () => {
  it("tags Ash-like text as hand_trap interruption", () => {
    const ash = card({
      id: 1,
      name: "Ash Blossom & Joyous Spring",
      desc: "During either player's turn (Quick Effect): You can discard this card; negate the activation.",
    });
    const slugs = detectHeuristicRoleSlugs(ash);
    expect(slugs).toContain("hand_trap");
    expect(heuristicSlugsToCardRoleTags(slugs)).toContain("Hand Trap");
    expect(detectCardRole(ash)).toContain("interruption");
  });

  it("tags board clearers and ED bosses with multi-labels", () => {
    const breaker = card({
      id: 2,
      name: "Lightning Storm",
      type: "Spell Card",
      desc: "Destroy all Attack Position monsters your opponent controls, or all Spells/Traps.",
    });
    expect(detectHeuristicRoleSlugs(breaker)).toContain("board_breaker");

    const boss = card({
      id: 3,
      name: "Accesscode Talker",
      type: "Link Monster",
      atk: 2300,
      desc: "Negate the effects of all face-up cards your opponent currently controls.",
    });
    expect(detectHeuristicRoleSlugs(boss)).toContain("endboard");
  });

  it("tags floodgates as lock", () => {
    const drain = card({
      id: 4,
      name: "Skill Drain",
      type: "Continuous Trap",
      desc: "Negate the effects of all face-up monsters while this card is face-up. Neither player can...",
    });
    // "neither player can" may not be in this truncated desc — use explicit lock text
    const rivalry = card({
      id: 5,
      name: "Rivalry of Warlords",
      type: "Continuous Trap",
      desc: "Each player can only control 1 Type of monster. Send all other face-up monsters they control to the GY.",
    });
    expect(detectHeuristicRoleSlugs(rivalry)).toContain("lock");
    expect(detectHeuristicRoleSlugs(drain).length).toBeGreaterThan(0);
  });
});

describe("T-09 role blunders (Blue-Eyes battery)", () => {
  it("never tags Normal Monsters or Extra Deck monsters as starters", () => {
    const bewd = card({
      id: 89631139,
      name: "Blue-Eyes White Dragon",
      type: "Normal Monster",
      desc: "This legendary dragon is a powerful engine of destruction.",
    });
    const spirit = card({
      id: 59822133,
      name: "Blue-Eyes Spirit Dragon",
      type: "Synchro Monster",
      desc: "During either player's turn: You can Tribute this Synchro Summoned card; Special Summon 1 LIGHT Dragon Synchro Monster from your Extra Deck. You can add 1 card from your Deck to your hand.",
    });
    expect(detectHeuristicRoleSlugs(bewd)).toEqual([]);
    const spiritRoles = detectHeuristicRoleSlugs(spirit);
    expect(spiritRoles).not.toContain("starter");
    expect(spiritRoles).not.toContain("extender");
    expect(spiritRoles).not.toContain("hand_trap");
  });

  it("does not combine a Quick Effect and a hand summon from different clauses (Jet Dragon)", () => {
    const jet = card({
      id: 6853254,
      name: "Blue-Eyes Jet Dragon",
      desc: "If a card(s) on the field is destroyed by battle or card effect: You can Special Summon this card from your hand or GY. At the start of the Damage Step, if your \"Blue-Eyes\" monster battles an opponent's monster (Quick Effect): You can return that opponent's monster to the hand.",
    });
    const roles = detectHeuristicRoleSlugs(jet);
    expect(roles).not.toContain("hand_trap");
    expect(roles).not.toContain("starter");
  });

  it("keeps Maxx \"C\" and Nibiru as hand traps and never tags a Spell (Called by the Grave)", () => {
    const maxx = card({
      id: 23434538,
      name: 'Maxx "C"',
      desc: "During either player's turn: You can send this card from your hand to the GY; this turn, each time your opponent Special Summons a monster(s), immediately draw 1 card.",
    });
    const nibiru = card({
      id: 27204311,
      name: "Nibiru, the Primal Being",
      desc: "During the Main Phase, if your opponent Normal or Special Summoned 5 or more monsters this turn (Quick Effect): You can Tribute as many face-up monsters on the field as possible, and if you do, Special Summon this card from your hand.",
    });
    const calledBy = card({
      id: 24224830,
      name: "Called by the Grave",
      type: "Spell Card",
      desc: "Target 1 monster in your opponent's GY; banish it, and if you do, until the end of the next turn, its effects are negated.",
    });
    expect(detectHeuristicRoleSlugs(maxx)).toContain("hand_trap");
    expect(detectHeuristicRoleSlugs(nibiru)).toContain("hand_trap");
    expect(detectHeuristicRoleSlugs(calledBy)).not.toContain("hand_trap");
    expect(isRoleAllowedForCardType("Hand Trap", "Spell Card")).toBe(false);
    expect(isRoleAllowedForCardType("Starter", "Fusion Monster")).toBe(false);
  });
});

describe("measureWeightCoverage", () => {
  it("reports curated vs heuristic-only ratio for a deck", () => {
    const weights: StrategyWeightRow[] = [
      {
        cardId: "1",
        format: "MASTER_DUEL",
        strategy: "Control",
        role: "Hand Trap",
        synergyWeight: 0.9,
        isBoss: false,
      },
      {
        cardId: "2",
        format: "MASTER_DUEL",
        strategy: "Combo",
        role: "Starter",
        synergyWeight: 0.8,
        isBoss: false,
      },
    ];
    const stats = measureWeightCoverage(
      [1, 1, 2, 3, 4],
      weights,
      "MASTER_DUEL",
    );
    expect(stats.totalCards).toBe(4);
    expect(stats.curatedCards).toBe(2);
    expect(stats.heuristicOnlyCards).toBe(2);
    expect(stats.curatedCoverageRatio).toBeCloseTo(0.5);
  });
});

describe("tagMainDeckForConsistency prefers curated weights", () => {
  it("uses Hand Trap weight over heuristic when present", () => {
    const ash = card({
      id: 14558127,
      name: "Ash Blossom & Joyous Spring",
      desc: "Quick Effect discard negate",
    });
    const filler = card({
      id: 99,
      name: "Unknown Engine Piece",
      desc: "Special Summon this card from your hand.",
    });
    const weights: StrategyWeightRow[] = [
      {
        cardId: "14558127",
        format: "TCG",
        strategy: "Control",
        role: "Hand Trap",
        synergyWeight: 0.95,
        isBoss: false,
      },
    ];
    const tagged = tagMainDeckForConsistency([ash, filler], "TCG", weights);
    const ashTagged = tagged.find((t) => t.id === 14558127);
    const fillerTagged = tagged.find((t) => t.id === 99);
    expect(ashTagged?.isHandTrap).toBe(true);
    expect(fillerTagged?.isExtender).toBe(true);
  });
});

describe("facts_brain_phase3_role_weights_expand migration", () => {
  const sql = readFileSync(
    join(
      process.cwd(),
      "supabase/migrations/20260916000000_facts_brain_phase3_role_weights_expand.sql",
    ),
    "utf8",
  );

  it("expands card_strategy_weights without creating card_roles", () => {
    expect(sql).toContain("INSERT INTO card_strategy_weights");
    expect(sql).toContain("Board Breaker");
    expect(sql).toContain("Endboard");
    expect(sql).toContain("Lock");
    expect(sql).toContain("Accesscode Talker");
    expect(sql).not.toContain("CREATE TABLE");
    expect(sql).not.toMatch(/\bcard_roles\b/);
  });
});
