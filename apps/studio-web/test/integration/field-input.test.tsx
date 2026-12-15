import { expect, test } from "bun:test";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import {
  componentMap,
  type FieldPieceProps,
} from "../../src/adapters/page/fields.tsx";
import type { FieldView } from "../../src/domain/fields.ts";

const view = (component: string): FieldView => ({
  name: "seen",
  label: "What do you see happening?",
  component,
  props: {},
  known: true,
  readOnly: false,
  required: true,
  added: false,
  value: null,
  placeholder: null,
  maxLength: null,
});

type Control = ReactElement<{
  onChange?: unknown;
  onInput?: (event: { currentTarget: { value: string } }) => void;
}>;

function control(node: ReactNode): Control | null {
  if (!isValidElement(node)) return null;
  if (node.type === "textarea" || node.type === "input") return node as Control;
  const children = (node.props as { children?: ReactNode }).children;
  for (const child of Array.isArray(children) ? children : [children]) {
    const found = control(child);
    if (found !== null) return found;
  }
  return null;
}

test("an input takes a value set by a script and announced with an input event, as long as typed text", () => {
  const long =
    "Fictitious test: the app's home screen shows only the total balance; whoever wants the month's yield must open the statement.";
  for (const component of ["text", "textarea", "number"]) {
    const typed: string[] = [];
    const Piece = componentMap[component];
    if (Piece === undefined) throw new Error(component);
    const props: FieldPieceProps = {
      view: view(component),
      editable: true,
      draft: undefined,
      onType: (text) => typed.push(text),
      onLeave: () => {},
      labelledBy: "field-seen",
    };
    const rendered = (Piece as (p: FieldPieceProps) => ReactNode)(props);
    const input = control(rendered);
    expect(input?.props.onChange).toBeFunction();
    expect(input?.props.onInput).toBeFunction();
    input?.props.onInput?.({ currentTarget: { value: long } });
    expect(typed).toEqual([long]);
  }
});
