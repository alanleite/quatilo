() => {
  const root = document.querySelector(".cz-ui");
  const targets = [".cz-shell__sidebar", ".cz-shell__body", ".cz-shell__main"];
  const measure = () =>
    [
      ...targets.flatMap((s) => {
        const elements = [...document.querySelectorAll(s)];
        if (!elements.length) throw Error(`missing ${s}`);
        return elements;
      }),
      ...document.querySelectorAll(
        ".app-stage, .app-journey__card, .app-col, .cz-docblock",
      ),
    ].map((element) => {
      const r = element.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map(
        (x) => Math.round(x * 100) / 100,
      );
    });
  const dark = measure();
  root.dataset.theme = "light";
  const light = measure();
  root.dataset.theme = "dark";
  if (JSON.stringify(dark) !== JSON.stringify(light))
    throw Error("Dark theme changed geometry");
  return { width: innerWidth, dark, light };
};
