"use client";

import {
  createContext,
  startTransition,
  use,
  useActionState,
  useEffect,
  useRef,
  type ReactNode,
} from "react";

import type { ActionResult } from "@/lib/types";

type FormAction = (state: ActionResult, formData: FormData) => Promise<ActionResult>;

const PendingContext = createContext(false);

type ActionFormProps = {
  action: FormAction;
  children: ReactNode;
  className?: string;
  /** Clear the inputs after a successful submit. Default: true. */
  resetOnSuccess?: boolean;
  /** Ask before submitting, e.g. for deletes. */
  confirmMessage?: string;
};

/**
 * Submits a Server Action without a full page redirect. Buttons show a pending
 * state immediately, inputs are kept when validation fails, and the result
 * message appears inline next to the form.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = true,
  confirmMessage,
}: ActionFormProps) {
  const [state, formAction, pending] = useActionState(action, null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok && resetOnSuccess) formRef.current?.reset();
  }, [state, resetOnSuccess]);

  return (
    <form
      ref={formRef}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        if (confirmMessage && !window.confirm(confirmMessage)) return;
        // Include the clicked button's name/value (e.g. Accept vs Decline).
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const formData = new FormData(event.currentTarget, submitter);
        startTransition(() => formAction(formData));
      }}
    >
      <PendingContext value={pending}>{children}</PendingContext>
      <FormResult state={state} />
    </form>
  );
}

function FormResult({ state }: { state: ActionResult }) {
  if (!state?.message) return null;
  return (
    <p
      role={state.ok ? "status" : "alert"}
      className={`basis-full text-sm ${state.ok ? "text-emerald-300" : "text-red-300"}`}
    >
      {state.message}
    </p>
  );
}

type SubmitButtonProps = {
  children: ReactNode;
  pendingText?: string;
  className?: string;
  name?: string;
  value?: string;
};

export function SubmitButton({
  children,
  pendingText,
  className = "btn-primary",
  name,
  value,
}: SubmitButtonProps) {
  const pending = use(PendingContext);
  return (
    <button className={className} type="submit" disabled={pending} name={name} value={value}>
      {pending ? (pendingText ?? "Saving…") : children}
    </button>
  );
}
