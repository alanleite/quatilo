// Copied from Quatilo's design-system components, with English text only.
import type { ButtonHTMLAttributes } from "react";

export type AvatarTone = "purple" | "peach" | "green" | "blue";

export type AvatarProps = {
  /** Initials to show; ignored when `empty` is set. */
  initials?: string;
  tone?: AvatarTone;
  /** Dashed, blank variant for "nobody yet". */
  empty?: boolean;
  /** Accessible name (for example the person's name). Decorative when omitted. */
  label?: string;
};

export const Avatar = ({
  initials = "",
  tone = "purple",
  empty = false,
  label,
}: AvatarProps) => (
  <span
    className={`cz-avatar ${empty ? "cz-avatar--empty" : `cz-avatar--${tone}`}`}
    {...(label
      ? { role: "img", "aria-label": label }
      : { "aria-hidden": true })}
  >
    {empty ? "" : initials}
  </span>
);

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

export type ButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "className"
> & {
  variant?: ButtonVariant;
};

/** A button emits `onClick`; it never decides whether the action is allowed. */
export const Button = ({
  variant = "primary",
  type = "button",
  ...rest
}: ButtonProps) => (
  <button type={type} className={`cz-button cz-button--${variant}`} {...rest} />
);

export type TagTone = "neutral" | "purple" | "green" | "amber" | "red" | "blue";

export type TagProps = { label: string; tone?: TagTone };

export const Tag = ({ tone = "neutral", label }: TagProps) => (
  <span className={`cz-tag cz-tag--${tone}`}>{label}</span>
);

export type ChipVariant = "inherited" | "own" | "suggested";

export type ChipProps = { label: string; variant: ChipVariant };

export const Chip = ({ variant, label }: ChipProps) => (
  <span className={`cz-chip cz-chip--${variant}`}>{label}</span>
);
