"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { usePathname } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { X } from "lucide-react";
import { submitHelpFeedback } from "@/app/help/actions";
import { useDeck } from "@/context/deck-context";
import { readLastClientError } from "@/lib/diagnostics";
import { HELP_ANSWERS } from "@/lib/help/feedback";
import {
  HELP_CATEGORIES,
  HELP_INITIAL_STATE,
  HELP_MESSAGE_MAX,
  SCREENSHOT_MAX_BYTES,
  screenshotErrorMessage,
  validateHelpReportFields,
  type HelpCategoryValue,
  type HelpFormState,
} from "@/lib/help/option-b";
import { cn } from "@/lib/utils";

const ACCEPTED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const GLASS_PANEL =
  "rounded-2xl border border-white/20 bg-white/10 text-white shadow-2xl backdrop-blur-xl";

const fieldClass =
  "min-h-11 w-full rounded-lg border border-white/20 bg-white/5 px-3 font-open-sans text-[15px] leading-6 text-white placeholder:text-white/50 focus:border-white/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60";

const labelClass =
  "font-heading text-[12px] font-semibold uppercase tracking-wider text-white/90";

const tabTriggerClass =
  "inline-flex min-h-9 items-center justify-center rounded-lg px-3 font-heading text-[12px] font-semibold uppercase tracking-wider text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 data-[state=active]:bg-white/15 data-[state=active]:text-white";

const primaryButtonClass =
  "inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-white/25 bg-white/15 px-4 font-heading text-[12px] font-semibold uppercase tracking-wider text-white transition-colors hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 disabled:cursor-not-allowed disabled:opacity-50";

