import path from "node:path";
import { fileURLToPath } from "node:url";
import type { StorybookConfig } from "@storybook/nextjs-vite";

const dirname =
  typeof __dirname !== "undefined"
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

const config: StorybookConfig = {
  stories: [
    "../components/mda/**/*.stories.@(ts|tsx)",
    "../components/ui/**/*.stories.@(ts|tsx)",
  ],
  addons: [
    "@storybook/addon-docs",
    "@storybook/addon-a11y",
    "@storybook/addon-vitest",
    "@chromatic-com/storybook",
  ],
  framework: {
    name: "@storybook/nextjs-vite",
    options: {},
  },
  staticDirs: ["../public"],
  async viteFinal(config) {
    config.resolve ??= {};
    const alias = config.resolve.alias;
    const helpActionsMock = path.join(dirname, "mocks/help-actions.ts");
    if (Array.isArray(alias)) {
      alias.push({ find: "@/app/help/actions", replacement: helpActionsMock });
    } else {
      config.resolve.alias = {
        ...(alias ?? {}),
        "@/app/help/actions": helpActionsMock,
      };
    }
    return config;
  },
};

export default config;
