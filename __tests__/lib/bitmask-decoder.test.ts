import {
  LockFlags,
  RoleFlags,
  aggregateDeckRoles,
  clearFlag,
  countRoleCopies,
  decodeLocks,
  decodeRoles,
  encodeLocks,
  encodeRoles,
  hasFlag,
  isInteraction,
  isStarter,
  setFlag,
  toUint32,
} from "@/lib/bitmask-decoder";

describe("bitmask-decoder — RoleFlags", () => {
  it("assigns distinct powers of two for each role", () => {
    const values = Object.values(RoleFlags);
    expect(new Set(values).size).toBe(values.length);
    for (const v of values) {
      expect(v & (v - 1)).toBe(0); // power of two
      expect(v).toBeGreaterThan(0);
    }
  });

  it("round-trips encodeRoles / decodeRoles", () => {
    const roles = ["STARTER", "HAND_TRAP", "GARNET_BRICK"] as const;
    const mask = encodeRoles(roles);
    expect(decodeRoles(mask).sort()).toEqual([...roles].sort());
  });

  it("setFlag / clearFlag / hasFlag compose", () => {
    let mask = 0;
    mask = setFlag(mask, RoleFlags.EXTENDER);
    expect(hasFlag(mask, RoleFlags.EXTENDER)).toBe(true);
    mask = setFlag(mask, RoleFlags.BOARD_BREAKER);
    expect(hasFlag(mask, RoleFlags.BOARD_BREAKER)).toBe(true);
    mask = clearFlag(mask, RoleFlags.EXTENDER);
    expect(hasFlag(mask, RoleFlags.EXTENDER)).toBe(false);
    expect(hasFlag(mask, RoleFlags.BOARD_BREAKER)).toBe(true);
  });
});

describe("bitmask-decoder — LockFlags", () => {
  it("round-trips encodeLocks / decodeLocks", () => {
    const locks = ["DARK_LOCK", "GY_RELIANT"] as const;
    const mask = encodeLocks(locks);
    expect(decodeLocks(mask).sort()).toEqual([...locks].sort());
  });

  it("keeps role and lock namespaces independent", () => {
    const role = encodeRoles(["STARTER"]);
    const lock = encodeLocks(["DARK_LOCK"]);
    expect(role).toBe(LockFlags.DARK_LOCK); // same bit index, different columns
    expect(hasFlag(role, RoleFlags.STARTER)).toBe(true);
    expect(hasFlag(lock, LockFlags.DARK_LOCK)).toBe(true);
  });
});

describe("bitmask-decoder — deck aggregation", () => {
  it("ORs role masks across copies", () => {
    const masks = [
      encodeRoles(["STARTER"]),
      encodeRoles(["HAND_TRAP"]),
      encodeRoles(["STARTER", "EXTENDER"]),
    ];
    const agg = aggregateDeckRoles(masks);
    expect(decodeRoles(agg).sort()).toEqual(
      ["EXTENDER", "HAND_TRAP", "STARTER"].sort(),
    );
  });

  it("counts copies carrying a role flag", () => {
    const masks = [
      encodeRoles(["STARTER"]),
      encodeRoles(["EXTENDER"]),
      encodeRoles(["STARTER", "ONE_CARD_COMBO"]),
    ];
    expect(countRoleCopies(masks, RoleFlags.STARTER)).toBe(2);
    expect(countRoleCopies(masks, RoleFlags.EXTENDER)).toBe(1);
  });

  it("classifies interaction and starter helpers", () => {
    expect(isStarter(encodeRoles(["STARTER"]))).toBe(true);
    expect(isInteraction(encodeRoles(["HAND_TRAP"]))).toBe(true);
    expect(isInteraction(encodeRoles(["BOARD_BREAKER"]))).toBe(true);
    expect(isInteraction(encodeRoles(["STARTER"]))).toBe(false);
  });

  it("normalizes to unsigned 32-bit", () => {
    expect(toUint32(-1)).toBe(0xffffffff);
    expect(toUint32(RoleFlags.STARTER)).toBe(1);
  });
});