/**
 * Help hub opened from the avatar menu.
 * Option B submit on production v1 frosted chrome (not editorial/Workshop steel).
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
  pathname?: string;
  deckName?: string | null;
  deckCardCount?: number | null;
  deckFormat?: string | null;
  returnFocusRef?: RefObject<HTMLElement | null>;
}): ReactNode {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm" />
        <DialogPrimitive.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-[81] flex max-h-[min(90vh,760px)] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col font-open-sans outline-none",
            GLASS_PANEL,
          )}
          style={{
            WebkitBackdropFilter: "blur(12px) saturate(160%)",
            backdropFilter: "blur(12px) saturate(160%)",
          }}
          onCloseAutoFocus={(event) => {
            if (!returnFocusRef?.current) return;
            event.preventDefault();
            returnFocusRef.current.focus();
          }}
        >
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-white/15 px-6 py-4">
            <div className="min-w-0">
              <DialogPrimitive.Title className="font-heading text-[15px] font-semibold uppercase tracking-wider text-white">
                Help
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1 font-open-sans text-sm text-white/70">
                Answers, or a report if something is wrong
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/20 bg-white/5 text-white/80 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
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
    <TabsPrimitive.Root defaultValue="answers" className="flex min-h-0 flex-1 flex-col">
      <TabsPrimitive.List className="mb-0 flex shrink-0 gap-2 border-b border-white/15 px-6 py-3">
        <TabsPrimitive.Trigger value="answers" className={tabTriggerClass}>
          Answers
        </TabsPrimitive.Trigger>
        <TabsPrimitive.Trigger value="report" className={tabTriggerClass}>
          Report
        </TabsPrimitive.Trigger>
      </TabsPrimitive.List>
      <TabsPrimitive.Content value="answers" className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <HelpAnswers />
      </TabsPrimitive.Content>
      <TabsPrimitive.Content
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
      </TabsPrimitive.Content>
    </TabsPrimitive.Root>
  );
}

function HelpAnswers(): ReactNode {
  return (
    <div className="overflow-hidden rounded-xl border border-white/15 bg-white/5">
      {HELP_ANSWERS.map((answer) => (
        <details key={answer.id} className="border-b border-white/10 last:border-b-0">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 font-heading text-[12px] font-semibold uppercase tracking-wider text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cyan-400">
            {answer.title}
          </summary>
          <p className="px-3 pb-4 font-open-sans text-[15px] leading-6 text-white/85">{answer.body}</p>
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
  const fileRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<HelpCategoryValue | "">("");
  const [message, setMessage] = useState("");
  const [state, setState] = useState<HelpFormState>(HELP_INITIAL_STATE);
  const [pending, setPending] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const remaining = HELP_MESSAGE_MAX - message.length;
  const problems = problemList(state, fileError);

  useEffect(() => {
    if (problems.length > 0) summaryRef.current?.focus();
  }, [problems.length, state.error, state.fieldErrors?.category, state.fieldErrors?.message]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fieldErrors = validateHelpReportFields({ category, message });
    if (fieldErrors || fileError) {
      setState({ success: false, fieldErrors: fieldErrors ?? undefined });
      return;
    }
    setPending(true);
    try {
      const formData = new FormData(event.currentTarget);
      formData.set("category", category);
      formData.set("message", message);
      formData.set("pathname", pathname);
      formData.set("deckTitle", deckName ?? "");
      formData.set("deckCardCount", deckCardCount == null ? "" : String(deckCardCount));
      formData.set("deckFormat", deckFormat ?? "");
      formData.set("lastClientError", readLastClientError() ?? "");
      formData.set(
        "viewport",
        typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : "",
      );
      formData.set(
        "userAgent",
        typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 300) : "",
      );
      const result = await submitHelpFeedback(HELP_INITIAL_STATE, formData);
      setState(result);
    } catch {
      setState({ success: false, error: "Feedback could not be sent. Try again." });
    } finally {
      setPending(false);
    }
  }

  if (state.success) {
    return (
      <div role="status" className="flex flex-col gap-3">
        <p className="font-heading text-[13px] font-semibold uppercase tracking-wider text-white">
          Feedback sent
        </p>
        <p className="font-open-sans text-[15px] leading-6 text-white/85">
          Thanks — a GitHub issue was opened and the team was notified by email.
        </p>
        {state.issueUrl ? (
          <a
            href={state.issueUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-open-sans text-[15px] text-cyan-300 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
          >
            View the issue
          </a>
        ) : null}
        {state.error ? (
          <p className="font-open-sans text-[15px] leading-6 text-rose-200">{state.error}</p>
        ) : null}
      </div>
    );
  }

  return (
    <form className="flex flex-col gap-5" noValidate onSubmit={(event) => void onSubmit(event)}>
      {problems.length > 0 ? (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="alert"
          className="rounded-lg border border-rose-400/50 bg-rose-950/40 px-3 py-3 outline-none"
        >
          <p className="font-heading text-[12px] font-semibold uppercase tracking-wider text-rose-200">
            There is a problem
          </p>
          <ul className="mt-2 list-disc pl-5 font-open-sans text-[15px] leading-6 text-rose-100">
            {problems.map((problem) => (
              <li key={problem.href}>
                <a
                  className="underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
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
        <legend className={labelClass}>Category</legend>
        <div className="flex flex-col gap-2">
          {HELP_CATEGORIES.map((entry) => (
            <label
              key={entry.value}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-white/15 bg-white/5 px-3 font-open-sans text-[15px] text-white has-[:focus-visible]:border-cyan-400/60"
            >
              <input
                type="radio"
                name="category"
                value={entry.value}
                checked={category === entry.value}
                onChange={() => setCategory(entry.value)}
                required
                className="h-4 w-4 accent-cyan-400"
              />
              {entry.label}
            </label>
          ))}
        </div>
        {state.fieldErrors?.category ? (
          <p id="help-category-error" className="font-open-sans text-[15px] leading-6 text-rose-200">
            {state.fieldErrors.category}
          </p>
        ) : null}
      </fieldset>

      <div className="flex flex-col gap-2">
        <label htmlFor="help-message" className={labelClass}>
          What happened
        </label>
        <textarea
          id="help-message"
          name="message"
          required
          maxLength={HELP_MESSAGE_MAX}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          aria-invalid={state.fieldErrors?.message ? true : undefined}
          aria-describedby="help-message-hint"
          className={cn(fieldClass, "min-h-32 py-2")}
        />
        <p id="help-message-hint" className="font-open-sans text-[12px] text-white/55">
          {remaining} characters left
        </p>
        {state.fieldErrors?.message ? (
          <p className="font-open-sans text-[15px] leading-6 text-rose-200">{state.fieldErrors.message}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="help-screenshot" className={labelClass}>
          Screenshot, optional
        </label>
        <p id="help-screenshot-hint" className="font-open-sans text-[15px] leading-6 text-white/80">
          PNG, JPEG, or WebP. Smaller than 2 MB. Helps tell the story of the bug.
        </p>
        <input
          ref={fileRef}
          id="help-screenshot"
          name="screenshot"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          aria-describedby="help-screenshot-hint"
          aria-invalid={fileError || state.fieldErrors?.screenshot ? true : undefined}
          className={cn(
            fieldClass,
            "py-2 file:mr-3 file:rounded-md file:border-0 file:bg-white/15 file:px-3 file:py-1.5 file:font-heading file:text-[11px] file:font-semibold file:uppercase file:tracking-wider file:text-white",
          )}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) {
              setFileName(null);
              setFileError(null);
              return;
            }
            if (file.size === 0) setFileError(screenshotErrorMessage("empty"));
            else if (file.size > SCREENSHOT_MAX_BYTES) setFileError(screenshotErrorMessage("too-big"));
            else if (!ACCEPTED_TYPES.has(file.type)) setFileError(screenshotErrorMessage("type"));
            else setFileError(null);
            setFileName(file.name);
          }}
        />
        {fileName ? (
          <div className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-white/15 bg-white/5 px-3">
            <p className="truncate font-open-sans text-[15px] text-white/90">{fileName}</p>
            <button
              type="button"
              className="min-h-11 shrink-0 font-heading text-[11px] font-semibold uppercase tracking-wider text-white/80 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
              onClick={() => {
                if (fileRef.current) fileRef.current.value = "";
                setFileName(null);
                setFileError(null);
              }}
            >
              Remove
            </button>
          </div>
        ) : null}
        {fileError || state.fieldErrors?.screenshot ? (
          <p className="font-open-sans text-[15px] leading-6 text-rose-200">
            {fileError ?? state.fieldErrors?.screenshot}
          </p>
        ) : null}
      </div>

      <button type="submit" className={primaryButtonClass} disabled={pending}>
        {pending ? "Sending" : "Submit Feedback"}
      </button>
      <p className="font-open-sans text-[12px] text-white/55">
        Creates a GitHub issue and emails the team. Diagnostics are attached automatically.
      </p>
    </form>
  );
}

function problemList(
  state: HelpFormState,
  fileError: string | null,
): { href: string; label: string }[] {
  const problems: { href: string; label: string }[] = [];
  if (state.error) problems.push({ href: "#help-message", label: state.error });
  if (state.fieldErrors?.category) {
    problems.push({ href: "#help-category", label: state.fieldErrors.category });
  }
  if (state.fieldErrors?.message) {
    problems.push({ href: "#help-message", label: state.fieldErrors.message });
  }
  const screenshot = fileError ?? state.fieldErrors?.screenshot;
  if (screenshot) problems.push({ href: "#help-screenshot", label: screenshot });
  return problems;
}
