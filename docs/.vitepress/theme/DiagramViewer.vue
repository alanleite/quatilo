<script setup>
import { nextTick, onMounted, onUnmounted, ref } from "vue";
import { onContentUpdated } from "vitepress";

const open = ref(false);
const stage = ref(null);
const closeButton = ref(null);
const view = ref({ x: 0, y: 0, scale: 1 });
const pointers = new Map();
let opener = null;
let moved = false;
let pinch = null;

const rootZoom = () => parseFloat(getComputedStyle(document.documentElement).zoom) || 1;

function prepare() {
  for (const diagram of document.querySelectorAll(".vp-doc .mermaid")) {
    diagram.setAttribute("role", "button");
    diagram.setAttribute("tabindex", "0");
    diagram.setAttribute("aria-label", "Open the diagram full screen");
  }
}

async function show(diagram) {
  const svg = diagram.querySelector("svg");
  if (!svg) return;
  opener = diagram;
  view.value = { x: 0, y: 0, scale: 1 };
  open.value = true;
  document.body.style.overflow = "hidden";
  await nextTick();
  const copy = svg.cloneNode(true);
  const id = `${svg.id}-full`;
  copy.id = id;
  for (const style of copy.querySelectorAll("style")) {
    style.textContent = style.textContent.replaceAll(new RegExp(`#${svg.id}(?![\\w-])`, "g"), `#${id}`);
  }
  copy.removeAttribute("style");
  copy.setAttribute("width", "100%");
  copy.setAttribute("height", "100%");
  stage.value.replaceChildren(copy);
  closeButton.value.focus();
}

function hide() {
  open.value = false;
  pointers.clear();
  document.body.style.overflow = "";
  opener?.focus();
}

function onDocumentClick(event) {
  const diagram = event.target.closest?.(".vp-doc .mermaid");
  if (diagram && !event.target.closest("a")) show(diagram);
}

function onKeydown(event) {
  if (open.value && event.key === "Escape") hide();
  const diagram = event.target.closest?.(".vp-doc .mermaid");
  if (!open.value && diagram && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    show(diagram);
  }
}

function zoomAt(clientX, clientY, factor) {
  const rect = stage.value.parentElement.getBoundingClientRect();
  const { x, y, scale } = view.value;
  const next = Math.min(8, Math.max(0.5, scale * factor));
  const z = rootZoom();
  const px = (clientX - rect.left) / z - rect.width / z / 2;
  const py = (clientY - rect.top) / z - rect.height / z / 2;
  const k = next / scale;
  view.value = { x: px - (px - x) * k, y: py - (py - y) * k, scale: next };
}

function onWheel(event) {
  event.preventDefault();
  zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.002));
}

function onPointerDown(event) {
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  event.currentTarget.setPointerCapture(event.pointerId);
  moved = false;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = Math.hypot(a.x - b.x, a.y - b.y);
  }
}

function onPointerMove(event) {
  const last = pointers.get(event.pointerId);
  if (!last) return;
  const current = { x: event.clientX, y: event.clientY };
  pointers.set(event.pointerId, current);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, distance / pinch);
    pinch = distance;
  } else {
    const z = rootZoom();
    const dx = (current.x - last.x) / z;
    const dy = (current.y - last.y) / z;
    if (Math.abs(dx) + Math.abs(dy) > 0) moved = true;
    view.value = { ...view.value, x: view.value.x + dx, y: view.value.y + dy };
  }
}

function onPointerUp(event) {
  pointers.delete(event.pointerId);
  if (pointers.size < 2) pinch = null;
}

function onStageClick(event) {
  if (moved) return;
  if (event.target === event.currentTarget || event.target.tagName === "svg") hide();
}

onContentUpdated(prepare);
onMounted(() => {
  prepare();
  document.addEventListener("click", onDocumentClick);
  document.addEventListener("keydown", onKeydown);
});
onUnmounted(() => {
  document.removeEventListener("click", onDocumentClick);
  document.removeEventListener("keydown", onKeydown);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="diagram-viewer"
      role="dialog"
      aria-modal="true"
      aria-label="Diagram"
      @click="onStageClick"
      @wheel="onWheel"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @dblclick="view = { x: 0, y: 0, scale: 1 }"
    >
      <div
        ref="stage"
        class="diagram-viewer-stage"
        :style="{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }"
      />
      <button
        ref="closeButton"
        class="diagram-viewer-close"
        type="button"
        aria-label="Close"
        @click.stop="hide"
        @pointerdown.stop
      >
        ×
      </button>
    </div>
  </Teleport>
</template>
