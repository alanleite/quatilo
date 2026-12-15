<script setup>
import { withBase } from "vitepress";
import VPSocialLink from "vitepress/dist/client/theme-default/components/VPSocialLink.vue";

const repository = "https://github.com/alanleite/quatilo";
</script>

<template>
  <div class="landing">
    <header>
      <a class="brand" :href="withBase('/')"><img :src="withBase('/favicon.svg')" alt="" width="26" height="26">Quatilo</a>
      <a :href="withBase('/product/why.html')">Docs</a>
    </header>
    <main>
      <section class="intro">
        <div>
          <h1>Unlock human creativity <span>through autonomous software engineering.</span></h1>
          <p>Quatilo helps teams turn an idea into a working experiment. People decide what to build and what success looks like. AI agents implement the approved plan. Quatilo enforces the rules from approval to rollout.</p>
          <small>Open source · Free · Apache-2.0</small>
        </div>
        <div class="cinema">
          <video controls playsinline preload="none" aria-label="Introducing Quatilo — Autonomous Software Engineering"
            :poster="withBase('/story/poster.jpg')" :src="withBase('/story/intro.mp4')">
            <track kind="captions" label="English" srclang="en" :src="withBase('/story/intro.en.vtt')" default>
          </video>
          <small>1:18 · AI-generated narration. <a href="https://youtu.be/w64hY_gOraM">Watch on YouTube ↗</a></small>
        </div>
        <a class="follow" href="#example">Follow an example ↓</a>
      </section>
      <article id="example">
        <div class="doc-group-label">// Acme Studio demo · fictitious data</div>
        <h2>Delivery date on product pages</h2>
        <p>“Ships in 1–3 business days” leaves shoppers asking support a simple question: <strong>When will my order arrive?</strong> Maya suggests showing a delivery date instead.</p>
        <p>An AI agent proposes a five-second test. Maya and Leo find that 31 of 40 shoppers remember the date. But would more people actually add the shoes to their cart?</p>
        <div class="evidence">
          <img :src="withBase('/story/problem.webp')" alt="Maya records why shoppers ask support about arrival before buying.">
          <img :src="withBase('/story/target.webp')" alt="Maya sets a target: raise the add-to-cart rate by at least one percentage point.">
          <img :src="withBase('/story/test.webp')" alt="Maya and Leo report that 27 shoppers said they would add the shoes without asking support.">
        </div>
        <section class="mockup">
          <div>
            <h3>What would a shopper see on a phone?</h3>
            <p>An agent drafts the spec and a preview. Maya approves version 1, but Quatilo waits for engineering. Leo spots a problem: the date and the order cut-off take up two lines.</p>
            <blockquote>“Put the cut-off on the same line as the date. Two lines push Add to cart below the fold on a phone.”</blockquote>
            <p>Leo pins his comments to the preview and requests changes. The agent writes version 2.</p>
          </div>
          <figure>
            <a :href="withBase('/story/mockup.webp')" target="_blank" rel="noopener">
              <img :src="withBase('/story/mockup.webp')" alt="Version 1 of the Trail Runner page. Leo marks the delivery date and Add to cart, and asks that the button stay visible at 375 pixels.">
              Enlarge the commented preview ↗
            </a>
          </figure>
        </section>
        <section class="wide">
          <h3>Which version did the team approve?</h3>
          <p>Maya’s first approval belongs to version 1. With the date and cut-off now on one line, Maya and Leo both approve version 2. Only then can the agent start the implementation plan.</p>
          <div class="decisions">
            <figure>
              <img :src="withBase('/story/waiting.webp')" alt="One of two approvals. Product has approved and engineering is still pending.">
              <figcaption>Version 1 · Waiting for engineering</figcaption>
            </figure>
            <figure>
              <img :src="withBase('/story/revision.webp')" alt="The revised preview reads “Arrives Thursday · order within 3 h 12 min” above Add to cart.">
              <figcaption>Version 2 · Revised preview</figcaption>
            </figure>
            <figure>
              <img :src="withBase('/story/approved.webp')" alt="Maya and Leo have approved. Two of two approvals satisfy the rule.">
              <figcaption>Version 2 · Ready for planning</figcaption>
            </figure>
          </div>
        </section>
        <section class="wide">
          <h3>Passing the tests doesn’t approve a merge.</h3>
          <p>Sam reviews and approves the plan: build the delivery estimate API, put the date behind a feature flag and check the layout at 375 pixels. Agents implement the change and run the checks. Quatilo waits for code review before merging both pull requests.</p>
          <div class="execution">
            <img :src="withBase('/story/review.webp')" alt="Implementation and validation are done. The merge waits for approval on GitHub.">
            <img :src="withBase('/story/merged.webp')" alt="After review, the API and web pull requests are both merged.">
          </div>
          <a :href="withBase('/product/workspace.html')">Explore the workspace →</a>
        </section>
        <section class="launch">
          <div>
            <h3>What keeps the experiment safe?</h3>
            <p>Half of product page sessions keep the shipping range (A). The other half see the delivery date (B). For two hours, Quatilo automatically checks for errors every 15 minutes.</p>
            <p>The red dashed lines mark the limits: <strong>0.5% for page errors in either group and 2% for errors across the API.</strong> Page errors rise briefly in group B, but neither limit is crossed.</p>
          </div>
          <picture>
            <source media="(max-width: 600px)" :srcset="withBase('/story/guardrails-mobile.webp')">
            <img :src="withBase('/story/guardrails.webp')" alt="Over the shaded two-hour window, both page error curves stay below 0.5% and the API error curve stays below 2%. The last readings are 0.21% for A, 0.22% for B and 0.58% for the API.">
          </picture>
        </section>
        <section class="launch">
          <div>
            <h3>Would you show the date to everyone?</h3>
            <p>At the end of the window, the add-to-cart rate is <strong>9.4% with the date and 8.1% without it.</strong> That’s a gain of 1.3 percentage points, about 16% relative to group A.</p>
            <p>The result clears Maya’s target of one percentage point. Quatilo waits for Sam to decide whether to expand the rollout, turn off the date or check again.</p>
            <p><strong>Sam chooses to show the date to everyone.</strong></p>
          </div>
          <picture>
            <source media="(max-width: 600px)" :srcset="withBase('/story/comparison-mobile.webp')">
            <img :src="withBase('/story/comparison.webp')" alt="Add-to-cart rates over two hours: A, 8.1% across 19,240 samples; B, 9.4% across 19,180. The highlighted part of B’s bar shows the 1.3 percentage point difference. The decision is pending.">
          </picture>
        </section>
        <section class="learning">
          <div>
            <h3>What did the team learn?</h3>
            <p>Maya records the result and reviews the agent’s interpretation. The evidence supports showing a date for <strong>in-stock products</strong>. A question for the next experiment: would a date help in the cart or at checkout too?</p>
            <a :href="withBase('/story/reading.webp')" target="_blank" rel="noopener">
              <img :src="withBase('/story/reading.webp')" alt="The outcome is confirmed for in-stock products. The team also considers testing dates for marketplace sellers who share carrier data.">
              Enlarge the findings ↗
            </a>
          </div>
          <img class="phone" :src="withBase('/story/learned.webp')" alt="Acme Studio on mobile shows Maya’s Delivery date on product pages hypothesis in the Learned state.">
        </section>
      </article>
      <section class="start" aria-labelledby="get-started">
        <div class="start-heading">
          <div class="doc-group-label">// Get started</div>
          <h2 id="get-started">Open source. Free. Start small.</h2>
        </div>
        <div>
          <h3>Open source and free</h3>
          <p>Quatilo is licensed under Apache-2.0. Run it on your own machines without a paid plan or an account with us.</p>
        </div>
        <div>
          <h3>One command to install</h3>
          <pre tabindex="0" aria-label="Installation command"><code>curl -fsSL https://raw.githubusercontent.com/alanleite/quatilo/main/install.sh | sh</code></pre>
          <small>Runs on macOS (Apple silicon) and Linux (x64 or arm64 with glibc). Needs Docker running, jq, the GitHub CLI, curl, tar and either sha256sum or shasum.</small>
        </div>
        <div>
          <h3>Start with one flow</h3>
          <p>Installing creates a workspace with a team of one: you. Run a simple flow on your own today, then add teammates, approval rules and plugins as you need them.</p>
        </div>
        <div>
          <h3>Fits your stack</h3>
          <p>Plugins connect Quatilo to the tools you already use for deployments, feature flags, experiments, metrics and alerts. You keep your infrastructure.</p>
        </div>
        <div class="start-links">
          <a :href="withBase('/architecture/distribution.html#installing')">Installation guide →</a>
          <a :href="`${repository}/blob/main/LICENSE`">Read the license ↗</a>
        </div>
      </section>
      <nav aria-label="Explore Quatilo">
        <h2>Explore Quatilo</h2>
        <a :href="withBase('/product/guarantees.html')">How approvals and rollouts work →</a>
        <a :href="withBase('/status/build.html')">What’s built today →</a>
      </nav>
      <section class="contribute">
        <div>
          <h2>Help build Quatilo</h2>
          <p>Share a workflow, suggest a feature, or contribute to the code and docs on GitHub.</p>
        </div>
        <a class="follow" :href="repository">Contribute on GitHub ↗</a>
      </section>
    </main>
    <footer>
      <VPSocialLink icon="github" :link="repository" aria-label="Quatilo on GitHub" />
      <VPSocialLink icon="linkedin" link="https://www.linkedin.com/in/alnleite/" aria-label="Alan Leite on LinkedIn" />
    </footer>
  </div>
