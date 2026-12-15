import {
  type DefaultTreeAdapterTypes,
  parse,
  parseFragment,
  serializeOuter,
} from "parse5";

type Node = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;

const htmlNamespace = "http://www.w3.org/1999/xhtml";
const staticTags = new Set(
  `a abbr address article aside b bdi bdo blockquote br button caption cite code col colgroup
  dd del details div dl dt em fieldset figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i
  img input ins kbd label legend li main mark meter nav ol optgroup option p pre progress q
  rp rt ruby s samp section select small span strong style sub summary sup table tbody td
  textarea tfoot th thead time tr u ul var wbr`.split(/\s+/),
);
const staticAttributes = new Set(
  "alt checked class colspan dir disabled height hidden id lang max maxlength min multiple open placeholder role rowspan selected size step style title type value width".split(
    " ",
  ),
);
const inlineImage =
  /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/]+=*$/i;
const policy =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

const hasTag = (node: Node): node is Element =>
  "tagName" in node && node.namespaceURI === htmlNamespace;

function attrsOf(element: Element): Element["attrs"] {
  return element.attrs.filter(
    ({ name, namespace, value }) =>
      namespace === undefined &&
      (staticAttributes.has(name) ||
        name.startsWith("aria-") ||
        name.startsWith("data-") ||
        (name === "src" &&
          element.tagName === "img" &&
          inlineImage.test(value))),
  );
}

function staticNodes(nodes: readonly Node[]): Node[] {
  return nodes.flatMap((node): Node[] => {
    if (node.nodeName === "#text") return [node];
    if (!hasTag(node)) return [];
    if (node.tagName === "form" || node.tagName === "noscript")
      return staticNodes(node.childNodes);
    if (!staticTags.has(node.tagName)) return [];
    return [
      {
        ...node,
        attrs: attrsOf(node),
        childNodes: staticNodes(node.childNodes),
      },
    ];
  });
}

function documentElement(nodes: readonly Node[], name: string): Element {
  const element = nodes.find(
    (node): node is Element => hasTag(node) && node.tagName === name,
  );
  if (!element) throw new Error(`the parsed mockup has no ${name} element`);
  return element;
}

function viewportAttrs(element: Element): Element["attrs"] {
  const attrs = attrsOf(element);
  const style = attrs.find(({ name }) => name === "style")?.value ?? "";
  const overflow = "overflow:hidden!important";
  return [
    ...attrs.filter(({ name }) => name !== "style"),
    { name: "style", value: `${overflow};${style};${overflow}` },
  ];
}

export function mockupDocument(html: string): string {
  const parsed = parse(html, { scriptingEnabled: false });
  const root = documentElement(parsed.childNodes, "html");
  const head = documentElement(root.childNodes, "head");
  const body = documentElement(root.childNodes, "body");
  const trustedHead = parseFragment(
    `<meta http-equiv="Content-Security-Policy" content="${policy}"><meta charset="utf-8">`,
  );
  return `<!doctype html>${serializeOuter({
    ...root,
    attrs: viewportAttrs(root),
    childNodes: [
      {
        ...head,
        attrs: [],
        childNodes: [
          ...trustedHead.childNodes,
          ...staticNodes(
            head.childNodes.filter(
              (node) => hasTag(node) && node.tagName === "style",
            ),
          ),
        ],
      },
      {
        ...body,
        attrs: [...viewportAttrs(body), { name: "inert", value: "" }],
        childNodes: staticNodes(body.childNodes),
      },
    ],
  })}`;
}
