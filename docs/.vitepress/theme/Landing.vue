<script setup>
import { withBase } from "vitepress";
import { ref } from "vue";
import VPSocialLink from "vitepress/dist/client/theme-default/components/VPSocialLink.vue";

const repository = "https://github.com/alanleite/quatilo";
const demo = null;
const install = "curl -fsSL https://raw.githubusercontent.com/alanleite/quatilo/main/install.sh | sh";
const feedback = ref("");

async function copyInstall() {
  try {
    await navigator.clipboard.writeText(install);
    feedback.value = "Copied!";
  } catch {
    feedback.value = "Select and copy the command above.";
  }
}
</script>

<template>
  <div class="landing">
    <header>
      <a class="brand" :href="withBase('/')"><img :src="withBase('/favicon.svg')" alt="" width="26" height="26">Quatilo</a>
      <a :href="withBase('/product/why.html')">Docs</a>
    </header>
    <main>
      <section class="intro">
        <div class="doc-group-label">Open source · Free · Apache-2.0</div>
        <h1>Unlock human creativity <span>through autonomous software engineering.</span></h1>
        <p><strong>You decide what to build and how to measure success.</strong> AI agents turn your approved plan into a working experiment. Quatilo enforces your rules from approval to rollout.</p>
        <div class="actions">
          <a class="pill primary" href="#get-started">Get started →</a>
          <a class="pill" href="#example">Follow an example ↓</a>
        </div>
        <div class="cinema">
          <video v-if="demo" controls playsinline muted autoplay loop aria-label="Acme Studio product demo"
            :poster="withBase(demo.poster)" :src="withBase(demo.src)"></video>
          <video v-else controls playsinline preload="none" aria-label="Introducing Quatilo — Autonomous Software Engineering"
            :poster="withBase('/story/poster.jpg')" :src="withBase('/story/intro.mp4')">
            <track kind="captions" label="English" srclang="en" :src="withBase('/story/intro.en.vtt')" default>
          </video>
          <small><a v-if="demo" :href="withBase('/story/intro.mp4')">Watch the 1-minute story ↗</a>
            1:18 · AI-generated narration. <a href="https://youtu.be/w64hY_gOraM">Watch on YouTube ↗</a></small>
        </div>
      </section>
      <article id="example">
        <section>
          <div>
            <div class="doc-group-label">Acme Studio demo · fictitious data</div>
            <h2>Delivery date on product pages</h2>
            <p><strong>“When will my order arrive?”</strong> Shoppers ask support because “Ships in 1–3 business days” doesn’t tell them. Maya suggests showing a date.</p>
            <p>In a five-second test proposed by AI, Maya and Leo find that 31 of 40 shoppers remember the date. Will more people add the shoes to their cart?</p>
          </div>
          <figure class="pair">
            <img :src="withBase('/story/target.webp')" alt="Maya sets a target: raise the add-to-cart rate by at least one percentage point.">
            <img :src="withBase('/story/test.webp')" alt="Maya and Leo report that 27 shoppers said they would add the shoes without asking support.">
          </figure>
        </section>
        <section>
          <div>
            <div class="doc-group-label">Design review</div>
            <h3>What fits on a phone?</h3>
            <p>An agent drafts the spec and preview. Maya approves, but Quatilo waits for engineering. Leo pins a comment:</p>
            <blockquote>“Put the cut-off on the same line as the date. Two lines push Add to cart below the fold on a phone.”</blockquote>
            <p>Leo requests changes. The agent writes version 2.</p>
          </div>
          <figure>
            <a :href="withBase('/story/mockup.webp')" target="_blank" rel="noopener">
              <img :src="withBase('/story/mockup.webp')" alt="Version 1 of the Trail Runner page. Leo marks the delivery date and Add to cart, and asks that the button stay visible at 375 pixels.">
              Enlarge the commented preview ↗
            </a>
          </figure>
        </section>
        <section>
          <div>
            <div class="doc-group-label">Spec approval</div>
            <h3>New version, new approvals.</h3>
            <p><strong>Maya’s first approval stays with version 1.</strong> Now the date and cut-off fit on one line. Maya and Leo both approve version 2. Only then can the agent plan the work.</p>
          </div>
          <figure class="pair revision">
            <img :src="withBase('/story/revision.webp')" alt="The revised preview reads “Arrives Thursday · order within 3 h 12 min” above Add to cart.">
            <img :src="withBase('/story/approved.webp')" alt="Maya and Leo have approved. Two of two approvals satisfy the rule.">
          </figure>
        </section>
        <section>
          <div>
            <div class="doc-group-label">Implementation</div>
            <h3>Tests pass. Can we merge?</h3>
            <p>Sam reviews and approves the plan: build the delivery estimate API, put the date behind a feature flag and check the layout at 375 pixels.</p>
            <p><strong>Agents build and test the change.</strong> Quatilo waits for code review before merging both pull requests.</p>
            <a :href="withBase('/product/workspace.html')">Explore the workspace →</a>
          </div>
          <figure class="execution">
            <img :src="withBase('/story/review.webp')" alt="Implementation and validation are done. The merge waits for approval on GitHub.">
            <img :src="withBase('/story/merged.webp')" alt="After review, the API and web pull requests are both merged.">
          </figure>
        </section>
        <section>
          <div>
            <div class="doc-group-label">Launch guardrails</div>
            <h3>What keeps the test safe?</h3>
            <p><strong>Quatilo checks for errors every 15 minutes for two hours.</strong> Half the product page sessions show the shipping range (A), half the date (B).</p>
            <p>Page errors rise briefly in B. Both groups stay below the red lines: 0.5% for page errors per group and 2% across the API.</p>
          </div>
          <picture>
            <source media="(max-width: 600px)" :srcset="withBase('/story/guardrails-mobile.webp')">
            <img :src="withBase('/story/guardrails.webp')" alt="Over the shaded two-hour window, both page error curves stay below 0.5% and the API error curve stays below 2%. The last readings are 0.21% for A, 0.22% for B and 0.58% for the API.">
          </picture>
        </section>
        <section>
          <div>
            <div class="doc-group-label">Rollout decision</div>
            <h3>Show the date to everyone?</h3>
            <p><strong>The add-to-cart rate is 9.4% with the date and 8.1% without it.</strong> The gain of 1.3 percentage points (about 16%) beats Maya’s one-point target.</p>
            <p>Quatilo waits for Sam: expand, turn off the date or check again? <strong>Sam rolls it out to everyone.</strong></p>
          </div>
          <picture>
            <source media="(max-width: 600px)" :srcset="withBase('/story/comparison-mobile.webp')">
            <img :src="withBase('/story/comparison.webp')" alt="Add-to-cart rates over two hours: A, 8.1% across 19,240 samples; B, 9.4% across 19,180. The highlighted part of B’s bar shows the 1.3 percentage point difference. The decision is pending.">
          </picture>
        </section>
        <section>
          <div>
            <div class="doc-group-label">Findings</div>
            <h3>What did the team learn?</h3>
            <p>Maya records the result and reviews the agent’s interpretation. The evidence supports showing a date for <strong>in-stock products</strong>. A question for the next experiment: would a date help in the cart or at checkout too?</p>
            <a :href="withBase('/story/learned.webp')" target="_blank" rel="noopener">See the outcome on mobile ↗</a>
          </div>
          <figure>
            <a :href="withBase('/story/reading.webp')" target="_blank" rel="noopener">
              <img :src="withBase('/story/reading.webp')" alt="The outcome is confirmed for in-stock products. The team also considers testing dates for marketplace sellers who share carrier data.">
              Enlarge the findings ↗
            </a>
          </figure>
        </section>
      </article>
      <section class="start" id="get-started" aria-labelledby="start-title">
        <h2 id="start-title">Open source. Free. Start small.</h2>
        <p><strong>Start solo with one flow on your own machines.</strong> No paid plan. Add people and rules when you need them. Plugins connect your deployment, feature flag and metrics tools.</p>
        <pre tabindex="0" aria-label="Installation command"><code>{{ install }}</code></pre>
        <small>macOS or Linux. Requires Docker, jq and the GitHub CLI.</small>
        <div class="actions">
          <button class="pill primary" @click="copyInstall">Copy install command</button>
          <a class="pill" :href="repository">Contribute on GitHub ↗</a>
        </div>
        <div role="status">{{ feedback }}</div>
        <p>Share a workflow, suggest a feature, or contribute code and docs.</p>
        <div class="actions">
          <a :href="withBase('/architecture/distribution.html#installing')">Installation guide →</a>
          <a :href="`${repository}/blob/main/LICENSE`">Apache-2.0 license ↗</a>
        </div>
      </section>
      <nav class="actions" aria-label="Explore Quatilo">
        <a :href="withBase('/product/guarantees.html')">How approvals and rollouts work →</a>
        <a :href="withBase('/status/build.html')">What’s built today →</a>
      </nav>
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
h1, h2, h3, strong, blockquote { color: var(--vp-c-text-1); }
h1, h2, h3 {
  font-size: clamp(2.35rem, 4.1vw, 3.12rem);
  font-weight: 550;
  line-height: 1.02;
  letter-spacing: -.06em;
  text-wrap: balance;
}
h1 { font-size: clamp(2.55rem, 5vw, 3.75rem); max-width: 25ch; margin-inline: auto; }
.doc-group-label { margin: 0 0 20px; }
p, blockquote, p + a { margin-top: 20px; font-size: .95rem; }
p + a { display: inline-block; }
blockquote { padding-left: 16px; border-left: 2px solid var(--vp-c-brand-1); }
section { padding-block: clamp(64px, 8vw, 112px); }
article section, .start, footer { border-top: 1px solid var(--vp-c-divider); }
.intro, .start { text-align: center; }
.intro { padding-top: clamp(36px, 5vw, 76px); }
.intro p, .start p { max-width: 64ch; margin-inline: auto; text-wrap: pretty; }
.actions, footer {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 12px 20px;
}
.actions { margin-top: 28px; }
.pill {
  padding: 10px 20px;
  border: 1px solid var(--vp-c-border);
  border-radius: 99px;
  font: 550 .9rem/1.5 var(--vp-font-family-base);
  color: var(--vp-c-text-1);
}
.pill:hover { border-color: currentColor; text-decoration: none; }
.primary { background: var(--vp-c-brand-1); border-color: transparent; color: var(--vp-c-bg); }
.primary:hover { background: var(--vp-c-brand-2); border-color: transparent; }
.cinema { max-width: 820px; margin: 48px auto 0; }
video {
  width: 100%;
  aspect-ratio: 16/9;
  background: #13161b;
  border-radius: 8px;
}
video:fullscreen { border-radius: 0; }
small { display: block; margin-top: 12px; }
small a { display: inline-block; margin-left: 6px; font-size: inherit; }
article section {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  align-items: center;
  gap: 32px 2%;
}
article section > div { grid-column: span 4; }
figure, picture { grid-column: span 8; margin-left: 5%; }
article section:nth-child(even) > :last-child {
  grid-area: 1 / 1 / 2 / 9;
  margin: 0 5% 0 0;
}
article img { width: 100%; }
figure a { display: block; }
figure a img { margin-bottom: 10px; cursor: zoom-in; }
.pair, .execution, picture, figure a img {
  padding: 8px;
  background: #f7f8f8;
  border: 1px solid #dedee3;
  border-radius: 8px;
}
.pair { display: grid; grid-template-columns: 1fr 1fr; align-items: center; }
.revision { grid-template-columns: 39fr 29fr; gap: 12px; }
.execution img + img { max-width: 328px; }
pre {
  display: inline-block;
  max-width: 100%;
  margin-top: 32px;
  padding: 14px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  border-radius: 6px;
  background: var(--vp-code-block-bg);
  color: var(--vp-c-text-1);
  font-size: .85rem;
  user-select: all;
}
[role=status] { min-height: 1.65em; font-size: .9rem; }
.start { padding-bottom: 0; }
nav.actions { margin: 12px 0 56px; }
footer { padding: 28px 0; }
footer a:hover, footer a:focus-visible { color: var(--vp-c-brand-1); }
@media (prefers-reduced-motion: no-preference) {
  @supports (animation-timeline: view()) {
    article section > * {
      animation: enter linear both;
      animation-timeline: view();
      animation-range: entry 0% entry 35%;
    }
    @keyframes enter {
      from { opacity: .65; transform: translateY(24px); }
    }
  }
}
@media (max-width: 950px) {
  .landing { max-width: 650px; }
  article section { display: flex; flex-direction: column; align-items: stretch; }
  article section > :last-child, article section:nth-child(even) > :last-child { margin: 0; }
}
@media (max-width: 600px) {
  video:not(:fullscreen)::cue { font-size: 14px; }
  .pair { grid-template-columns: 1fr; }
  .actions { gap: 12px; }
  .pill { padding-inline: 15px; }
  .cinema { margin-top: 32px; }
}
</style>