</template>

<style scoped>
.landing {
  width: min(89%, 1120px);
  margin: auto;
  color: var(--vp-c-text-2);
  line-height: 1.65;
}
header, .brand {
  display: flex;
  align-items: center;
  gap: 24px;
}
header { padding: 18px 0; }
.brand {
  margin-right: auto;
  gap: 7px;
  font-size: 1.35rem;
  font-weight: 800;
  letter-spacing: -.045em;
}
a, span { color: var(--vp-c-brand-1); }
a { font-size: .93rem; font-weight: 600; }
a:hover { text-decoration: underline; text-underline-offset: 5px; }
:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 4px; }
section {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: center;
  gap: 6%;
}
section, nav { padding: clamp(40px, 5vw, 72px) 0; }
article, article section, .start, nav, .contribute, footer { border-top: 1px solid var(--vp-c-divider); }
article { padding-top: 56px; }
.intro { row-gap: 26px; padding-block: clamp(48px, 7vw, 104px); }
.cinema { grid-row: span 2; text-align: center; }
.cinema video {
  width: 100%;
  aspect-ratio: 16/9;
  object-fit: contain;
  border-radius: 12px;
  background: #13161b;
}
.cinema video:fullscreen { border-radius: 0; }
@media (max-width: 600px) {
  .cinema video:not(:fullscreen)::cue { font-size: 14px; }
}
small { display: block; margin-top: 12px; }
small a { display: inline-block; margin-left: 6px; font-size: inherit; }
.follow {
  justify-self: start;
  background: var(--vp-c-brand-1);
  color: var(--vp-c-bg);
  padding: 11px 22px;
  border-radius: 24px;
}
h1, h2, h3, strong { color: var(--vp-c-text-1); }
h1, h2 {
  font-size: clamp(2.18rem, 3.85vw, 3.18rem);
  line-height: 1.07;
  font-weight: 800;
  letter-spacing: -.055em;
  text-wrap: balance;
}
h2 { font-size: clamp(2rem, 3.5vw, 2.85rem); }
h3, nav h2 {
  font-size: clamp(1.55rem, 2.5vw, 2rem);
  line-height: 1.18;
  font-weight: 750;
  letter-spacing: -.03em;
  text-wrap: balance;
}
p, blockquote { margin-top: 18px; font-size: 1.075rem; }
.intro p { color: var(--vp-c-text-1); font-size: 1.15rem; }
blockquote { border-left: 3px solid var(--vp-c-brand-1); padding-left: 16px; }
figcaption { margin-top: 12px; font-size: .9rem; }
.wide { display: block; }
article > p, .wide p { max-width: 72ch; }
article img {
  width: 100%;
  padding: 14px;
  border: 1px solid #dedee3;
  border-radius: 14px;
  background: #f7f7f8;
}
article a img { margin-bottom: 10px; cursor: zoom-in; }
.evidence, .decisions, .execution {
  display: grid;
  align-items: center;
  gap: 20px;
  margin-top: 30px;
}
.evidence { grid-template-columns: repeat(3, 1fr); margin-bottom: 50px; }
.decisions { grid-template-columns: 29fr 39fr 29fr; align-items: end; }
.execution { grid-template-columns: 7fr 3fr; margin-bottom: 16px; }
.mockup, .launch { grid-template-columns: 2fr 3fr; }
.learning { grid-template-columns: 2fr 1fr; }
.phone { max-width: 320px; justify-self: center; }
.start { align-items: start; row-gap: 36px; }
.start-heading, .start-links { grid-column: 1 / -1; }
.start-links { display: flex; flex-wrap: wrap; gap: 12px 24px; }
pre {
  margin-top: 18px;
  padding: 14px;
  overflow-x: auto;
  border-radius: 10px;
  background: var(--vp-code-block-bg);
  color: var(--vp-c-text-1);
  font-size: .9rem;
  user-select: all;
}
.contribute a { justify-self: center; }
nav, p + a { display: grid; justify-items: start; gap: 12px; }
p + a { margin-top: 16px; }
footer { display: flex; justify-content: center; gap: 12px; padding: 28px 0; }
footer a { border-radius: 50%; background: var(--vp-c-bg-soft); }
footer a:hover, footer a:focus-visible { color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); }
@media (max-width: 850px) {
  .landing { max-width: 600px; }
  article img { padding: 8px; }
  section, .mockup, .launch, .learning, .evidence, .decisions, .execution { grid-template-columns: 1fr; gap: 24px; }
  .start > div { min-width: 0; }
  .evidence, .decisions, .execution { justify-items: center; }
  .evidence img, .decisions figure, .execution img:last-child { max-width: 340px; }
  .cinema { grid-row: auto; }
  header { gap: 16px; }
  .intro { padding-top: 28px; }
  .follow { justify-self: center; }
}
</style>
