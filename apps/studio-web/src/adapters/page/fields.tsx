// The component map: one piece per catalog component the app shows, keyed by
// the component's name in the catalog. A company adds the components of its
// own catalog here. A field whose component is not in the map is still shown,
// with its name, its value as data and a note (CI-003).
import { type ComponentType, Fragment } from "react";
import type {
  ApiRefusal,
  Comment,
  CommentAnchor,
  FileEntry,
  Json,
} from "../../domain/api.ts";
import type { Draft, FieldView } from "../../domain/fields.ts";
import { valueText } from "../../domain/fields.ts";
import {
  type Block,
  type Inline,
  parseMarkdown,
} from "../../domain/markdown.ts";
import { MockupPiece } from "./mockup.tsx";

export type ReviewContext = Readonly<{
  scope: string;
  files: readonly FileEntry[];
  comments: readonly Comment[];
  readFile: (path: string) => Promise<string | ApiRefusal>;
  pick?: (anchor: CommentAnchor) => void;
  anchor?: CommentAnchor;
}>;

export type FieldPieceProps = Readonly<{
  view: FieldView;
  /** The person may change this input now. */
  editable: boolean;
  /** What the person typed and has not saved, if anything. */
  draft: Draft | undefined;
  onType: (text: string) => void;
  onValue?: (value: Json) => void;
  onLeave: () => void;
  review?: ReviewContext;
  /** Id of the heading that names the field, for the control's label. */
  labelledBy: string;
}>;

const Paragraphs = ({ text }: { text: string }) => (
  <div className="app-value">
    {text.split(/\n{2,}/).map((part, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs of one value keep their order
      <p key={index} style={{ whiteSpace: "pre-wrap" }}>
        {part}
      </p>
    ))}
  </div>
);

const Empty = ({ readOnly }: { readOnly: boolean }) => (
  <p className="app-empty">{readOnly ? "No value yet." : "Not filled."}</p>
);

const shownText = (props: FieldPieceProps) =>
  props.draft === undefined ? valueText(props.view.value) : props.draft.text;

const Problem = ({ draft }: { draft: Draft | undefined }) =>
  draft?.problem ? (
    <p className="cz-field__error" role="alert">
      {draft.problem}
    </p>
  ) : null;

function TextPiece(props: FieldPieceProps) {
  const { view } = props;
  if (view.readOnly || !props.editable) {
    const text = valueText(view.value);
    return text === "" ? (
      <Empty readOnly={view.readOnly} />
    ) : (
      <Paragraphs text={text} />
    );
  }
  return (
    <div className="cz-field">
      <input
        className="cz-input"
        type="text"
        aria-label={props.view.label}
        value={shownText(props)}
        placeholder={view.placeholder ?? undefined}
        maxLength={view.maxLength ?? undefined}
        onChange={(event) => props.onType(event.target.value)}
        onInput={(event) => props.onType(event.currentTarget.value)}
        onBlur={props.onLeave}
      />
      <Problem draft={props.draft} />
    </div>
  );
}

const headingTags = ["h3", "h4", "h5"] as const;

const keyed = <T,>(items: readonly T[]) =>
  items.map((item, index) => ({ item, key: `n${index}` }));

