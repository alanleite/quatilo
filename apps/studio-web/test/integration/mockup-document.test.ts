import { expect, test } from "bun:test";
import { mockupDocument } from "../../src/adapters/page/mockup-document.ts";

test("a mockup becomes static HTML under the app's policy", () => {
  const html = mockupDocument(`<!doctype html>
    <html><head>
      <meta http-equiv="refresh" content="0;url=/elsewhere">
      <base href="/elsewhere">
      <link rel="stylesheet" href="/fixture.css">
      <style>@import "/fixture.css"; h1 { color: red }</style>
    </head><body style="margin:0;/*">
      <h1 onclick="void 0">Plain preview</h1>
      <script>window.mockup marker</script>
      <noscript><b>Static content</b></noscript>
      <a href="/elsewhere" ping="/out">Link text</a>
      <form action="/elsewhere"><input name="query" autofocus></form>
      <iframe src="/elsewhere"></iframe><object data="/elsewhere"></object>
      <svg><image href="/drawing"></image></svg><math><mi>a</mi></math>
      <img alt="External" src="/picture" srcset="/picture 1x">
      <img alt="Vector" src="data:image/svg+xml;base64,abc=">
      <img alt="Raster" src="data:image/png;base64,abc=">
      <p style="background: url(/picture)">More content</p>
    </body></html>`);

  expect(html).toContain(
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
  );
  expect(html.indexOf("Content-Security-Policy")).toBeLessThan(
    html.indexOf("@import"),
  );
  expect(html).toContain("<h1>Plain preview</h1>");
  expect(html).toContain('style="overflow:hidden!important;margin:0;/*');
  expect(html).toContain("<b>Static content</b>");
  expect(html).toContain("<a>Link text</a>");
  expect(html).toContain('src="data:image/png;base64,abc="');
  expect(html).toContain('style="background: url(/picture)"');
  for (const excluded of [
    'http-equiv="refresh"',
    "<base",
    "<link",
    "<script",
    "onclick",
    "<form",
    "autofocus",
    "<iframe",
    "<object",
    "<svg",
    "<math",
    "href=",
    "srcset=",
    'src="/picture"',
    "data:image/svg",
  ]) {
    expect(html).not.toContain(excluded);
  }
});
