import path from "node:path";
import { REPO_ROOT } from "../config/files.js";

const pkg = (name: string) => path.join(REPO_ROOT, "packages", name);

/** The SDK downloads offered at /v1/sdk/. */
export const SDK_ZIPS = [
  {
    urls: ["esp8266.zip", "esp32.zip", "arduino.zip"],
    filename: "electrorex-arduino.zip",
    folders: [{ dir: pkg("sdk-arduino"), prefix: "Electrorex/" }],
  },
  {
    urls: ["raspberry-python.zip"],
    filename: "electrorex-python.zip",
    folders: [{ dir: pkg("sdk-python"), prefix: "electrorex-python/" }],
  },
  {
    urls: ["linux-node.zip"],
    filename: "electrorex-node.zip",
    folders: [
      { dir: pkg("sdk-ts"), prefix: "electrorex-node/sdk-ts/" },
      { dir: pkg("bridge-node"), prefix: "electrorex-node/bridge-node/" },
    ],
  },
];
