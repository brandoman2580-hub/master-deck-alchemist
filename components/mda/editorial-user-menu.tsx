"use client";

import type { ReactNode } from "react";
import { UserMenu } from "@/components/ui/user-menu";

/**
 * Avatar menu for Archives / legacy Workshop shells.
 * Uses the same production v1 frosted UserMenu as the primary navbar
 * (no separate editorial steel plate).
 */
export function EditorialUserMenu(): ReactNode {
  return <UserMenu />;
}
