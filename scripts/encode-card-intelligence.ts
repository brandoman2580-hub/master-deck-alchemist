/**
 * Populate / refresh public.card_intelligence bitmasks.
 *
 * Priority: curated card_strategy_weights win, then heuristic text roles.
 * Safe to re-run (upserts). Requires SUPABASE_SERVICE_ROLE_KEY.
 *
 *   npx tsx scripts/encode-card-intelligence.ts
 *   npx tsx scripts/encode-card-intelligence.ts --limit=500
 */

import { createClient } from "@supabase/supabase-js";
import {
  LockFlags,
  RoleFlags,
  encodeLocks,
  encodeRoles,
  type LockFlagName,
  type RoleFlagName,
} from "../lib/bitmask-decoder";
import {
  detectHeuristicRoleSlugs,
  type HeuristicRoleSlug,
} from "../lib/engine/card-role-heuristics";

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const limitArg = process.argv.find((a) => a.startsWith("--limit="));
const pageLimit = limitArg ? Number(limitArg.split("=")[1]) : Infinity;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type WeightRow = {
  card_id: string;
  role: string;
  synergy_weight: number;
  is_boss: boolean;
};

type CardRow = {
  id: number;
  name: string;
  type: string;
  desc: string | null;
  atk: number | null;
  attribute: string | null;
};

function roleTagToFlags(role: string): {
  roles: RoleFlagName[];
  locks: LockFlagName[];
} {
  switch (role) {
    case "Starter":
      return { roles: ["STARTER"], locks: [] };
    case "Extender":
      return { roles: ["EXTENDER"], locks: [] };
    case "Hand Trap":
      return { roles: ["HAND_TRAP"], locks: [] };
    case "Board Breaker":
      return { roles: ["BOARD_BREAKER"], locks: [] };
    case "Endboard":
    case "Chokepoint":
    case "Bait":
      return { roles: ["ENGINE_REQUIREMENT"], locks: [] };
    case "Lock":
      return { roles: ["DEFENSIVE_TRAP"], locks: ["DARK_LOCK"] };
    default:
      return { roles: [], locks: [] };
  }
}

function heuristicToFlags(slugs: HeuristicRoleSlug[]): {
  roles: RoleFlagName[];
  locks: LockFlagName[];
} {
  const roles: RoleFlagName[] = [];
  const locks: LockFlagName[] = [];
  for (const slug of slugs) {
    switch (slug) {
      case "starter":
        roles.push("STARTER");
        break;
      case "extender":
        roles.push("EXTENDER");
        break;
      case "hand_trap":
        roles.push("HAND_TRAP");
        break;
      case "board_breaker":
        roles.push("BOARD_BREAKER");
        break;
      case "endboard":
        roles.push("ENGINE_REQUIREMENT");
        break;
      case "lock":
        roles.push("DEFENSIVE_TRAP");
        locks.push("DARK_LOCK");
        break;
      default:
        break;
    }
  }
  return { roles: [...new Set(roles)], locks: [...new Set(locks)] };
}

function detectLockHints(card: CardRow): LockFlagName[] {
  const locks: LockFlagName[] = [];
  const desc = (card.desc || "").toLowerCase();
  const type = (card.type || "").toLowerCase();
  if ((card.attribute || "").toUpperCase() === "DARK" && desc.includes("only")) {
    locks.push("DARK_LOCK");
  }
  if (desc.includes("extra deck") && desc.includes("cannot")) {
    locks.push("EXTRA_DECK_LOCK");
  }
  if (type.includes("link") && desc.includes("link")) {
    locks.push("LINK_LOCK");
  }
  if (desc.includes("normal summon") && desc.includes("only")) {
    locks.push("NORMAL_SUMMON_RELIANT");
  }
  if (
    (desc.includes("gy") || desc.includes("graveyard")) &&
    (desc.includes("if this card is in") || desc.includes("from your gy"))
  ) {
    locks.push("GY_RELIANT");
  }
  return [...new Set(locks)];
}

