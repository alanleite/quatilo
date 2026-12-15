// Copied from Quatilo's design-system components, with English text only.
import { type ReactNode, useId, useState } from "react";
import type { CommentAnchor } from "../../../domain/api.ts";
import {
  type Composer,
  closedComposer,
  composerAfter,
  maxCommentLength,
} from "../../../domain/composer.ts";
import {
  Avatar,
  type AvatarTone,
  Button,
  type ButtonVariant,
  Chip,
  type ChipVariant,
} from "./elements.tsx";
import { useMessages } from "./messages.ts";

export type CommentItem = {
  id: string;
  author: string;
  text: string;
  /** Small secondary text next to the author (date, role). */
  meta?: string;
};

export type CommentThreadProps = { comments: readonly CommentItem[] };

/** Renders nothing when there are no comments. */
export const CommentThread = ({ comments }: CommentThreadProps) => {
  const { t } = useMessages();
  if (comments.length === 0) return null;
  return (
    <ul className="cz-comments" aria-label={t("comments.list")}>
      {comments.map((comment) => (
        <li className="cz-comments__item" key={comment.id}>
          <strong className="cz-comments__author">{comment.author}</strong>
          {comment.meta ? (
            <small className="cz-comments__meta">{comment.meta}</small>
          ) : null}
          <p className="cz-comments__text">{comment.text}</p>
        </li>
      ))}
    </ul>
  );
};

export type CommentTriggerProps = {
  onClick: () => void;
  disabled?: boolean;
  /** Names what is being commented, for the accessible name. */
  target?: string;
};

/** The "+ comment" text button. */
export const CommentTrigger = ({
  onClick,
  disabled,
  target,
}: CommentTriggerProps) => {
  const { t } = useMessages();
  return (
    <button
      type="button"
      className="cz-comment-trigger"
      onClick={onClick}
      disabled={disabled ?? false}
      aria-label={target ? t("comments.triggerFor", { target }) : undefined}
    >
      {t("comments.trigger")}
    </button>
  );
};

export type CommentComposerProps = {
  /** Label of what is being commented. */
  target: string;
  /** Controlled text. Omit to let the composer keep its own. */
  value?: string;
  defaultValue?: string;
  onChange?: (text: string) => void;
  /** Called with the trimmed text; never called for empty text. The owner clears the text once it is accepted. */
  onAdd: (text: string) => void;
  onCancel: () => void;
  disabled?: boolean;
};

/** Enter inserts a line break and never submits. */
export const CommentComposer = ({
  target,
  value,
  defaultValue = "",
  onChange,
  onAdd,
  onCancel,
  disabled,
}: CommentComposerProps) => {
  const { t } = useMessages();
  const id = useId();
  const [inner, setInner] = useState(defaultValue);
  const text = value ?? inner;
  const update = (next: string) => {
    if (value === undefined) setInner(next);
    onChange?.(next);
  };
  const trimmed = text.trim();
  return (
    <div className="cz-composer">
      <p className="cz-composer__target">{t("comments.target", { target })}</p>
      <label className="cz-visually-hidden" htmlFor={id}>
        {t("comments.textLabel")}
      </label>
      <textarea
        id={id}
        className="cz-textarea"
        placeholder={t("comments.placeholder")}
        value={text}
        maxLength={maxCommentLength}
        disabled={disabled ?? false}
        onChange={(event) => update(event.target.value)}
      />
      <div className="cz-composer__actions">
        <Button
          variant="quiet"
          disabled={disabled ?? false}
          onClick={() => {
            update("");
            onCancel();
          }}
        >
          {t("comments.cancel")}
        </Button>
        <Button
          variant="secondary"
          disabled={(disabled ?? false) || trimmed === ""}
          onClick={() => {
            if (trimmed === "") return;
            onAdd(trimmed);
          }}
        >
          {t("comments.add")}
        </Button>
      </div>
    </div>
  );
};

/** Where a piece of text came from: `idea`, `human` or a neutral origin. */
export type SourceKind = "idea" | "human" | "neutral";

const variant: Record<SourceKind, ChipVariant> = {
  idea: "own",
  human: "suggested",
  neutral: "inherited",
};

/** The chip look of a source kind. */
export const sourceChipVariant = (kind: SourceKind): ChipVariant =>
  variant[kind];

export type SourceChipProps = { label: string; kind?: SourceKind };

export const SourceChip = ({ kind = "neutral", label }: SourceChipProps) => (
  <Chip variant={variant[kind]} label={label} />
);

/** Where a piece of a block came from, drawn as a chip next to the comment trigger. */
export type BlockSource = { label: string; kind?: SourceKind };

/**
 * The comment capability every commentable block shares. Data in (`comments`), one callback out
 * (`onAddComment`): the block opens and closes its own composer, so callers never compose one.
 */
