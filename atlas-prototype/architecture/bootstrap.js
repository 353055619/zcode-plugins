import { configure } from "./config.js";
async function start() {
  const response = await fetch("./deployment.json", { cache: "no-store" });
  if (!response.ok)
    throw new Error("无法读取 deployment.json (" + response.status + ")");
  configure(await response.json());
  await import("./main.jsx");
}
start().catch((error) => {
  document.getElementById("root").textContent =
    "原型加载失败，请检查配置并刷新。" + error.message;
  console.error(error);
});
