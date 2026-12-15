import { type CSSProperties, useMemo, useState } from "react";
import {
  mockupFile,
  mockupPoint,
  type Point,
  previewPoint,
} from "../../domain/mockup.ts";
import type { FieldPieceProps } from "./fields.tsx";
import { mockupDocument } from "./mockup-document.ts";
import { type Loaded, useLoad } from "./screens/load.ts";

const center: Point = { x: 0.5, y: 0.5 };
const arrowOffset: Readonly<Record<string, Point>> = {
  ArrowDown: { x: 0, y: 0.02 },
  ArrowUp: { x: 0, y: -0.02 },
  ArrowLeft: { x: -0.02, y: 0 },
  ArrowRight: { x: 0.02, y: 0 },
};

const at = ({ x, y }: Point): CSSProperties => ({
  left: `${x * 100}%`,
  top: `${y * 100}%`,
});

export function MockupPiece({ view, review }: FieldPieceProps) {
  const file = mockupFile(view.value, review?.files ?? []);
  return review && file && view.readOnly ? (
    <LoadMockup
      key={`${review.scope}/${file.path}`}
      title={view.label}
      path={file.path}
      review={review}
    />
  ) : (
    <p className="app-empty">HTML preview unavailable.</p>
  );
}

type PreviewProps = {
  title: string;
  path: string;
  review: NonNullable<FieldPieceProps["review"]>;
};

function LoadMockup(props: PreviewProps) {
  const loaded = useLoad(() => props.review.readFile(props.path), props.path);
  return <MockupPreview {...props} loaded={loaded} />;
}

export function MockupPreview({
  title,
  path,
  review,
  loaded,
}: PreviewProps & { loaded: Pick<Loaded<string>, "data" | "refusal"> }) {
  const source = useMemo(() => {
    if (loaded.data === null) return null;
    try {
      return mockupDocument(loaded.data);
    } catch {
      return null;
    }
  }, [loaded.data]);
  const [cursor, setCursor] = useState(center);
  const [opened, setOpened] = useState<string | null>(null);
  if (loaded.refusal || (loaded.data !== null && source === null))
    return <p className="app-empty">HTML preview unavailable.</p>;
  if (source === null) return <p className="app-empty">Loading preview…</p>;

  const pending = mockupPoint(review.anchor, path);
  const pins = review.comments.flatMap((comment, index) => {
    const point = mockupPoint(comment.anchor, path);
    return point ? [{ comment, point, number: index + 1 }] : [];
  });
  const selected = pins.find(({ comment }) => comment.id === opened)?.comment;
  return (
    <figure className="app-mockup">
      <figcaption className="cz-caption">
        {path} · Static preview
        {review.pick ? " · Click the mockup to comment on a point." : ""}
      </figcaption>
      <div className="app-mockup__scroll">
        <div className="app-mockup__frame">
          <iframe
            title={title}
            sandbox=""
            referrerPolicy="no-referrer"
            tabIndex={-1}
            srcDoc={source}
          />
          {review.pick && (
            <button
              type="button"
              className="app-mockup__surface"
              aria-label={`Pick a point at ${Math.round(cursor.x * 100)}%, ${Math.round(cursor.y * 100)}%. Use arrow keys to move.`}
              onKeyDown={(event) => {
                if (!Object.hasOwn(arrowOffset, event.key)) return;
                const offset = arrowOffset[event.key];
                if (!offset) return;
                event.preventDefault();
                setCursor((point) =>
                  previewPoint(point.x + offset.x, point.y + offset.y),
                );
              }}
              onClick={(event) => {
                const bounds = event.currentTarget.getBoundingClientRect();
                const point =
                  event.detail === 0
                    ? cursor
                    : previewPoint(
                        (event.clientX - bounds.left) / bounds.width,
                        (event.clientY - bounds.top) / bounds.height,
                      );
                setCursor(point);
                review.pick?.({ file: path, data: point });
              }}
            >
              <span
                className="app-mockup__cursor"
                style={at(cursor)}
                aria-hidden="true"
              >
                +
              </span>
            </button>
          )}
          {pins.map(({ comment, point, number }) => (
            <button
              type="button"
              key={comment.id}
              style={at(point)}
              className="app-mockup__pin"
              aria-label={`Comment ${number} by ${comment.person}`}
              aria-pressed={opened === comment.id}
              onClick={() =>
                setOpened(opened === comment.id ? null : comment.id)
              }
            >
              {number}
            </button>
          ))}
          {pending && (
            <span
              className="app-mockup__pin app-mockup__pin--draft"
              style={at(pending)}
              aria-hidden="true"
            >
              +
            </span>
          )}
        </div>
      </div>
      {selected && (
        <p className="app-mockup__selection" aria-live="polite">
          <strong>{selected.person}: </strong>
          {selected.text}
        </p>
      )}
    </figure>
  );
}
