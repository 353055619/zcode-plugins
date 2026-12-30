import { readFileSync } from "node:fs";
import { configure } from "./config.js";
configure(
  JSON.parse(
    readFileSync(new URL("./public/deployment.json", import.meta.url), "utf8"),
  ),
);