export type CommentableProps = {
  comments?: readonly CommentItem[];
  /** Shows the comment trigger. Called with the trimmed text when a comment is added. */
  onAddComment?: (text: string, anchor?: CommentAnchor) => Promise<boolean>;
  /** Disables the trigger and an open composer, for example once the step is approved. */
  commentDisabled?: boolean;
};

/**
 * INTERNAL: not exported from the package entry. A section that can be commented, with a body
 * slot. Flat components (`TextWithComments`, `ListWithComments`, `TextareaWithComments`,
 * `ContractBlock`) are built on it; a Flow or a Skill never composes it directly.
 */
export type DocBlockProps = CommentableProps & {
  kicker?: string;
  title: string;
  /** Small text next to the title, for example the "optional" hint of a field. */
  titleNote?: string;
  /** Id of the title, for a body control labelled by it. Generated when omitted. */
  titleId?: string;
  /** Chips next to the comment trigger. */
  chips?: ReactNode;
  /** Body slot. */
  children?: ReactNode;
  renderBody?: (
    review: Readonly<{
      pick?: (anchor: CommentAnchor) => void;
      anchor?: CommentAnchor;
    }>,
  ) => ReactNode;
  commentVersion?: number | null;
  panel?: boolean;
};

/** Source chips as the review screens draw them. */
export const sourceChips = (sources: readonly BlockSource[]): ReactNode =>
  sources.length > 0
    ? sources.map((source) => (
        <Chip
          key={source.label}
          variant={sourceChipVariant(source.kind ?? "neutral")}
          label={source.label}
        />
      ))
    : null;

/** A section that can be commented. An open composer shows at the end of the body, the thread below. */
export const DocBlock = ({
  kicker,
  title,
  titleNote,
  titleId,
  chips,
  onAddComment,
  commentDisabled = false,
  comments = [],
  children,
  renderBody,
  commentVersion,
  panel = false,
}: DocBlockProps) => {
  const generatedId = useId();
  const headingId = titleId ?? generatedId;
  const [state, setState] = useState<Composer>(closedComposer);
  const stale = state.open && state.version !== (commentVersion ?? null);
  const showComposer = (anchor?: CommentAnchor) =>
    setState((s) =>
      s.sending
        ? s
        : {
            ...s,
            open: true,
            version: commentVersion ?? null,
            anchor,
          },
    );
  const selected = !stale && state.open ? state.anchor : undefined;
  const body =
    renderBody?.({
      ...(onAddComment && !commentDisabled && !state.sending && !stale
        ? { pick: showComposer }
        : {}),
      ...(selected === undefined ? {} : { anchor: selected }),
    }) ?? children;
  const composer = stale ? (
    <div className="cz-composer" role="status">
      <p>The version changed. This draft belongs to the earlier version.</p>
      <p className="cz-comments__text">{state.text}</p>
      <Button variant="quiet" onClick={() => setState(closedComposer)}>
        Dismiss draft
      </Button>
    </div>
  ) : onAddComment && state.open ? (
    <CommentComposer
      target={selected ? `${title} · selected point` : title}
      value={state.text}
      onChange={(text) => setState((s) => ({ ...s, text }))}
      disabled={commentDisabled || state.sending}
      onCancel={() => setState(closedComposer)}
      onAdd={(text) => {
        setState((s) => ({ ...s, sending: true }));
        void onAddComment(text, selected).then((accepted) =>
          setState((s) => composerAfter(accepted, s)),
        );
      }}
    />
  ) : null;
  return (
    <section
      className={panel ? "cz-docblock cz-card app-field-panel" : "cz-docblock"}
      aria-labelledby={headingId}
    >
      <div className="cz-docblock__head">
        <div className="cz-docblock__title">
          {kicker ? <span className="cz-kicker">{kicker}</span> : null}
          <h2 id={headingId}>
            {title}
            {titleNote ? (
              <span className="cz-field__optional">{titleNote}</span>
            ) : null}
          </h2>
        </div>
        {chips || onAddComment ? (
          <div className="cz-docblock__tools">
            {chips}
            {onAddComment ? (
              <CommentTrigger
                onClick={() => showComposer()}
                disabled={commentDisabled || stale || state.sending}
                target={title}
              />
            ) : null}
          </div>
        ) : null}
      </div>
      {body || composer ? (
        <div className="cz-docblock__body">
          {body}
          {composer}
        </div>
      ) : null}
      <CommentThread comments={comments} />
    </section>
  );
};

/** Visual tone of a status text; it says nothing about what the status means. */
export type StatusTone = "neutral" | "success" | "warning" | "danger";

export type ReviewerItem = {
  /** Stable key; defaults to the role. */
  id?: string;
  /** Role label, plain content (for example "Product"). */
  role: string;
  /** Missing means nobody is assigned: the dashed avatar and the empty label are shown. */
  person?: string;
  /** Shown instead of the person when nobody is assigned; defaults to the "nobody yet" message. */
  emptyLabel?: string;
  status: { text: string; tone: StatusTone };
  avatar?: { initials: string; tone?: AvatarTone };
};

