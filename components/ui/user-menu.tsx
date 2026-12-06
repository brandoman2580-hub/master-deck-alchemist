"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { HelpCircle, LogOut } from "lucide-react";
import { useUserStore } from "@/store/useUserStore";
import { createClient } from "@/utils/supabase/client";
import { HelpDialog } from "@/components/mda/help/help-dialog";
import { cn } from "@/lib/utils";
import { clearSignedInDeckState } from "@/lib/deck/clear-signed-in-deck-state";

const supabase = createClient();

function getInitials(
  user: { user_metadata?: { name?: string }; email?: string } | null,
): string {
  if (!user) return "U";
  const name = user.user_metadata?.name as string | undefined;
  if (name) {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase();
  }
  if (user.email) return user.email[0].toUpperCase();
  return "U";
}

const menuItemClass =
  "flex w-full items-center gap-2 px-3 py-2.5 text-left font-open-sans text-sm font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cyan-400";

/**
 * Avatar menu — production v1 frosted dark dropdown (navbar chrome).
 * Help opens the Option B dialog; Logout clears signed-in deck state.
 */
export function UserMenu(): ReactNode {
  const user = useUserStore((state) => state.user);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [dropdownPosition, setDropdownPosition] = useState({
    top: 0,
    right: 0,
  });
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;

    const updatePosition = (): void => {
      if (dropdownOpen && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        setDropdownPosition({
          top: rect.bottom + 8,
          right: window.innerWidth - rect.right,
        });
      }
    };

    if (dropdownOpen) {
      updatePosition();
      window.addEventListener("scroll", updatePosition, true);
      window.addEventListener("resize", updatePosition);
    }

    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [dropdownOpen, mounted]);

  useEffect(() => {
    function handleClick(e: MouseEvent): void {
      const target = e.target as Node;
      if (
        menuRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setDropdownOpen(false);
    }

    function handleKeyDown(e: KeyboardEvent): void {
      if (e.key !== "Escape") return;
      setDropdownOpen(false);
      triggerRef.current?.focus();
    }

    if (!dropdownOpen) return;

    const timeoutId = setTimeout(() => {
      document.addEventListener("mousedown", handleClick);
      document.addEventListener("keydown", handleKeyDown);
    }, 0);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [dropdownOpen]);

  const handleLogout = async (): Promise<void> => {
    await supabase.auth.signOut();
    clearSignedInDeckState();
    setDropdownOpen(false);
    globalThis.location.reload();
  };

  if (!user) return null;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        className={cn(
          "flex h-10 w-10 items-center justify-center rounded-lg border border-white/20 bg-white/10 font-heading text-sm font-bold text-white transition-colors",
          "hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400",
          dropdownOpen && "bg-white/15",
        )}
        aria-label="User menu"
        aria-expanded={dropdownOpen}
        aria-haspopup="menu"
        onClick={() => setDropdownOpen((v) => !v)}
      >
        {getInitials(user)}
      </button>
      {mounted &&
        dropdownOpen &&
        createPortal(
          <div
            ref={menuRef}
            data-mda-user-menu
            role="menu"
            aria-label="User menu"
            className="pointer-events-auto fixed z-[1000] w-48"
            style={{
              top: `${dropdownPosition.top}px`,
              right: `${dropdownPosition.right}px`,
            }}
          >
            <div
              className="rounded-xl border border-white/20 bg-white/10 py-2 shadow-lg backdrop-blur-xl"
              style={{
                WebkitBackdropFilter: "blur(12px) saturate(160%)",
                backdropFilter: "blur(12px) saturate(160%)",
              }}
              data-mda-glass-popover
              data-mda-glass-surface
            >
              {user.email ? (
                <p className="truncate px-3 py-2 font-open-sans text-xs text-white/60">
                  {user.email}
                </p>
              ) : null}
              <button
                type="button"
                role="menuitem"
                className={menuItemClass}
                onClick={() => {
                  setDropdownOpen(false);
                  setHelpOpen(true);
                }}
              >
                <HelpCircle className="h-4 w-4 shrink-0" aria-hidden />
                Help
              </button>
              <button
                type="button"
                role="menuitem"
                className={menuItemClass}
                onClick={() => {
                  void handleLogout();
                }}
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden />
                Logout
              </button>
            </div>
          </div>,
          document.body,
        )}
      <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} returnFocusRef={triggerRef} />
    </div>
  );
}
