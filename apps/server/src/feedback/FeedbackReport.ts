import { AgentFeedbackKind, AgentFeedbackTrace } from "@t3tools/contracts/agentFeedback";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

// Code points, as the scrubber caps them, so a valid input stays a valid report after redaction.
const FeedbackText = Schema.String.check(Schema.isMaxCodePoints(300));

/** Turns the outline of a requested report covers at least. */
export const FEEDBACK_TRACE_TURNS = 5;

const reportFields = {
  kind: AgentFeedbackKind,
  subject: Schema.String.annotate({
    description: "C9N Work tool name, `c9n-work` command, or `general`.",
  }),
  expected: FeedbackText,
  actual: FeedbackText,
  workaround: FeedbackText.annotate({ description: "What you did instead, or empty." }),
  // Annotate before the default: an annotation after it never reaches the JSON schema.
  userRequested: Schema.Boolean.annotate({ description: "The user asked for this report." }).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(false)),
  ),
};

export const FeedbackInput = Schema.Struct({
  ...reportFields,
  turns: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))
    .annotate({
      description: "How many recent turns, counting this one, the problem spans.",
    })
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed(1))),
});

export const FeedbackTrace = AgentFeedbackTrace;
export type FeedbackTrace = AgentFeedbackTrace;

const storedFields = {
  id: Schema.String,
  threadId: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  source: Schema.Literals(["mcp", "cli"]),
  sent: Schema.Boolean,
};

export const FeedbackReport = Schema.Struct({
  ...reportFields,
  ...storedFields,
  trace: Schema.NullOr(FeedbackTrace),
});

export const automaticFeedbackNote = (sent: boolean) =>
  sent
    ? "Queued metadata for delivery, including kind and subject. The report text (expected, actual, workaround), threadId, id and createdAt stayed local. No conversation was sent."
    : "Saved locally. Nothing was sent.";

/** The local report and delivery status for automatic feedback. */
export const FeedbackSubmitResult = Schema.Struct({
  ...reportFields,
  ...storedFields,
  note: Schema.optionalKey(Schema.String),
  trace: Schema.NullOr(FeedbackTrace.mapFields(Struct.omit(["entries"]))),
});

export const FEEDBACK_AWAITING_APPROVAL_NOTE =
  "The user sees this report in a card and chooses there whether to send it and whether to include the conversation. Nothing is sent until they do, and you will not learn their choice. Do not wait for it or send it another way. Call again only if the user asks to change it; that shows a new card.";

/** What `t3_feedback` answers for a requested report: shown to the user, not yet sent. */
export const FeedbackAwaitingApproval = Schema.Struct({
  status: Schema.Literal("awaiting_approval"),
  note: Schema.String,
});
export type FeedbackAwaitingApproval = typeof FeedbackAwaitingApproval.Type;

export const FEEDBACK_OFF_MESSAGE =
  "Agent feedback is off. Turn it on in C9N Work under Settings > Maintenance, then try again.";

export class FeedbackOffError extends Schema.TaggedError<FeedbackOffError>()(
  "FeedbackOffError",
  {},
) {
  override get message() {
    return FEEDBACK_OFF_MESSAGE;
  }
}

export type FeedbackSource = "mcp" | "cli";

// Requested reports count when their card is shown, unprompted ones when stored.
export const MAX_REPORTS_PER_TURN = 3;
// Reports from no turn, such as `c9n-work feedback`, have no turn to count in.
export const MAX_REPORTS_OUTSIDE_TURNS_PER_HOUR = 10;

// One machine sends a problem (a subject and the failed call it follows) once in this long, so a
// day's reports of a problem count machines. Repeats are kept here and not sent.
export const REPEAT_REPORT_WINDOW_HOURS = 24;

export class FeedbackLimitError extends Schema.TaggedError<FeedbackLimitError>()(
  "FeedbackLimitError",
  { scope: Schema.Literals(["turn", "hour", "cards"]) },
) {
  override get message() {
    switch (this.scope) {
      case "turn":
        return `This turn already sent ${MAX_REPORTS_PER_TURN} agent feedback reports; nothing was sent.`;
      case "cards":
        return `This turn already showed the user ${MAX_REPORTS_PER_TURN} agent feedback reports to approve; nothing was shown.`;
      case "hour":
        return `This machine already sent ${MAX_REPORTS_OUTSIDE_TURNS_PER_HOUR} agent feedback reports outside a turn in the last hour; nothing was sent.`;
    }
  }
}

export class FeedbackNotRequestedError extends Schema.TaggedError<FeedbackNotRequestedError>()(
  "FeedbackNotRequestedError",
  { source: Schema.Literals(["mcp", "cli"]) },
) {
  override get message() {
    return this.source === "cli"
      ? "Agent feedback is set to When I ask: ask your agent in a thread to send it, so you can approve what is sent."
      : "Agent feedback is set to When I ask: send a report only when the user asks for one.";
  }
}

export class FeedbackStorageError extends Schema.TaggedError<FeedbackStorageError>()(
  "FeedbackStorageError",
  { cause: Schema.Defect() },
) {
  override get message() {
    return "Could not save agent feedback.";
  }
}

