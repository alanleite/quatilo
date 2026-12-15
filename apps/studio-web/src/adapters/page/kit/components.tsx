// Copied from Quatilo's design-system components, with English text only.
import { type ReactNode, useId } from "react";
import { Button } from "./elements.tsx";
import { useMessages } from "./messages.ts";

export type FieldControlProps = {
  id: string;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
};

/**
 * INTERNAL: not exported from the package entry. The label/help/error frame that `TextInput`,
 * `Textarea` and `TextareaWithComments` share; the control comes from a render function.
 */
export type FieldProps = {
  label: string;
  help?: string | undefined;
  error?: string | undefined;
  /** Shows the "optional" hint next to the label. */
  optional?: boolean;
  /** Keeps the label for assistive technology only, when a visible title already names it. */
  labelHidden?: boolean;
  /** Receives the props that link the control to its label, help and error. */
  children: (control: FieldControlProps) => ReactNode;
};

/** Label linked to its control, with help text and an error message. */
export const Field = ({
  label,
  help,
  error,
  optional = false,
  labelHidden = false,
  children,
}: FieldProps) => {
  const { t } = useMessages();
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : null, help ? helpId : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="cz-field">
      <label
        className={labelHidden ? "cz-visually-hidden" : "cz-field__label"}
        htmlFor={id}
      >
        {label}
        {optional && !labelHidden ? (
          <span className="cz-field__optional">{t("field.optional")}</span>
        ) : null}
      </label>
      {children({
        id,
        "aria-describedby": describedBy || undefined,
        "aria-invalid": error ? true : undefined,
      })}
      {help ? (
        <p className="cz-field__help" id={helpId}>
          {help}
        </p>
      ) : null}
      {error ? (
        <p className="cz-field__error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
};

/** What every text field takes: plain data and one value callback. */
type TextFieldProps = {
  label: string;
  help?: string;
  error?: string;
  /** Shows the "optional" hint next to the label. */
  optional?: boolean;
  /** Controlled text. Omit to let the field keep its own (starting from `defaultValue`). */
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  name?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  maxLength?: number;
  /** Called with the new text on every change. */
  onChange?: (value: string) => void;
};

export type TextInputProps = TextFieldProps & {
  type?: "text" | "email" | "search" | "url" | "number" | "password";
};

export const TextInput = ({
  label,
  help,
  error,
  optional,
  type = "text",
  onChange,
  ...rest
}: TextInputProps) => (
  <Field label={label} help={help} error={error} optional={optional ?? false}>
    {(control) => (
      <input
        className="cz-input"
        type={type}
        {...control}
        {...rest}
        onChange={(event) => onChange?.(event.target.value)}
      />
    )}
  </Field>
);

export type TextareaProps = TextFieldProps & { rows?: number };

export const Textarea = ({
  label,
  help,
  error,
  optional,
  onChange,
  ...rest
}: TextareaProps) => (
  <Field label={label} help={help} error={error} optional={optional ?? false}>
    {(control) => (
      <textarea
        className="cz-textarea"
        {...control}
        {...rest}
        onChange={(event) => onChange?.(event.target.value)}
      />
    )}
  </Field>
);

export type FeedbackTone = "normal" | "confirmed";

export type FeedbackMessageProps = {
  tone?: FeedbackTone;
  title?: string | undefined;
  text: string;
  /** Marks the message with a lock, for a document that can no longer change. */
  locked?: boolean;
  /** A secondary button under the text. It emits `onClick`; it decides nothing. */
  action?: { label: string; onClick?: () => void };
  /** Quiet lines under the text, in the muted color. */
  notes?: readonly string[];
};

/** The ✦ box used for the AI's message. `confirmed` is the locked, approved look. */
export const FeedbackMessage = ({
  tone = "normal",
  title,
  text,
  locked = false,
  action,
  notes = [],
}: FeedbackMessageProps) => {
  const { t } = useMessages();
  return (
    <div
      className={`cz-feedback${tone === "confirmed" ? " cz-feedback--confirmed" : ""}`}
    >
      <span className="cz-visually-hidden">
        {t(tone === "confirmed" ? "feedback.confirmed" : "feedback.assistant")}
      </span>
      <span className="cz-feedback__mark" aria-hidden="true">
        ✦
      </span>
      <div>
        {title ? <strong className="cz-feedback__title">{title}</strong> : null}
        <div className="cz-feedback__body">
          {locked ? <span aria-hidden="true">🔒 </span> : null}
          {action ? (
            <>
              <p>{text}</p>
              <div className="cz-feedback__action">
                <Button
                  variant="secondary"
                  {...(action.onClick ? { onClick: action.onClick } : {})}
                >
                  {action.label}
                </Button>
              </div>
            </>
          ) : (
            text
          )}
          {notes.map((note) => (
            <p key={note} className="cz-feedback__note">
              {note}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
};

export type CardProps = {
  /** Optional heading slot rendered above the body. */
  heading?: ReactNode;
  children: ReactNode;
};

/** Elevated surface: a soft shadow, never a border. */
export const Card = ({ heading, children }: CardProps) => (
  <section className="cz-card">
    {heading ? <h2 className="cz-card__heading">{heading}</h2> : null}
    {children}
  </section>
);
