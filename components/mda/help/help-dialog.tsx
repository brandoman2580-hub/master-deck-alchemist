"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { usePathname } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import {
  EditorialTabs,
  EditorialTabsContent,
  EditorialTabsList,
  EditorialTabsTrigger,
  editorialButtonClass,
} from "@/app/deck-archives/editorial-ui";
import { useDeck } from "@/context/deck-context";
import { collectDiagnostics, type DiagnosticContext } from "@/lib/diagnostics";
import { HELP_ANSWERS } from "@/lib/help/feedback";
import {
  HELP_CATEGORIES,
  HELP_MESSAGE_MAX,
  HELP_SUPPORT_EMAIL,
  buildDiagnosticsCopyText,
  buildGitHubIssueUrl,
  buildMailtoUrl,
  isHelpCategory,
  validateHelpReportFields,
  type HelpCategoryValue,
  type HelpFieldErrors,
} from "@/lib/help/option-b";
import { cn } from "@/lib/utils";

const fieldClass =
  "min-h-11 w-full border border-[#28303b] bg-[#0c0e12] px-3 text-[15px] leading-6 text-[#e2e8f0] placeholder:text-[#8a96a6] focus:border-[#bfe5f3] focus:outline-none focus-visible:border-[#bfe5f3]";

/**
 * Help hub opened from the avatar menu.
 * Option B: GitHub Issues + mailto + Copy Diagnostics (zero Supabase storage).
 */
