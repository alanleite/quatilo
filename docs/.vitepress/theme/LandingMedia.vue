<script setup>
import { withBase } from "vitepress";
import { onBeforeUnmount, onMounted, ref } from "vue";
import media from "./landing-media.json";

const props = defineProps({
  spec: { type: Object, required: true },
  side: { type: String, default: "right" },
});

const alts = {
  target: "How will we know it worked? The add-to-cart rate on product pages rises by at least one percentage point.",
  known: "What do we already know? 31 of 40 shoppers recalled the delivery date; 27 said they would add the shoes without asking support.",
  "mockup-detail": "Version 1 of the Trail Runner page with two numbered comment pins, on the delivery date and on Add to cart.",
  "mockup-comment-m": "Leo: Put the cut-off on the same line as the date. Two lines push Add to cart below the fold on a phone.",
  approved: "Approval 2 of 2, minimum 2 people, rule met: product and engineering approved.",
  "approved-m": "Approval 2 of 2, minimum 2 people, rule met: product and engineering approved.",
  "revised-change-m": "What shoppers will see in version 2: the date and the cut-off on one line under the price.",
  "review-merge": "Merge: waiting for approval on GitHub.",
  "review-merge-m": "Merge: waiting for approval on GitHub.",
  "merged-banner-m": "Merged. PRs merged: api and web.",
  "guard-page-m": "Page errors for A and B stay under the 0.005 limit over the whole exposure window.",
  "ab-bars-m": "Add-to-cart: A, control, 0.081 across 19,240 samples; B, treatment, 0.094 across 19,180.",
  "ab-decision-m": "Launch decision: the window ended. Promote treatment to 100%, turn off exposure or ask for a new check.",
  "reading-evidence-m": "What the evidence supports: 1.3 points above control over the whole window; confirmed for in-stock products.",
  "learned-card": "What did we learn? The treatment's add-to-cart rate was 1.3 points above control over the whole window.",
  "learned-card-m": "What did we learn? The treatment's add-to-cart rate was 1.3 points above control over the whole window.",
};

const src = (id, theme) => withBase(`/story/ui/${id}-${theme}.webp`);
const size = (id) => media.widgets[id];
const place = (item) => ({ left: `${item.x}%`, top: `${item.y}%`, width: `${item.w}%`, zIndex: item.z ?? 1 });

