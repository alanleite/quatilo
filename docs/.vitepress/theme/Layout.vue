<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from "vue";
import { onContentUpdated, useData } from "vitepress";
import DefaultTheme from "vitepress/theme";
import DiagramViewer from "./DiagramViewer.vue";

const { page, theme } = useData();
const group = computed(() => {
  const path = "/" + page.value.relativePath.replace(/(?:^|\/)index\.md$/, "").replace(/\.md$/, "");
  const sidebar = theme.value.sidebar;
  const groups = Array.isArray(sidebar) ? sidebar : Object.values(sidebar || {}).flat();
  const contains = (items) => items?.some((item) =>
    item.link?.replace(/\.html$/, "").replace(/\/$/, "") === path.replace(/\/$/, "") ||
    contains(item.items)
  );
  return groups.find((item) => contains(item.items))?.text?.toLowerCase();
});

// The page's level 2 and 3 headings, listed under its entry in the left sidebar.
const headings = ref([]);
const target = shallowRef(null);
const active = ref("");

const headingText = (heading) =>
  [...heading.childNodes]
    .filter((node) => !node.classList?.contains("header-anchor"))
    .map((node) => node.textContent)
    .join("")
    .trim();

function updateActive() {
  const passed = headings.value.filter(
    ({ element }) => element.getBoundingClientRect().top <= 140,
  );
  active.value = passed.at(-1)?.id ?? "";
}

async function collect() {
  await nextTick();
  headings.value = [...document.querySelectorAll(".vp-doc h2[id], .vp-doc h3[id]")].map(
    (element) => ({
      id: element.id,
      level: Number(element.tagName[1]),
      text: headingText(element),
      element,
    }),
  );
  target.value = document.querySelector(".VPSidebar .VPSidebarItem.is-active");
  updateActive();
}

onContentUpdated(collect);
onMounted(() => {
  collect();
  window.addEventListener("scroll", updateActive, { passive: true });
});
onUnmounted(() => window.removeEventListener("scroll", updateActive));
</script>

<template>
  <DefaultTheme.Layout>
    <template #doc-before>
      <div v-if="group" class="doc-group-label">// {{ group }}</div>
    </template>
  </DefaultTheme.Layout>
  <DiagramViewer />
  <Teleport v-if="target && headings.length" :to="target">
    <ul class="page-headings">
      <li v-for="h in headings" :key="h.id" :class="['level-' + h.level, { active: h.id === active }]">
        <a :href="'#' + h.id">{{ h.text }}</a>
      </li>
    </ul>
  </Teleport>
</template>