function Inlines({ nodes }: { nodes: readonly Inline[] }) {
  return (
    <>
      {keyed(nodes).map(({ item: node, key: index }) => {
        switch (node.kind) {
          case "text":
            return <Fragment key={index}>{node.text}</Fragment>;
          case "break":
            return <br key={index} />;
          case "code":
            return (
              <code key={index} className="app-md__code">
                {node.text}
              </code>
            );
          case "strong":
            return (
              <strong key={index}>
                <Inlines nodes={node.children} />
              </strong>
            );
          case "em":
            return (
              <em key={index}>
                <Inlines nodes={node.children} />
              </em>
            );
          case "link":
            return (
              <a
                key={index}
                className="app-md__link"
                href={node.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Inlines nodes={node.children} />
              </a>
            );
        }
        return null;
      })}
    </>
  );
}

function Blocks({ blocks }: { blocks: readonly Block[] }) {
  return (
    <>
      {keyed(blocks).map(({ item: block, key: index }) => {
        switch (block.kind) {
          case "paragraph":
            return (
              <p key={index}>
                <Inlines nodes={block.children} />
              </p>
            );
          case "heading": {
            const Tag = headingTags[Math.min(block.level, 3) - 1] ?? "h5";
            return (
              <Tag
                key={index}
                className={`app-md__heading app-md__heading--${Math.min(block.level, 3)}`}
              >
                <Inlines nodes={block.children} />
              </Tag>
            );
          }
          case "code":
            return (
              <pre key={index} className="app-md__pre">
                <code>{block.text}</code>
              </pre>
            );
          case "list": {
            const items = keyed(block.items).map(({ item, key: at }) => (
              <li key={at}>
                <Blocks blocks={item.blocks} />
              </li>
            ));
            return block.ordered ? (
              <ol
                key={index}
                className="app-md__list"
                {...(block.start === 1 ? {} : { start: block.start })}
              >
                {items}
              </ol>
            ) : (
              <ul key={index} className="app-md__list">
                {items}
              </ul>
            );
          }
        }
        return null;
      })}
    </>
  );
}

export const Markdown = ({ text }: { text: string }) => (
  <div className="app-value app-md">
    <Blocks blocks={parseMarkdown(text)} />
  </div>
);

function TextareaPiece(props: FieldPieceProps) {
  const { view } = props;
  if (view.readOnly) {
    const text = valueText(view.value);
    return text === "" ? (
      <Empty readOnly />
    ) : typeof view.value === "string" ? (
      <Markdown text={text} />
    ) : (
      <Paragraphs text={text} />
    );
  }
  if (!props.editable) {
    const text = valueText(view.value);
    return text === "" ? (
      <Empty readOnly={false} />
    ) : (
      <Paragraphs text={text} />
    );
  }
  return (
    <div className="cz-field">
      <textarea
        className="cz-textarea"
        rows={5}
        aria-label={props.view.label}
        value={shownText(props)}
        placeholder={view.placeholder ?? undefined}
        maxLength={view.maxLength ?? undefined}
        onChange={(event) => props.onType(event.target.value)}
        onInput={(event) => props.onType(event.currentTarget.value)}
        onBlur={props.onLeave}
      />
      <Problem draft={props.draft} />
    </div>
  );
}

function NumberPiece(props: FieldPieceProps) {
  const { view } = props;
  if (view.readOnly || !props.editable) {
    const text = valueText(view.value);
    return text === "" ? (
      <Empty readOnly={view.readOnly} />
    ) : (
      <p className="app-value app-value--number">{text}</p>
    );
  }
  return (
    <div className="cz-field">
      <input
        className="cz-input"
        type="text"
        inputMode="decimal"
        aria-label={props.view.label}
        aria-invalid={props.draft?.problem ? true : undefined}
        value={shownText(props)}
        placeholder={view.placeholder ?? undefined}
        onChange={(event) => props.onType(event.target.value)}
        onInput={(event) => props.onType(event.currentTarget.value)}
        onBlur={props.onLeave}
      />
      <Problem draft={props.draft} />
    </div>
  );
}

/** The catalog components this app shows, by name. */
export const componentMap: Readonly<
  Record<string, ComponentType<FieldPieceProps>>
> = {
  text: TextPiece,
  textarea: TextareaPiece,
  number: NumberPiece,
  mockup: MockupPiece,
};

export const knownComponents: readonly string[] = Object.keys(componentMap);

/** The note on a field whose component the map does not hold; its values follow as data. */
export const UnknownNote = ({ component }: { component: string }) => (
  <p>
    This app does not show the component <code>{component}</code>; its values as
    data:
  </p>
);

/** A field of a component the map does not hold: its value as data, and why. */
function UnknownPiece({ view }: FieldPieceProps) {
  return (
    <div className="app-unknown">
      <p>
        This app does not show the component <code>{view.component}</code>; its
        value as data:
      </p>
      <pre>{view.value === null ? "(no value)" : valueText(view.value)}</pre>
    </div>
  );
}

/** The piece for a field, from the map, or the fallback for an unknown component. */
export function FieldBody(props: FieldPieceProps) {
  const Piece = Object.hasOwn(componentMap, props.view.component)
    ? (componentMap[props.view.component] ?? UnknownPiece)
    : UnknownPiece;
  return <Piece {...props} />;
}
