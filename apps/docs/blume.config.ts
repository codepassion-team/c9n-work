import { defineConfig } from "blume";

export default defineConfig({
  title: "C9N Work Docs",
  description: "Install C9N Work, bring over your projects, and start a thread with your coding agent.",
  logo: { image: "/logo.svg", text: "C9N Work", href: "/" },
  github: { owner: "codepassion-team", repo: "c9n-work", dir: "apps/docs" },
  theme: { mode: "dark", toggle: false },
  content: { root: "./guide" },
  navigation: {
    sidebar: ["/", "/install", "/migration"],
    actions: [{ href: "https://github.com/codepassion-team/c9n-work/releases/latest", label: "Download" }],
  },
  feedback: false,
  seo: { robots: false },
  deployment: { base: "/docs" },
});