export type ReviewerRowProps = ReviewerItem;

export const ReviewerRow = ({
  role,
  person,
  emptyLabel,
  status,
  avatar,
}: ReviewerRowProps) => {
  const { t } = useMessages();
  return (
    <li className="cz-reviewer">
      {person === undefined ? (
        <Avatar empty />
      ) : (
        <Avatar
          initials={avatar?.initials ?? person.slice(0, 2).toUpperCase()}
          tone={avatar?.tone ?? "purple"}
        />
      )}
      <div className="cz-reviewer__who">
        <strong className="cz-reviewer__role">{role}</strong>
        <small className="cz-reviewer__person">
          {person ?? emptyLabel ?? t("reviewers.empty")}
        </small>
      </div>
      <span
        className={`cz-reviewer__status cz-reviewer__status--${status.tone}`}
      >
        {status.text}
      </span>
    </li>
  );
};

/** One button under the list. It emits `onClick`; the panel never decides what it means. */
export type ReviewerAction = {
  id: string;
  label: string;
  variant?: ButtonVariant;
  disabled?: boolean;
  onClick?: () => void;
};

/** INTERNAL: the panel frame with note and actions slots, shared with `ApprovalPanel`. */
export const ReviewerPanelFrame = ({
  kicker,
  heading,
  reviewers,
  note,
  actions,
}: {
  kicker?: string | undefined;
  heading?: string | undefined;
  reviewers: readonly ReviewerItem[];
  note?: ReactNode;
  actions?: ReactNode;
}) => (
  <section className="cz-reviewers">
    {kicker ? <span className="cz-kicker">{kicker}</span> : null}
    {heading ? <h2 className="cz-reviewers__heading">{heading}</h2> : null}
    <ul className="cz-reviewers__list">
      {reviewers.map((reviewer) => (
        <ReviewerRow key={reviewer.id ?? reviewer.role} {...reviewer} />
      ))}
    </ul>
    {note ? <div className="cz-reviewers__note">{note}</div> : null}
    {actions ? <div className="cz-reviewers__actions">{actions}</div> : null}
  </section>
);

export type ReviewerPanelProps = {
  kicker?: string;
  heading?: string;
  reviewers: readonly ReviewerItem[];
  /** Text under the list, for example a rule reminder. */
  note?: string;
  /** Buttons under the list. The panel only displays state; actions emit callbacks. */
  actions?: readonly ReviewerAction[];
};

export const ReviewerPanel = ({
  kicker,
  heading,
  reviewers,
  note,
  actions = [],
}: ReviewerPanelProps) => (
  <ReviewerPanelFrame
    kicker={kicker}
    heading={heading}
    reviewers={reviewers}
    note={note}
    actions={
      actions.length > 0
        ? actions.map((action) => (
            <Button
              key={action.id}
              variant={action.variant ?? "primary"}
              disabled={action.disabled ?? false}
              {...(action.onClick ? { onClick: action.onClick } : {})}
            >
              {action.label}
            </Button>
          ))
        : undefined
    }
  />
);

/** Visual states only; the product status behind them is the caller's business. */
export type StepVisualState = "done" | "active" | "waiting";

export type StepNavItem = {
  id: string;
  title: string;
  state: StepVisualState;
  /** Visible status text at the end of the row. */
  label?: string;
};

export type StepNavProps = {
  heading?: string | undefined;
  steps: StepNavItem[];
  /** Makes non-active steps buttons. Without it every row is non-interactive. */
  onSelect?: (id: string) => void;
};

export const StepNav = ({ heading, steps, onSelect }: StepNavProps) => {
  const { t } = useMessages();
  return (
    <section className="cz-steps">
      {heading ? <span className="cz-kicker">{heading}</span> : null}
      <ol
        className="cz-steps__list"
        aria-label={heading ? undefined : t("steps.list")}
      >
        {steps.map((step, index) => {
          const body = (
            <>
              <span className="cz-steps__mark" aria-hidden="true">
                {step.state === "done" ? "✓" : index + 1}
              </span>
              <span className="cz-steps__title">{step.title}</span>
              {step.label ? (
                <small className="cz-steps__label">{step.label}</small>
              ) : null}
            </>
          );
          const className = `cz-steps__row cz-steps__row--${step.state}`;
          return (
            <li key={step.id} className="cz-steps__item">
              {onSelect && step.state !== "active" ? (
                <button
                  type="button"
                  className={className}
                  onClick={() => onSelect(step.id)}
                >
                  {body}
                </button>
              ) : (
                <div
                  className={className}
                  aria-current={step.state === "active" ? "step" : undefined}
                >
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};
