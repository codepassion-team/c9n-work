import { msg } from "gt-react";

import { GitHubIcon, GoogleDriveIcon, JiraIcon, WikiIcon } from "../Icons";

export const TEAM_LINKS = [
  {
    id: "github",
    label: msg("GitHub Organization"),
    url: "https://github.com/codepassion-team",
    icon: GitHubIcon,
  },
  {
    id: "drive",
    label: msg("Google Drive (Shared Workspace)"),
    url: "https://drive.google.com/drive/u/0/folders/0ABQ1nVh5_QTUUk9PVA",
    icon: GoogleDriveIcon,
  },
  {
    id: "wiki",
    label: msg("Wiki"),
    url: "https://wiki.c9n.co",
    icon: WikiIcon,
  },
  {
    id: "jira",
    label: msg("Jira Board"),
    url: "https://codepassion.atlassian.net/jira/software/c/projects/WE/boards/75/backlog",
    icon: JiraIcon,
  },
] as const;

export type TeamLink = (typeof TEAM_LINKS)[number];
