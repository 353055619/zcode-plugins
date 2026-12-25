import React from "react";
import { createRoot } from "react-dom/client";
const tree = new URLSearchParams(location.search).has("tree");
async function mount() {
  if (tree) await import("./styles.css");
  const View = tree
    ? (await import("./App")).App
    : (await import("./Atlas")).Atlas;
  createRoot(document.getElementById("root")).render(
    <React.StrictMode>
      <View />
    </React.StrictMode>,
  );
}
mount();