// Browsers without scroll-driven animations get the same entrance once, when the figure scrolls into view.
const figure = ref(null);
const fallback = ref(false);
const shown = ref(false);
let observer;
onMounted(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || CSS.supports("animation-timeline: view()") || !("IntersectionObserver" in window)) return;
  fallback.value = true;
  observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    shown.value = true;
    observer.disconnect();
  }, { threshold: 0.25 });
  observer.observe(figure.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <figure ref="figure" class="media" :class="[`side-${side}`, { io: fallback, in: shown }]">
    <div class="stage desktop" :style="{ aspectRatio: spec.aspect }">
      <span class="tilt-wrap" aria-hidden="true">
        <span class="tilt">
          <img class="light" :src="src(`layout-${spec.layout}`, 'light')" alt="" loading="lazy" decoding="async">
          <img class="dark" :src="src(`layout-${spec.layout}`, 'dark')" alt="" loading="lazy" decoding="async">
        </span>
      </span>
      <span v-for="(item, index) in spec.front" :key="item.id" class="shot" :style="place(item)">
        <span class="enter" :style="{ '--i': index }">
          <span class="float">
            <img class="light" :src="src(item.id, 'light')" :width="size(item.id)[0]" :height="size(item.id)[1]" :alt="alts[item.id] || ''" loading="lazy" decoding="async">
            <img class="dark" :src="src(item.id, 'dark')" :width="size(item.id)[0]" :height="size(item.id)[1]" alt="" loading="lazy" decoding="async">
          </span>
        </span>
      </span>
    </div>

    <!-- Phones: Acme's own phone layout for wide widgets, overlapping in a column. -->
    <div class="phone">
      <span class="phone-screen" aria-hidden="true">
        <span class="tilt">
          <img class="light" :src="src(`layout-${spec.layout}`, 'light')" alt="" loading="lazy" decoding="async">
          <img class="dark" :src="src(`layout-${spec.layout}`, 'dark')" alt="" loading="lazy" decoding="async">
        </span>
      </span>
      <span v-for="(id, index) in spec.mobile" :key="id" class="shot" :class="`n${index}`" :style="{ width: `${Math.min(92, size(id)[0] / 3.6)}%` }">
        <span class="enter" :style="{ '--i': index }">
          <span class="float">
            <img class="light" :src="src(id, 'light')" :width="size(id)[0]" :height="size(id)[1]" :alt="alts[id] || ''" loading="lazy" decoding="async">
            <img class="dark" :src="src(id, 'dark')" :width="size(id)[0]" :height="size(id)[1]" alt="" loading="lazy" decoding="async">
          </span>
        </span>
      </span>
    </div>
  </figure>
</template>

<style scoped>
.media {
  position: relative;
  view-timeline: --media block;
}
img {
  display: block;
  width: 100%;
  height: auto;
}
.dark { display: none; }
:global(html.dark .media .light) { display: none; }
:global(html.dark .media .dark) { display: block; }

.stage {
  position: relative;
  width: 100%;
}
.shot {
  position: absolute;
  display: block;
}
.enter, .float { display: block; }
.shot img {
  filter: drop-shadow(0 1px 2px rgb(15 23 42 / .07)) drop-shadow(0 14px 32px rgb(15 23 42 / .13));
}
:global(html.dark .media .shot img) {
  filter: drop-shadow(0 0 .5px rgb(255 255 255 / .35)) drop-shadow(0 16px 36px rgb(0 0 0 / .6));
}

/* The Studio screen in perspective, bleeding off the page edge. */
.tilt-wrap {
  position: absolute;
  top: 0;
  bottom: 0;
  overflow: hidden;
  -webkit-mask-image: linear-gradient(transparent, #000 8%, #000 62%, transparent);
  mask-image: linear-gradient(transparent, #000 8%, #000 62%, transparent);
}
.side-right .tilt-wrap { left: 0; right: -55%; }
.side-left .tilt-wrap { left: -55%; right: 0; }
.tilt {
  --ry: -24deg;
  --ry0: -42deg;
  --rx: 9deg;
  --rx0: 16deg;
  --shift: 8%;
  position: absolute;
  top: 5%;
  width: 92%;
  display: block;
  transform: perspective(1600px) rotateY(var(--ry)) rotateX(var(--rx));
  transform-origin: left center;
  -webkit-mask-image: linear-gradient(var(--fade), #000 35%, transparent 96%);
  mask-image: linear-gradient(var(--fade), #000 35%, transparent 96%);
}
.side-right .tilt { left: 6%; --fade: to right; }
.side-left .tilt { right: 6%; --fade: to left; --ry: 24deg; --ry0: 42deg; --shift: -8%; transform-origin: right center; }
.tilt img { border-radius: 14px; }

.phone { display: none; }

@media (max-width: 600px) {
  .desktop { display: none; }
  .phone {
    display: flex;
    flex-direction: column;
    position: relative;
    overflow-x: clip;
    padding-bottom: 24px;
  }
  .phone .shot { position: relative; }
  .phone .shot.n0 { margin-right: 6%; }
  .phone .shot.n1 { align-self: flex-end; margin-top: -5%; }
  .phone-screen {
    position: relative;
    display: block;
    width: 112%;
    aspect-ratio: 1440 / 900;
    margin-bottom: -30%;
    overflow: hidden;
    -webkit-mask-image: linear-gradient(to right, #000 40%, transparent 95%), linear-gradient(#000 25%, transparent 80%);
    mask-image: linear-gradient(to right, #000 40%, transparent 95%), linear-gradient(#000 25%, transparent 80%);
    -webkit-mask-composite: source-in;
    mask-composite: intersect;
  }
  .phone-screen .tilt {
    --ry: -30deg;
    --ry0: -48deg;
    --rx: 12deg;
    --rx0: 20deg;
    --shift: 6%;
    inset: 0 auto auto 0;
    width: 100%;
    transform: perspective(700px) rotateY(var(--ry)) rotateX(var(--rx));
    transform-origin: left top;
    -webkit-mask-image: none;
    mask-image: none;
  }
  .phone-screen .tilt img { border-radius: 10px; }
}

/* Motion: transform and opacity only, and nothing moves when the visitor asks for reduced motion. */
@keyframes settle {
  from {
    opacity: 0;
    transform: perspective(1600px) translateX(var(--shift)) rotateY(var(--ry0)) rotateX(var(--rx0)) scale(.94);
  }
}
@keyframes rise {
  from { opacity: 0; transform: translate3d(0, 56px, 0) scale(.9); }
}
@keyframes drift {
  from { transform: translate3d(0, 28px, 0); }
  to { transform: translate3d(0, -28px, 0); }
}
@keyframes counter-drift {
  from { transform: translate3d(0, -10px, 0); }
  to { transform: translate3d(0, 10px, 0); }
}
@keyframes float {
  from { transform: translate3d(0, -4px, 0); }
  to { transform: translate3d(0, 4px, 0); }
}
@media (max-width: 600px) {
  @keyframes settle {
    from {
      opacity: 0;
      transform: perspective(700px) translateX(var(--shift)) rotateY(var(--ry0)) rotateX(var(--rx0)) scale(.94);
    }
  }
}

@media (prefers-reduced-motion: no-preference) {
  .float {
    animation: float calc(5.5s + var(--i) * 1.3s) ease-in-out calc(var(--i) * -2.1s) infinite alternate;
  }
  .tilt, .enter { will-change: transform, opacity; }

  @supports (animation-timeline: view()) {
    .tilt {
      animation: settle linear both;
      animation-timeline: --media;
      animation-range: cover 4% cover 48%;
    }
    .enter {
      animation: rise linear both;
      animation-timeline: --media;
      animation-range: cover calc(18% + var(--i) * 9%) cover calc(42% + var(--i) * 7%);
    }
    .shot {
      animation: drift linear both;
      animation-timeline: --media;
      animation-range: cover 0% cover 100%;
    }
    .tilt-wrap, .phone-screen {
      animation: counter-drift linear both;
      animation-timeline: --media;
      animation-range: cover 0% cover 100%;
    }
  }

  .io .tilt {
    transition: transform 1.2s cubic-bezier(.2, .75, .2, 1), opacity .9s ease-out;
  }
  .io .enter {
    transition: transform .9s cubic-bezier(.2, .75, .25, 1.15), opacity .7s ease-out;
    transition-delay: calc(.35s + var(--i) * .18s);
  }
  .io:not(.in) .tilt {
    opacity: 0;
    transform: perspective(1600px) translateX(var(--shift)) rotateY(var(--ry0)) rotateX(var(--rx0)) scale(.94);
  }
  .io:not(.in) .enter {
    opacity: 0;
    transform: translate3d(0, 56px, 0) scale(.9);
  }
}
</style>
