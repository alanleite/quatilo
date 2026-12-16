<script setup>
import { withBase } from "vitepress";
import { computed } from "vue";
import media from "./landing-media.json";

const props = defineProps({
  spec: { type: Object, required: true },
  variant: { type: String, required: true },
  side: { type: String, default: "right" },
});

const alts = {
  why: "Why does it matter? Shoppers ask support when an order will arrive before they buy.",
  target: "How will we know it worked? The add-to-cart rate on product pages rises by at least one percentage point.",
  known: "What do we already know? 31 of 40 shoppers recalled the delivery date; 27 said they would add the shoes without asking support.",
  "mockup-frame": "Version 1 of the Trail Runner page with two numbered comment pins, on the delivery date and on Add to cart.",
  "mockup-detail": "Version 1 of the Trail Runner page with two numbered comment pins, on the delivery date and on Add to cart.",
  "mockup-comment-m": "Leo: Put the cut-off on the same line as the date. Two lines push Add to cart below the fold on a phone.",
  approved: "Approval 2 of 2, minimum 2 people, rule met: product and engineering approved.",
  "approved-m": "Approval 2 of 2, minimum 2 people, rule met: product and engineering approved.",
  "revised-frame": "Version 2 of the Trail Runner page: Arrives Thursday · order within 3 h 12 min, on one line above Add to cart.",
  "revised-change-m": "What shoppers will see in version 2: the date and the cut-off on one line under the price.",
  "review-steps": "Implement done, validate done, merge waiting for approval on GitHub.",
  "review-merge": "Merge: waiting for approval on GitHub.",
  "review-merge-m": "Merge: waiting for approval on GitHub.",
  "merged-banner-m": "Merged. PRs merged: api and web.",
  "review-wait-m": "Waiting for approval on GitHub. No work is running. The merge resumes when the PR is approved.",
  "guard-page": "Page errors for A and B stay under the 0.005 limit over the whole exposure window.",
  "guard-page-m": "Page errors for A and B stay under the 0.005 limit over the whole exposure window.",
  "guard-api": "Service-wide API errors stay under the 0.02 limit.",
  "ab-bars": "Add-to-cart: A, control, 0.081 across 19,240 samples; B, treatment, 0.094 across 19,180.",
  "ab-bars-m": "Add-to-cart: A, control, 0.081 across 19,240 samples; B, treatment, 0.094 across 19,180.",
  "ab-decision-m": "Launch decision: the window ended. Promote treatment to 100%, turn off exposure or ask for a new check.",
  "reading-evidence-m": "What the evidence supports: 1.3 points above control over the whole window; confirmed for in-stock products.",
  "learned-card": "What did we learn? The treatment's add-to-cart rate was 1.3 points above control over the whole window.",
  "learned-card-m": "What did we learn? The treatment's add-to-cart rate was 1.3 points above control over the whole window.",
};

const src = (id, theme) => withBase(`/story/ui/${id}-${theme}.webp`);
const size = (id) => media.widgets[id];
const layout = computed(() => props.spec.layout && media.layouts[props.spec.layout]);

const place = (item) => ({ left: `${item.x}%`, top: `${item.y}%`, width: `${item.w}%`, zIndex: item.z ?? 1 });

const crop = computed(() => {
  const [x0, y0, cw, ch] = props.spec.crop;
  return {
    aspect: `${cw} / ${ch}`,
    layout: { width: `${(1440 / cw) * 100}%`, left: `${(-x0 / cw) * 100}%`, top: `${(-y0 / ch) * 100}%` },
    lift: (props.spec.lift || []).map((item) => {
      const [rx, ry, rw, rh] = layout.value.rects[item.at];
      const cx = ((rx + rw / 2 - x0) / cw) * 100;
      const cy = ((ry + rh / 2 - y0) / ch) * 100;
      const left = Math.min(Math.max(cx - item.w / 2, 1), 99 - item.w);
      return { ...item, style: { left: `${left}%`, top: `${cy + (item.dy || 0)}%`, width: `${item.w}%` } };
    }),
  };
});
</script>

