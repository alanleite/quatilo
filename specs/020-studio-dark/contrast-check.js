() => {
  const parse = (s) => {
    const m = s.match(/^rgba?\(([^)]+)\)$/);
    if (!m) throw Error(`Unsupported color: ${s}`);
    const v = m[1]
      .split(/[,/ ]+/)
      .filter(Boolean)
      .map(Number);
    return [v[0], v[1], v[2], v[3] ?? 1];
  };
  const blend = (fg, bg) =>
    [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1);
  const background = (element) => {
    let result = [0, 0, 0, 0];
    for (let e = element; e && result[3] < 1; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      const alpha = result[3] + c[3] * (1 - result[3]);
      result =
        alpha === 0
          ? result
          : [0, 1, 2]
              .map(
                (i) =>
                  (result[i] * result[3] + c[i] * c[3] * (1 - result[3])) /
                  alpha,
              )
              .concat(alpha);
    }
    if (result[3] < 1) throw Error("Background is not opaque");
    return result;
  };
  const lum = (c) => {
    const x = c.slice(0, 3).map((n) => {
      const v = n / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2];
  };
  const ratio = (a, b) =>
    (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const controls = [
    ...document.querySelectorAll(
      "button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), .cz-tag, .app-nav b",
    ),
  ].filter(
    (e) =>
      e.getClientRects().length && getComputedStyle(e).visibility === "visible",
  );
  if (!controls.length) throw Error("No controls found");
  const failures = [];
  for (const e of controls) {
    for (let parent = e; parent; parent = parent.parentElement) {
      if (Number(getComputedStyle(parent).opacity) !== 1)
        failures.push(`${e.tagName} has reduced opacity`);
    }
    const style = getComputedStyle(e),
      bg = background(e),
      text = (
        e.textContent ||
        (["radio", "checkbox"].includes(e.type) ? "" : e.value) ||
        e.placeholder ||
        ""
      ).trim();
    if (text && ratio(blend(parse(style.color), bg), bg) < 4.5)
      failures.push(`${e.tagName} text ${text.slice(0, 35)}`);
    if (
      ["INPUT", "TEXTAREA", "SELECT"].includes(e.tagName) &&
      !["radio", "checkbox"].includes(e.type)
    ) {
      const border = blend(parse(style.borderTopColor), bg);
      if (ratio(border, bg) < 3) failures.push(`${e.tagName} boundary`);
    }
    if (e.tabIndex >= 0) {
      e.focus({ preventScroll: true });
      const focused = getComputedStyle(e);
      if (
        document.activeElement !== e ||
        !e.matches(":focus-visible") ||
        focused.outlineStyle === "none" ||
        Number.parseFloat(focused.outlineWidth) === 0 ||
        ratio(
          blend(parse(focused.outlineColor), background(e.parentElement)),
          background(e.parentElement),
        ) < 3
      )
        failures.push(`${e.tagName} focus`);
    }
  }
  const walker = document.createTreeWalker(
    document.querySelector(".cz-ui"),
    NodeFilter.SHOW_TEXT,
  );
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const element = node.parentElement;
    const label = node.textContent.trim();
    if (
      !label ||
      !element?.getClientRects().length ||
      element.closest(':disabled, [aria-disabled="true"], [aria-hidden="true"]')
    )
      continue;
    const style = getComputedStyle(element);
    if (style.visibility !== "visible" || style.display === "none") continue;
    const bg = background(element);
    const size = Number.parseFloat(style.fontSize);
    const weight = Number.parseInt(style.fontWeight, 10);
    const threshold = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
    if (ratio(blend(parse(style.color), bg), bg) < threshold)
      failures.push(`${element.tagName} text ${label.slice(0, 35)}`);
  }
  if (failures.length)
    throw Error(`Insufficient rendered contrast: ${failures.join("; ")}`);
  return {
    checked: controls.length,
    types: [...new Set(controls.map((e) => e.tagName))],
  };
};