export function HelpDialog({
  open,
  onOpenChange,
  pathname,
  deckName = null,
  deckCardCount = null,
  deckFormat = null,
  returnFocusRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When set, the dialog does not read the live deck. Stories pass this. */
  pathname?: string;
  deckName?: string | null;
  deckCardCount?: number | null;
  deckFormat?: string | null;
  /** Avatar trigger. The menu item that opens Help unmounts, so focus returns here. */
  returnFocusRef?: RefObject<HTMLElement | null>;
}): ReactNode {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[80] bg-[rgba(12,14,18,0.88)]" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-[81] flex max-h-[min(90vh,760px)] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col border border-[#28303b] bg-[#14181f] font-geist text-[#e2e8f0] outline-none"
          onCloseAutoFocus={(event) => {
            if (!returnFocusRef?.current) return;
            event.preventDefault();
            returnFocusRef.current.focus();
          }}
        >
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[#28303b] px-6 py-4">
            <div className="min-w-0">
              <DialogPrimitive.Title className="font-orbitron text-[13px] font-semibold uppercase tracking-wider text-white">
                Help
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1 font-orbitron text-[12px] uppercase tracking-wider text-[#8a96a6]">
                Answers, or a report if something is wrong
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              className="flex h-11 w-11 shrink-0 items-center justify-center border border-[#28303b] bg-[#14181f] text-[#e2e8f0] hover:bg-[#e2e8f0] hover:text-[#14181f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#bfe5f3]"
              aria-label="Close help"
            >
              <X aria-hidden className="h-4 w-4" strokeWidth={2} />
            </DialogPrimitive.Close>
          </div>
          {pathname !== undefined ? (
            <HelpDialogBody
              pathname={pathname}
              deckName={deckName}
              deckCardCount={deckCardCount}
              deckFormat={deckFormat}
            />
          ) : (
            <ConnectedHelpDialogBody />
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function ConnectedHelpDialogBody(): ReactNode {
  const pathname = usePathname() ?? "";
  const { currentDeck } = useDeck();
  const cardCount =
    (currentDeck?.mainDeck?.length ?? 0) +
    (currentDeck?.extraDeck?.length ?? 0) +
    (currentDeck?.sideDeck?.length ?? 0);
  return (
    <HelpDialogBody
      pathname={pathname}
      deckName={currentDeck?.name ?? null}
      deckCardCount={currentDeck?.id ? cardCount : null}
      deckFormat={currentDeck?.deckFormat ?? null}
    />
  );
}

function HelpDialogBody({
  pathname,
  deckName,
  deckCardCount,
  deckFormat,
}: {
  pathname: string;
  deckName: string | null;
  deckCardCount: number | null;
  deckFormat: string | null;
}): ReactNode {
  return (
    <EditorialTabs defaultValue="answers" className="flex min-h-0 flex-1 flex-col">
      <EditorialTabsList className="mb-0 shrink-0 gap-2 border-b border-[#28303b] px-6 py-3">
        <EditorialTabsTrigger value="answers">Answers</EditorialTabsTrigger>
        <EditorialTabsTrigger value="report">Report</EditorialTabsTrigger>
      </EditorialTabsList>
      <EditorialTabsContent value="answers" className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <HelpAnswers />
      </EditorialTabsContent>
      <EditorialTabsContent
        value="report"
        forceMount
        className="min-h-0 flex-1 overflow-y-auto px-6 py-4 data-[state=inactive]:hidden"
      >
        <HelpReportForm
          pathname={pathname}
          deckName={deckName}
          deckCardCount={deckCardCount}
          deckFormat={deckFormat}
        />
      </EditorialTabsContent>
    </EditorialTabs>
  );
}

function HelpAnswers(): ReactNode {
  return (
    <div className="border border-[#28303b]">
      {HELP_ANSWERS.map((answer) => (
        <details key={answer.id} className="border-b border-[#28303b] last:border-b-0">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 font-orbitron text-[12px] font-semibold uppercase tracking-wider text-[#e2e8f0] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#bfe5f3]">
            {answer.title}
          </summary>
          <p className="px-3 pb-4 text-[15px] leading-6 text-[#e2e8f0]">{answer.body}</p>
        </details>
      ))}
    </div>
  );
}

function HelpReportForm({
  pathname,
  deckName,
  deckCardCount,
  deckFormat,
}: {
  pathname: string;
  deckName: string | null;
  deckCardCount: number | null;
  deckFormat: string | null;
}): ReactNode {
  const summaryRef = useRef<HTMLDivElement>(null);
  const [category, setCategory] = useState<HelpCategoryValue | "">("");
  const [message, setMessage] = useState("");
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<HelpFieldErrors | undefined>();
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const remaining = HELP_MESSAGE_MAX - message.length;
  const problems = problemList(fieldErrors);

  useEffect(() => {
    if (problems.length > 0) summaryRef.current?.focus();
  }, [problems.length, fieldErrors?.category, fieldErrors?.message]);

  function diagnosticsSnapshot(): DiagnosticContext {
    return collectDiagnostics({
      pathname,
      deckTitle: deckName,
      deckCardCount,
      deckFormat,
    });
  }

  function validatedDraft() {
    const errors = validateHelpReportFields({ category, message });
    if (errors) {
      setFieldErrors(errors);
      return null;
    }
    if (!isHelpCategory(category)) {
      setFieldErrors({ category: "Select a category." });
      return null;
    }
    setFieldErrors(undefined);
    return {
      category,
      message,
      includeDiagnostics,
      diagnostics: diagnosticsSnapshot(),
    };
  }

  function openGitHub(event: FormEvent) {
    event.preventDefault();
    const draft = validatedDraft();
    if (!draft) return;
    const url = buildGitHubIssueUrl(draft);
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function openMailto(event: FormEvent) {
    event.preventDefault();
    const draft = validatedDraft();
    if (!draft) return;
    window.location.href = buildMailtoUrl(draft);
  }

  async function copyDiagnostics() {
    const text = buildDiagnosticsCopyText(
      isHelpCategory(category) ? category : null,
      message,
      diagnosticsSnapshot(),
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  return (
    <form className="flex flex-col gap-5" noValidate onSubmit={openGitHub}>
      {problems.length > 0 ? (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="alert"
          className="border border-[#8f2d2d] bg-[#0c0e12] px-3 py-3 outline-none"
        >
          <p className="font-orbitron text-[12px] font-semibold uppercase tracking-wider text-[#f0c4c4]">
            There is a problem
          </p>
          <ul className="mt-2 list-disc pl-5 text-[15px] leading-6 text-[#f0c4c4]">
            {problems.map((problem) => (
              <li key={problem.href}>
                <a
                  className="underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#bfe5f3]"
                  href={problem.href}
                >
                  {problem.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <fieldset className="flex flex-col gap-2" id="help-category" tabIndex={-1}>
        <legend className="font-orbitron text-[12px] font-semibold uppercase tracking-wider text-[#e2e8f0]">
          Category
        </legend>
        <div className="flex flex-col gap-2">
          {HELP_CATEGORIES.map((entry) => (
            <label
              key={entry.value}
              className="flex min-h-11 cursor-pointer items-center gap-3 border border-[#28303b] px-3 text-[15px] text-[#e2e8f0] has-[:focus-visible]:border-[#bfe5f3]"
            >
              <input
                type="radio"
                name="category"
                value={entry.value}
                checked={category === entry.value}
                onChange={() => setCategory(entry.value)}
                required
                className="h-4 w-4 accent-[#bfe5f3]"
              />
              {entry.label}
            </label>
          ))}
        </div>
        {fieldErrors?.category ? (
          <p id="help-category-error" className="text-[15px] leading-6 text-[#f0c4c4]">
            {fieldErrors.category}
          </p>
        ) : null}
      </fieldset>

      <div className="flex flex-col gap-2">
        <label
          htmlFor="help-message"
          className="font-orbitron text-[12px] font-semibold uppercase tracking-wider text-[#e2e8f0]"
        >
          What happened
        </label>
        <textarea
          id="help-message"
          name="message"
          required
          maxLength={HELP_MESSAGE_MAX}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          aria-invalid={fieldErrors?.message ? true : undefined}
          aria-describedby="help-message-hint"
          className={cn(fieldClass, "min-h-32 py-2")}
        />
        <p id="help-message-hint" className="text-[12px] uppercase tracking-wider text-[#8a96a6]">
          {remaining} characters left
        </p>
        {fieldErrors?.message ? (
          <p className="text-[15px] leading-6 text-[#f0c4c4]">{fieldErrors.message}</p>
        ) : null}
      </div>

      <label className="flex min-h-11 cursor-pointer items-start gap-3 border border-[#28303b] px-3 py-2 text-[15px] leading-6 text-[#e2e8f0] has-[:focus-visible]:border-[#bfe5f3]">
        <input
          type="checkbox"
          name="includeDiagnostics"
          checked={includeDiagnostics}
          onChange={(event) => setIncludeDiagnostics(event.target.checked)}
          className="mt-1 h-4 w-4 accent-[#bfe5f3]"
        />
        <span>
          Include diagnostics
          <span className="mt-1 block text-[15px] leading-6 text-[#8a96a6]">
            Route, app version, deck title/count, viewport, and last client error if one was
            captured. No deck contents are sent.
          </span>
        </span>
      </label>

      <div className="flex flex-col gap-3">
        <button type="submit" className={editorialButtonClass}>
          Open GitHub Issue
        </button>
        <button
          type="button"
          className={editorialButtonClass}
          onClick={(event) => openMailto(event)}
        >
          Send via Email
        </button>
        <button
          type="button"
          className="min-h-11 border border-[#28303b] bg-transparent px-4 font-orbitron text-[12px] font-semibold uppercase tracking-wider text-[#e2e8f0] hover:bg-[#e2e8f0] hover:text-[#14181f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#bfe5f3]"
          onClick={() => {
            void copyDiagnostics();
          }}
        >
          Copy Diagnostics
        </button>
        {copyStatus === "copied" ? (
          <p role="status" className="text-[15px] leading-6 text-[#bfe5f3]">
            Diagnostics copied. Paste into GitHub or email if the link was truncated.
          </p>
        ) : null}
        {copyStatus === "failed" ? (
          <p role="alert" className="text-[15px] leading-6 text-[#f0c4c4]">
            Could not copy diagnostics. Select the text manually or use Open GitHub Issue.
          </p>
        ) : null}
        <p className="text-[12px] uppercase tracking-wider text-[#8a96a6]">
          Email goes to {HELP_SUPPORT_EMAIL}. Nothing is stored in the app database.
        </p>
      </div>
    </form>
  );
}

function problemList(
  fieldErrors: HelpFieldErrors | undefined,
): { href: string; label: string }[] {
  const problems: { href: string; label: string }[] = [];
  if (fieldErrors?.category) problems.push({ href: "#help-category", label: fieldErrors.category });
  if (fieldErrors?.message) problems.push({ href: "#help-message", label: fieldErrors.message });
  return problems;
}