<template>
  <figure class="media" :class="[`v-${variant}`, `side-${side}`]">
    <!-- A: cut-out widgets layered on the page, no layout behind. -->
    <div v-if="variant === 'a'" class="stage desktop" :style="{ aspectRatio: spec.aspect }">
      <span v-for="item in spec.float" :key="item.id" class="shot" :style="place(item)">
        <img class="light" :src="src(item.id, 'light')" :width="size(item.id)[0]" :height="size(item.id)[1]" :alt="alts[item.id] || ''" loading="lazy" decoding="async">
        <img class="dark" :src="src(item.id, 'dark')" :width="size(item.id)[0]" :height="size(item.id)[1]" alt="" loading="lazy" decoding="async">
      </span>
    </div>

    <!-- B: one faded slice of the full Studio screen, the key widget lifted on top. -->
    <div v-else-if="variant === 'b'" class="stage desktop" :style="{ aspectRatio: crop.aspect }">
      <span class="clip" aria-hidden="true">
        <span class="screen" :style="crop.layout">
          <img class="light" :src="src(`layout-${spec.layout}`, 'light')" alt="" loading="lazy" decoding="async">
          <img class="dark" :src="src(`layout-${spec.layout}`, 'dark')" alt="" loading="lazy" decoding="async">
        </span>
      </span>
      <span v-for="item in crop.lift" :key="item.id" class="shot lift" :style="item.style">
        <img class="light" :src="src(item.id, 'light')" :width="size(item.id)[0]" :height="size(item.id)[1]" :alt="alts[item.id] || ''" loading="lazy" decoding="async">
        <img class="dark" :src="src(item.id, 'dark')" :width="size(item.id)[0]" :height="size(item.id)[1]" alt="" loading="lazy" decoding="async">
      </span>
    </div>

    <!-- C: the whole Studio screen in perspective, bleeding off the page edge, widgets flat in front. -->
    <div v-else class="stage desktop" :style="{ aspectRatio: spec.tiltAspect || spec.aspect }">
      <span class="tilt-wrap" aria-hidden="true">
        <span class="tilt">
          <img class="light" :src="src(`layout-${spec.layout}`, 'light')" alt="" loading="lazy" decoding="async">
          <img class="dark" :src="src(`layout-${spec.layout}`, 'dark')" alt="" loading="lazy" decoding="async">
        </span>
      </span>
      <span v-for="item in spec.front" :key="item.id" class="shot" :style="place(item)">
        <img class="light" :src="src(item.id, 'light')" :width="size(item.id)[0]" :height="size(item.id)[1]" :alt="alts[item.id] || ''" loading="lazy" decoding="async">
        <img class="dark" :src="src(item.id, 'dark')" :width="size(item.id)[0]" :height="size(item.id)[1]" alt="" loading="lazy" decoding="async">
      </span>
    </div>

    <!-- Phones: Acme's own phone layout for wide widgets, overlapping in a column. -->
    <div class="phone">
      <span v-if="variant !== 'a'" class="phone-screen" :class="{ tilted: variant === 'c' }" aria-hidden="true">
        <img class="light" :src="src(`layout-${spec.layout}`, 'light')" alt="" loading="lazy" decoding="async">
        <img class="dark" :src="src(`layout-${spec.layout}`, 'dark')" alt="" loading="lazy" decoding="async">
      </span>
      <span v-for="(id, index) in spec.mobile" :key="id" class="shot" :class="`n${index}`" :style="{ width: `${Math.min(92, (size(id)[0] / 3.6))}%` }">
        <img class="light" :src="src(id, 'light')" :width="size(id)[0]" :height="size(id)[1]" :alt="alts[id] || ''" loading="lazy" decoding="async">
        <img class="dark" :src="src(id, 'dark')" :width="size(id)[0]" :height="size(id)[1]" alt="" loading="lazy" decoding="async">
      </span>
    </div>
  </figure>
</template>

<style scoped>
.media {
  position: relative;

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
  filter: drop-shadow(0 1px 2px rgb(15 23 42 / .07)) drop-shadow(0 14px 32px rgb(15 23 42 / .13));
}
:global(html.dark .media .shot) {
  filter: drop-shadow(0 0 .5px rgb(255 255 255 / .35)) drop-shadow(0 16px 36px rgb(0 0 0 / .6));
}

/* B */
.clip {
  position: absolute;
  inset: 0;
  overflow: hidden;
  -webkit-mask-image: linear-gradient(to right, transparent, #000 16%, #000 84%, transparent), linear-gradient(transparent, #000 14%, #000 80%, transparent);
  mask-image: linear-gradient(to right, transparent, #000 16%, #000 84%, transparent), linear-gradient(transparent, #000 14%, #000 80%, transparent);
  -webkit-mask-composite: source-in;
  mask-composite: intersect;
}
.screen {
  position: absolute;
  display: block;
  opacity: .78;
}
:global(html.dark .media .screen) { opacity: .72; }
.lift { transform: translateY(-50%); }

/* C */
.v-c .stage { perspective: 1600px; }
.tilt-wrap {
  position: absolute;
  top: 0;
  bottom: 0;
  overflow: hidden;
  perspective: 1600px;
  -webkit-mask-image: linear-gradient(transparent, #000 8%, #000 62%, transparent);
  mask-image: linear-gradient(transparent, #000 8%, #000 62%, transparent);
}
.side-right .tilt-wrap { left: 0; right: -55%; }
.side-left .tilt-wrap { left: -55%; right: 0; }
.tilt {
  position: absolute;
  top: 5%;
  width: 92%;
  display: block;
  -webkit-mask-image: linear-gradient(var(--fade), #000 35%, transparent 96%);
  mask-image: linear-gradient(var(--fade), #000 35%, transparent 96%);
}
.side-right .tilt { left: 6%; --fade: to right; transform: rotateY(-24deg) rotateX(9deg); transform-origin: left center; }
.side-left .tilt { right: 6%; --fade: to left; transform: rotateY(24deg) rotateX(9deg); transform-origin: right center; }
.tilt img { border-radius: 14px; }

.phone { display: none; }

@media (max-width: 600px) {
  .desktop { display: none; }
  .phone {
    display: flex;
    flex-direction: column;
    position: relative;
    overflow-x: clip;
    overflow-y: visible;
    padding-bottom: 24px;
  }
  .phone .shot { position: relative; }
  .phone .shot.n1 { align-self: flex-end; margin-top: -5%; }
  .phone .shot.n0 { margin-right: 6%; }
  .phone-screen {
    display: block;
    width: 100%;
    margin-bottom: -30%;
    opacity: .5;
    -webkit-mask-image: linear-gradient(#000 20%, transparent 75%);
    mask-image: linear-gradient(#000 20%, transparent 75%);
  }
  .phone-screen img { border-radius: 10px; }
  .phone-screen.tilted {
    width: 112%;
    opacity: 1;
    transform: perspective(700px) rotateY(-30deg) rotateX(12deg);
    transform-origin: left top;
    -webkit-mask-image: linear-gradient(to right, #000 40%, transparent 95%), linear-gradient(#000 25%, transparent 80%);
    mask-image: linear-gradient(to right, #000 40%, transparent 95%), linear-gradient(#000 25%, transparent 80%);
    -webkit-mask-composite: source-in;
    mask-composite: intersect;
  }
}
</style>