async function loadWeightsByCard(): Promise<
  Map<string, { roles: RoleFlagName[]; locks: LockFlagName[]; utility: number }>
> {
  const map = new Map<
    string,
    { roles: RoleFlagName[]; locks: LockFlagName[]; utility: number }
  >();
  const { data, error } = await supabase
    .from("card_strategy_weights")
    .select("card_id, role, synergy_weight, is_boss")
    .limit(5000);
  if (error) throw error;
  for (const row of (data ?? []) as WeightRow[]) {
    const key = String(row.card_id);
    const mapped = roleTagToFlags(row.role);
    const prev = map.get(key) ?? { roles: [], locks: [], utility: 0 };
    const utility = Math.max(
      prev.utility,
      Math.round(Number(row.synergy_weight) * 100) + (row.is_boss ? 10 : 0),
    );
    map.set(key, {
      roles: [...new Set([...prev.roles, ...mapped.roles])],
      locks: [...new Set([...prev.locks, ...mapped.locks])],
      utility: Math.min(100, utility),
    });
  }
  return map;
}

async function main() {
  const weights = await loadWeightsByCard();
  console.log(`Loaded curated weights for ${weights.size} cards`);

  const pageSize = 500;
  let offset = 0;
  let upserted = 0;
  let scanned = 0;

  while (scanned < pageLimit) {
    const take = Math.min(pageSize, pageLimit - scanned);
    const { data, error } = await supabase
      .from("cards")
      .select("id, name, type, desc, atk, attribute")
      .range(offset, offset + take - 1)
      .order("id", { ascending: true });
    if (error) throw error;
    const rows = (data ?? []) as CardRow[];
    if (rows.length === 0) break;

    const payload = rows.map((card) => {
      const curated = weights.get(String(card.id));
      const heuristic = heuristicToFlags(detectHeuristicRoleSlugs(card));
      const hintLocks = detectLockHints(card);

      const roles = curated?.roles?.length
        ? curated.roles
        : heuristic.roles;
      const locks = [
        ...new Set([
          ...(curated?.locks ?? []),
          ...(curated?.roles?.length ? [] : heuristic.locks),
          ...hintLocks,
        ]),
      ] as LockFlagName[];

      let utility = curated?.utility ?? 0;
      if (!curated) {
        utility = Math.min(
          80,
          roles.includes("STARTER")
            ? 55
            : roles.includes("HAND_TRAP") || roles.includes("BOARD_BREAKER")
              ? 50
              : roles.length
                ? 35
                : 0,
        );
      }

      return {
        card_id: card.id,
        role_bitmask: encodeRoles(roles) || 0,
        lock_bitmask: encodeLocks(locks) || 0,
        utility_score: utility > 0 ? utility : null,
        updated_at: new Date().toISOString(),
      };
    });

    // Skip pure-zero rows to keep the table lean; still write curated zeros? skip.
    const nonEmpty = payload.filter(
      (p) =>
        p.role_bitmask !== 0 ||
        p.lock_bitmask !== 0 ||
        (p.utility_score != null && p.utility_score > 0),
    );

    if (nonEmpty.length > 0) {
      const { error: upsertError } = await supabase
        .from("card_intelligence")
        .upsert(nonEmpty, { onConflict: "card_id" });
      if (upsertError) throw upsertError;
      upserted += nonEmpty.length;
    }

    scanned += rows.length;
    offset += rows.length;
    console.log(
      `scanned=${scanned} upserted=${upserted} (batch ${rows.length}, wrote ${nonEmpty.length})`,
    );
    if (rows.length < take) break;
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        scanned,
        upserted,
        roleFlagSample: {
          STARTER: RoleFlags.STARTER,
          HAND_TRAP: RoleFlags.HAND_TRAP,
          DARK_LOCK: LockFlags.DARK_LOCK,
        },
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
