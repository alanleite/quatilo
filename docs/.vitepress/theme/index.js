import DefaultTheme from "vitepress/theme";
import mermaid from "mermaid";
import Status from "./Status.vue";
import Layout from "./Layout.vue";
import "@fontsource-variable/geist";
import "@fontsource-variable/jetbrains-mono";
import "./custom.css";

mermaid.startOnLoad = false;

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component("Status", Status);
  },
};
