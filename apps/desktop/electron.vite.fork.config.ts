import { resolve } from "path";
import official from "./electron.vite.config";

// The "Multica PDCA" app: official sources, except for what would control the
// agents' daemon or replace this app with the official one.
const base = official as { main: object };

export default {
  ...base,
  main: {
    ...base.main,
    resolve: {
      alias: [
        { find: /^\.\/daemon-manager$/, replacement: resolve("src/main/fork/daemon-manager.ts") },
        { find: /^\.\/updater$/, replacement: resolve("src/main/fork/updater.ts") },
      ],
    },
  },
};
