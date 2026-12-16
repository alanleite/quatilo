<script setup>
import { withBase } from "vitepress";
import { ref } from "vue";
import VPSocialLink from "vitepress/dist/client/theme-default/components/VPSocialLink.vue";
import LandingMedia from "./LandingMedia.vue";

const repository = "https://github.com/alanleite/quatilo";
const demo = null;
const install = "curl -fsSL https://raw.githubusercontent.com/alanleite/quatilo/main/install.sh | sh";
const feedback = ref("");

// Three treatments of the product imagery for review: a (floating cut-outs),
// b (faded Studio screen with the key widget lifted), c (Studio screen in perspective).
const variant = import.meta.env.VITE_LANDING_MEDIA || "b";
const media = {
  define: {
    aspect: "700 / 412", tiltAspect: "700 / 440",
    float: [{ id: "why", x: 0, y: 0, w: 38 }, { id: "target", x: 31, y: 29, w: 38, z: 2 }, { id: "known", x: 62, y: 58, w: 38, z: 3 }],
    layout: "define-0", crop: [290, 110, 1110, 650], lift: [{ id: "known", at: "known", w: 44 }],
    front: [{ id: "target", x: 4, y: 52, w: 40, z: 2 }, { id: "known", x: 50, y: 36, w: 46, z: 3 }],
    mobile: ["target", "known"],
  },
  mockup: {
    aspect: "700 / 420", tiltAspect: "700 / 440",
    float: [{ id: "mockup-frame", x: 0, y: 0, w: 84 }, { id: "mockup-comment-m", x: 42, y: 68, w: 58, z: 2 }],
    layout: "mockup-0", crop: [200, 130, 1000, 780], lift: [{ id: "mockup-comment-m", at: "mockup-comment", w: 56 }],
    front: [{ id: "mockup-detail", x: 4, y: 6, w: 44 }, { id: "mockup-comment-m", x: 38, y: 66, w: 58, z: 2 }],
    mobile: ["mockup-detail", "mockup-comment-m"],
  },
  approvals: {
    aspect: "700 / 360", tiltAspect: "700 / 420",
    float: [{ id: "revised-frame", x: 0, y: 14, w: 62 }, { id: "approved", x: 65, y: 0, w: 35, z: 2 }],
    layout: "revision-0", crop: [480, 30, 960, 700], lift: [{ id: "approved", at: "approved", w: 36 }],
    front: [{ id: "revised-change-m", x: 2, y: 44, w: 54 }, { id: "approved", x: 60, y: 6, w: 36, z: 2 }],
    mobile: ["approved-m", "revised-change-m"],
  },
  merge: {
    aspect: "700 / 350", tiltAspect: "700 / 390",
    float: [{ id: "review-steps", x: 0, y: 0, w: 86 }, { id: "review-wait-m", x: 40, y: 43, w: 56, z: 2 }, { id: "merged-banner-m", x: 4, y: 77, w: 50, z: 3 }],
    layout: "review-0", crop: [250, 290, 1150, 610], lift: [{ id: "review-merge", at: "review-merge", w: 36 }],
    front: [{ id: "merged-banner-m", x: 4, y: 70, w: 52 }, { id: "review-merge", x: 50, y: 30, w: 38, z: 2 }],
    mobile: ["review-merge-m", "merged-banner-m"],
  },
  guardrails: {
    aspect: "700 / 400", tiltAspect: "700 / 420",
    float: [{ id: "guard-api", x: 24, y: 0, w: 72 }, { id: "guard-page", x: 0, y: 21, w: 84, z: 2 }],
    layout: "launch-0", crop: [380, 0, 900, 800], lift: [{ id: "guard-page", at: "guard-page", w: 87 }],
    front: [{ id: "guard-page-m", x: 40, y: 34, w: 56 }],
    mobile: ["guard-page-m"],
  },
  decision: {
    aspect: "700 / 330", tiltAspect: "700 / 390",
    float: [{ id: "ab-bars", x: 0, y: 0, w: 86 }, { id: "ab-decision-m", x: 46, y: 40, w: 52, z: 2 }],
    layout: "launch-1", crop: [380, 0, 900, 800], lift: [{ id: "ab-bars", at: "ab-bars", w: 87 }, { id: "ab-decision-m", at: "ab-decision", w: 52, dy: -4 }],
    front: [{ id: "ab-bars-m", x: 4, y: 22, w: 56 }, { id: "ab-decision-m", x: 44, y: 46, w: 52, z: 2 }],
    mobile: ["ab-bars-m", "ab-decision-m"],
  },
  learning: {
    aspect: "700 / 330", tiltAspect: "700 / 400",
    float: [{ id: "reading-evidence-m", x: 0, y: 0, w: 52 }, { id: "learned-card", x: 55, y: 22, w: 43, z: 2 }],
    layout: "learned-1", crop: [300, 220, 1100, 680], lift: [{ id: "learned-card", at: "learned-card", w: 44 }],
    front: [{ id: "reading-evidence-m", x: 2, y: 40, w: 50 }, { id: "learned-card", x: 52, y: 26, w: 44, z: 2 }],
    mobile: ["reading-evidence-m", "learned-card-m"],
  },
};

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
  <div class="page">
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
          <LandingMedia :spec="media.define" :variant="variant" side="right" />
        </section>
        <section>
          <div>
            <div class="doc-group-label">Design review</div>
            <h3>What fits on a phone?</h3>
            <p>An agent drafts the spec and preview. Maya approves, but Quatilo waits for engineering. Leo pins a comment:</p>
            <blockquote>“Put the cut-off on the same line as the date. Two lines push Add to cart below the fold on a phone.”</blockquote>
            <p>Leo requests changes. The agent writes version 2.</p>
          </div>
          <LandingMedia :spec="media.mockup" :variant="variant" side="left" />
        </section>
        <section>
          <div>
            <div class="doc-group-label">Spec approval</div>
            <h3>New version, new approvals.</h3>
            <p><strong>Maya’s first approval stays with version 1.</strong> Now the date and cut-off fit on one line. Maya and Leo both approve version 2. Only then can the agent plan the work.</p>
          </div>
          <LandingMedia :spec="media.approvals" :variant="variant" side="right" />
        </section>
        <section>
          <div>
            <div class="doc-group-label">Implementation</div>
            <h3>Tests pass. Can we merge?</h3>
            <p>Sam reviews and approves the plan: build the delivery estimate API, put the date behind a feature flag and check the layout at 375 pixels.</p>
            <p><strong>Agents build and test the change.</strong> Quatilo waits for code review before merging both pull requests.</p>
            <a :href="withBase('/product/workspace.html')">Explore the workspace →</a>
          </div>
          <LandingMedia :spec="media.merge" :variant="variant" side="left" />
        </section>
        <section>
          <div>
            <div class="doc-group-label">Launch guardrails</div>
            <h3>What keeps the test safe?</h3>
            <p><strong>Quatilo checks for errors every 15 minutes for two hours.</strong> Half the product page sessions show the shipping range (A), half the date (B).</p>
            <p>Page errors rise briefly in B. Both groups stay below the red lines: 0.5% for page errors per group and 2% across the API.</p>
          </div>
          <LandingMedia :spec="media.guardrails" :variant="variant" side="right" />
        </section>
        <section>
          <div>
            <div class="doc-group-label">Rollout decision</div>
            <h3>Show the date to everyone?</h3>
            <p><strong>The add-to-cart rate is 9.4% with the date and 8.1% without it.</strong> The gain of 1.3 percentage points (about 16%) beats Maya’s one-point target.</p>
            <p>Quatilo waits for Sam: expand, turn off the date or check again? <strong>Sam rolls it out to everyone.</strong></p>
          </div>
          <LandingMedia :spec="media.decision" :variant="variant" side="left" />
        </section>
        <section>
          <div>
            <div class="doc-group-label">Findings</div>
            <h3>What did the team learn?</h3>
            <p>Maya records the result and reviews the agent’s interpretation. The evidence supports showing a date for <strong>in-stock products</strong>. A question for the next experiment: would a date help in the cart or at checkout too?</p>
            <a :href="withBase('/story/learned.webp')" target="_blank" rel="noopener">See the outcome on mobile ↗</a>
          </div>
          <LandingMedia :spec="media.learning" :variant="variant" side="right" />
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
  </div>
</template>

<style scoped>
.page { overflow-x: clip; }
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
figure { grid-column: span 8; margin-left: 5%; }
article section:nth-child(even) > :last-child {
  grid-area: 1 / 1 / 2 / 9;
  margin: 0 5% 0 0;
}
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
  .actions { gap: 12px; }
  .pill { padding-inline: 15px; }
  .cinema { margin-top: 32px; }
}
</style>