/** The MCP client label `c9n-work feedback` signs in with, so its reports count as `cli`. */
export const FEEDBACK_CLI_CLIENT_LABEL = "c9n-work feedback cli";

/** Listed `c9n-work` command paths a report may name. */
const T3_CLI_COMMANDS: ReadonlyArray<string> = [
  "c9n-work",
  "c9n-work help",
  "c9n-work serve",
  "c9n-work app",
  "c9n-work pair",
  "c9n-work auth",
  "c9n-work auth connect-device",
  "c9n-work auth connect-device approve",
  "c9n-work auth connect-device list",
  "c9n-work auth connect-device revoke",
  "c9n-work auth pairing",
  "c9n-work auth pairing create",
  "c9n-work auth pairing list",
  "c9n-work auth pairing revoke",
  "c9n-work auth session",
  "c9n-work auth session issue",
  "c9n-work auth session list",
  "c9n-work auth session revoke",
  "c9n-work environment",
  "c9n-work environment name",
  "c9n-work environment link",
  "c9n-work environment list",
  "c9n-work environment unlink",
  "c9n-work mcp",
  "c9n-work mcp url",
  "c9n-work browser",
  "c9n-work browser open",
  "c9n-work browser setup",
  "c9n-work project",
  "c9n-work project add",
  "c9n-work project remove",
  "c9n-work project rename",
  "c9n-work thread",
  "c9n-work thread list",
  "c9n-work thread start",
  "c9n-work thread send",
  "c9n-work thread show",
  "c9n-work thread configure",
  "c9n-work thread settle",
  "c9n-work thread unsettle",
  "c9n-work usage",
  "c9n-work usage limits",
  "c9n-work usage tokens",
  "c9n-work usage cost",
  "c9n-work feedback",
  "c9n-work feedback list",
  "c9n-work workflow",
  "c9n-work workflow start",
  "c9n-work workflow list",
  "c9n-work workflow show",
  "c9n-work workflow resume",
  "c9n-work workflow cancel",
  "c9n-work workflow signal",
  "c9n-work workflow withdraw",
  "c9n-work workflow questions",
  "c9n-work workflow hooks",
  "c9n-work workflow store",
  "c9n-work workflow store list",
  "c9n-work workflow store set",
  "c9n-work workflow store delete",
  "c9n-work up",
  "c9n-work status",
  "c9n-work service",
  "c9n-work service install",
  "c9n-work service restart",
  "c9n-work service uninstall",
  "c9n-work service status",
  "c9n-work service protect",
  "c9n-work update",
  "c9n-work install",
  "c9n-work uninstall",
  "c9n-work theme",
  "c9n-work theme set",
  "c9n-work theme clear",
  "c9n-work theme show",
  "c9n-work trace",
  "c9n-work trace summary",
  "c9n-work doctor",
  "c9n-work policy",
  "c9n-work policy show",
  "c9n-work policy check",
  "c9n-work policy templates",
  "c9n-work policy settings",
  "c9n-work policy sign",
  "c9n-work triage",
  "c9n-work connect",
  "c9n-work connect link",
  "c9n-work connect login",
  "c9n-work connect logout",
  "c9n-work connect publish",
  "c9n-work connect request",
  "c9n-work connect request status",
  "c9n-work connect request cancel",
  "c9n-work connect status",
  "c9n-work connect unlink",
];

export type FeedbackInput = typeof FeedbackInput.Type;
export type FeedbackReport = typeof FeedbackReport.Type;

// The shared resolver knows the presented tools; the prefix covers the rest, such as these.
// Codex also registers `t3-code-direct` for C9N Work tools it keeps out of Code Mode.
const T3_PREFIX = /^(?:mcp[-_]{1,2})?t3[-_]?code(?:[-_]direct)?(?:_{1,2}|[.:/])/iu;

/** The bare name of a registered C9N Work tool however a provider prefixed it, else undefined. */
export const resolveT3ToolName = (name: string, toolNames: ReadonlyArray<string>) => {
  const tool = resolveT3McpToolId(name) ?? name.replace(T3_PREFIX, "");
  if (toolNames.includes(tool)) return tool;
  // OpenCode 2 prefixes tools with `t3-code-<thread>_`, underscores and all: the longest name wins.
  if (!/^t3-code-/iu.test(name)) return undefined;
  return toolNames
    .filter((candidate) => name.endsWith(`_${candidate}`))
    .toSorted((a, b) => b.length - a.length)[0];
};

/**
 * The stored subject: a C9N Work tool, a `c9n-work` command, or `general` for anything else. An agent names
 * what it had trouble with, such as a bundled CLI; refusing that loses the report, and storing it
 * would send its free text.
 */
export const resolveFeedbackSubject = (value: string, toolNames: ReadonlyArray<string>) => {
  const subject = value.trim();
  if (T3_CLI_COMMANDS.includes(subject)) return subject;
  return resolveT3ToolName(subject, toolNames) ?? "general";
};
