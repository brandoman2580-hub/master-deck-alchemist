/**
 * 32-bit role / lock flag helpers for card_intelligence bitmasks.
 * Pure utilities — no I/O. Used by Deck Tester hypergeo lab (PR 4) and Strategist context (PR 5).
 */

/** Role flags stored in `card_intelligence.role_bitmask` (INT4). */
export const RoleFlags = {
  STARTER: 1 << 0,
  ONE_CARD_COMBO: 1 << 1,
  EXTENDER: 1 << 2,
  HAND_TRAP: 1 << 3,
  BOARD_BREAKER: 1 << 4,
  ENGINE_REQUIREMENT: 1 << 5,
  GARNET_BRICK: 1 << 6,
  DEFENSIVE_TRAP: 1 << 7,
} as const;

export type RoleFlagName = keyof typeof RoleFlags;

/** Lock / constraint flags stored in `card_intelligence.lock_bitmask` (INT4). */
export const LockFlags = {
  DARK_LOCK: 1 << 0,
  EXTRA_DECK_LOCK: 1 << 1,
  LINK_LOCK: 1 << 2,
  NORMAL_SUMMON_RELIANT: 1 << 3,
  GY_RELIANT: 1 << 4,
} as const;

export type LockFlagName = keyof typeof LockFlags;

/** Unsigned 32-bit mask for INT4-safe bit ops. */
export function toUint32(mask: number): number {
  return mask >>> 0;
}

export function hasFlag(mask: number, flag: number): boolean {
  return (toUint32(mask) & toUint32(flag)) === toUint32(flag);
}

export function setFlag(mask: number, flag: number): number {
  return toUint32(mask | flag);
}

export function clearFlag(mask: number, flag: number): number {
  return toUint32(mask & ~toUint32(flag));
}

export function encodeRoles(roles: readonly RoleFlagName[]): number {
  let mask = 0;
  for (const name of roles) {
    const bit = RoleFlags[name];
    if (bit !== undefined) mask = setFlag(mask, bit);
  }
  return mask;
}

export function decodeRoles(mask: number): RoleFlagName[] {
  const out: RoleFlagName[] = [];
  for (const name of Object.keys(RoleFlags) as RoleFlagName[]) {
    if (hasFlag(mask, RoleFlags[name])) out.push(name);
  }
  return out;
}

export function encodeLocks(locks: readonly LockFlagName[]): number {
  let mask = 0;
  for (const name of locks) {
    const bit = LockFlags[name];
    if (bit !== undefined) mask = setFlag(mask, bit);
  }
  return mask;
}

export function decodeLocks(mask: number): LockFlagName[] {
  const out: LockFlagName[] = [];
  for (const name of Object.keys(LockFlags) as LockFlagName[]) {
    if (hasFlag(mask, LockFlags[name])) out.push(name);
  }
  return out;
}

/**
 * OR-aggregate role masks across deck copies (one mask per physical copy).
 */
export function aggregateDeckRoles(roleMasks: readonly number[]): number {
  let agg = 0;
  for (const m of roleMasks) agg = setFlag(agg, m);
  return agg;
}

/**
 * Count how many copies in `roleMasks` carry the given role flag.
 */
export function countRoleCopies(
  roleMasks: readonly number[],
  flag: number,
): number {
  let n = 0;
  for (const m of roleMasks) {
    if (hasFlag(m, flag)) n += 1;
  }
  return n;
}

/** Non-engine interaction = Hand Trap ∪ Board Breaker. */
export const INTERACTION_MASK =
  RoleFlags.HAND_TRAP | RoleFlags.BOARD_BREAKER;

export function isInteraction(roleMask: number): boolean {
  return (toUint32(roleMask) & INTERACTION_MASK) !== 0;
}

export function isStarter(roleMask: number): boolean {
  return hasFlag(roleMask, RoleFlags.STARTER);
}

export function isGarnetBrick(roleMask: number): boolean {
  return hasFlag(roleMask, RoleFlags.GARNET_BRICK);
}
