/**
 * Sample props for the Component_Gallery. Every string here is marked
 * "TEST ONLY" and is never a copy-text key (Requirements 13.6, 13.7).
 * Enumerated values (status, source type, mode, role) and numbers are the
 * only unmarked values; they are not text.
 */
import type { CatalogCardProps } from "@/components/molecules/CatalogCard";
import type { DimensionFeedbackProps } from "@/components/molecules/DimensionFeedback";
import type { ShareLinkRowProps } from "@/components/molecules/ShareLinkRow";
import type { ValidityTier } from "@/components/molecules/validity-tier";
import type { DashboardListProps } from "@/components/organisms/DashboardList";
import type { ResultViewProps } from "@/components/organisms/ResultView";
import type { ScaleDetailProps } from "@/components/organisms/ScaleDetail";
import type { ShareLinkItem } from "@/components/organisms/ShareLinkManager";
import type {
  CommitteeBenchItem,
  CommitteeBenchProps,
} from "@/components/molecules/CommitteeBench";
import type { SiteChromeTexts } from "@/lib/site";
import type { SeatState } from "@/lib/visual/seat-state";
import type { StageName } from "@/pipeline/registry";
import type { StageListProps } from "@/components/molecules/StageList";
import type { TerminalPanelProps } from "@/components/molecules/TerminalPanel";
import type { RunListProps } from "@/components/organisms/RunList";
import type { StageDisplayStatus, Tone } from "@/lib/run-screen/view";

export const TEST_ONLY = "TEST ONLY";

export const likertOptions = [
  { value: 1, label: "TEST ONLY option one" },
  { value: 2, label: "TEST ONLY option two" },
  { value: 3, label: "TEST ONLY option three" },
] as const;

export const roleLabels = {
  scientist: "TEST ONLY scientist",
  business: "TEST ONLY business",
} as const;

export const rungLabels: Readonly<Record<ValidityTier, string>> = {
  0: "TEST ONLY rung label 0",
  1: "TEST ONLY rung label 1",
  2: "TEST ONLY rung label 2",
  3: "TEST ONLY rung label 3",
  4: "TEST ONLY rung label 4",
  5: "TEST ONLY rung label 5",
};

export const badgeTemplate = "TEST ONLY rung {rung} · {label}";
export const countTemplate = "TEST ONLY {count} of {target}";
export const progressTemplate = "TEST ONLY item {current} of {total}";
export const percentileTemplate =
  "TEST ONLY {dimension} percentile {percentile}";
export const tierTemplate = "TEST ONLY compared with {count} people";

export const atomSamples = {
  disclaimer: "TEST ONLY disclaimer text",
  fieldError: "TEST ONLY field error",
  iconLabel: "TEST ONLY icon label",
  monoNumber: 42,
  status: {
    draft: "TEST ONLY draft",
    published: "TEST ONLY published",
    archived: "TEST ONLY archived",
  },
  submitLabel: "TEST ONLY submit",
  tierBefore: "TEST ONLY rung ",
  tierAfter: " of 5",
} as const;

export const catalogCards: CatalogCardProps[] = [
  {
    sourceType: "app_built",
    name: "TEST ONLY app-built scale",
    responseCount: 12,
    normsTarget: 100,
    countTemplate,
    tier: 3,
    tierLabel: rungLabels[3],
    badgeTemplate,
    linkToken: "TEST-ONLY-token-a",
    takeLabel: "TEST ONLY take",
  },
  {
    sourceType: "external",
    name: "TEST ONLY external scale",
    responseCount: 0,
    normsTarget: 100,
    countTemplate,
    externalLabel: "TEST ONLY external label",
    linkToken: "TEST-ONLY-token-b",
    takeLabel: "TEST ONLY take",
    citation:
      "TEST ONLY citation text that is long enough to run past three lines on a narrow card, so the clamp and the disclosure can be checked by eye. It repeats itself on purpose: TEST ONLY citation text that is long enough to run past three lines on a narrow card.",
    doi: "TEST ONLY doi value",
    licenseText: "TEST ONLY open",
    citationLabel: "TEST ONLY citation",
    doiLabel: "TEST ONLY doi",
    licenseLabel: "TEST ONLY license",
    citationExpandLabel: "TEST ONLY show full citation",
  },
];

export const dimensionFeedbacks: DimensionFeedbackProps[] = [
  {
    dimensionName: "TEST ONLY dimension A",
    tier: 1,
    ownMean: 3.5,
    tierText: "TEST ONLY tier 1 text",
  },
  {
    dimensionName: "TEST ONLY dimension B",
    tier: 2,
    percentile: 60,
    percentileTemplate,
    comparisonCount: 25,
    tierTemplate,
  },
  {
    dimensionName: "TEST ONLY dimension C",
    tier: 3,
    percentile: 80,
    percentileTemplate,
    comparisonCount: 120,
    tierTemplate,
  },
];

export const shareLinkRowLabels: ShareLinkRowProps["labels"] = {
  active: "TEST ONLY active",
  inactive: "TEST ONLY inactive",
  useCount: "TEST ONLY uses",
  expiresAt: "TEST ONLY expires",
  maxUses: "TEST ONLY max uses",
  notSet: "TEST ONLY not set",
};

export const shareLinkRows: ShareLinkRowProps[] = [
  {
    url: "/s/TEST-ONLY-token-a",
    active: true,
    useCount: 3,
    expiresAt: "2030-01-01T00:00:00Z",
    maxUses: 10,
    labels: shareLinkRowLabels,
  },
  {
    url: "/s/TEST-ONLY-token-b",
    active: false,
    useCount: 0,
    expiresAt: null,
    maxUses: null,
    labels: shareLinkRowLabels,
  },
];

export const shareLinkItems: ShareLinkItem[] = shareLinkRows.map((row) => ({
  url: row.url,
  active: row.active,
  useCount: row.useCount,
  expiresAt: row.expiresAt,
  maxUses: row.maxUses,
}));

export const validity = {
  tier: 3,
  label: rungLabels[3],
  template: badgeTemplate,
  humanGate: "TEST ONLY human gate",
  disclaimer: "TEST ONLY screening draft disclaimer",
} as const;

export const authLabels = {
  email: "TEST ONLY email",
  password: "TEST ONLY password",
  submit: "TEST ONLY sign in",
  roleLabels,
} as const;

export const measureBox = {
  heading: "TEST ONLY measure heading",
  eyebrow: "TEST ONLY an AI committee",
  tagline: "TEST ONLY tagline",
  committeeNote: "TEST ONLY eight agents will work on it.",
  generateLabel: "TEST ONLY generate",
  validationMessage: "TEST ONLY validation message",
  restoredNotice: "TEST ONLY restored notice",
  signedIn: false,
  signUpHrefs: {
    scientist: "/TEST ONLY sign-up scientist",
    business: "/TEST ONLY sign-up business",
  },
} as const;

export const consent = {
  title: "TEST ONLY consent title",
  intro: "TEST ONLY consent intro",
  body: "TEST ONLY consent body",
  agreeLabel: "TEST ONLY agree",
  declineLabel: "TEST ONLY decline",
  declineClosing: "TEST ONLY decline closing",
  catalogLink: { href: "/TEST ONLY catalog", label: "TEST ONLY browse published scales" },
} as const;

export const runner = {
  items: [
    { id: "TEST ONLY item 1", text: "TEST ONLY item text one" },
    { id: "TEST ONLY item 2", text: "TEST ONLY item text two" },
  ],
  progressTemplate,
  backLabel: "TEST ONLY back",
  nextLabel: "TEST ONLY next",
  submitLabel: "TEST ONLY submit answers",
  unavailableText: "TEST ONLY unavailable",
  errorText: "TEST ONLY submit error",
} as const;

export const shareControl = {
  url: "/s/TEST-ONLY-token-a",
  label: "TEST ONLY copy link",
  confirmText: "TEST ONLY copied",
} as const;

const normsProgress = {
  count: 12,
  target: 100,
  template: "TEST ONLY {count} of {target} responses",
} as const;

export const resultViews: ResultViewProps[] = [
  {
    disclaimer: "TEST ONLY result disclaimer",
    body: {
      kind: "scores",
      sections: dimensionFeedbacks,
      normsProgress,
      share: shareControl,
    },
  },
  {
    disclaimer: "TEST ONLY result disclaimer",
    body: {
      kind: "hidden",
      thankYou: "TEST ONLY thank you",
      normsProgress,
      share: null,
    },
  },
  {
    disclaimer: "TEST ONLY result disclaimer",
    body: { kind: "feedback_error", savedError: "TEST ONLY saved error" },
  },
];

export const dashboardList: DashboardListProps = {
  scales: [
    {
      id: "TEST ONLY scale 1",
      name: "TEST ONLY draft scale",
      status: "draft",
      validityTier: 0,
    },
    {
      id: "TEST ONLY scale 2",
      name: "TEST ONLY published scale",
      status: "published",
      validityTier: 3,
    },
    {
      id: "TEST ONLY scale 3",
      name: "TEST ONLY archived scale",
      status: "archived",
      validityTier: null,
    },
  ],
  statusLabels: atomSamples.status,
  emptyText: "TEST ONLY empty dashboard",
  rungLabels: Object.fromEntries(
    Object.entries(rungLabels).map(([rung, label]) => [rung, label]),
  ),
  badgeTemplate,
};

export const emptyDashboardList: DashboardListProps = {
  ...dashboardList,
  scales: [],
};

export const scaleDetail: ScaleDetailProps = {
  scale: {
    name: "TEST ONLY scale name",
    constructName: "TEST ONLY construct",
    dimensions: ["TEST ONLY dimension A", "TEST ONLY dimension B"],
    items: [
      {
        id: "TEST ONLY item 1",
        text: "TEST ONLY item text one",
        dimension: "TEST ONLY dimension A",
      },
      {
        id: "TEST ONLY item 2",
        text: "TEST ONLY item text two",
        dimension: "TEST ONLY dimension B",
      },
    ],
    responseFormat: { options: likertOptions.map((option) => ({ ...option })) },
    status: "published",
    statusLabel: atomSamples.status.published,
    dataPolicy: "TEST ONLY data policy",
    hideResults: false,
    responseCount: 12,
    validityTier: 3,
    creatorRole: "business",
  },
  ladderLabels: { rungLabels, humanGate: validity.humanGate },
  labels: {
    dimensionsHeading: "TEST ONLY dimensions heading",
    itemsHeading: "TEST ONLY items heading",
    responseCountLabel: "TEST ONLY responses",
    dataPolicy: "TEST ONLY data policy label",
    results: "TEST ONLY results label",
  },
  disclaimer: validity.disclaimer,
  businessDisclaimer: "TEST ONLY business disclaimer",
};

export const catalogEmptyText = "TEST ONLY empty catalog";
export const catalogErrorText = "TEST ONLY catalog error";

// Run-screen samples (run-screen Requirement 13.6). TEST ONLY.
export const runStateChips: { label: string; tone: Tone }[] = [
  { label: "TEST ONLY neutral", tone: "neutral" },
  { label: "TEST ONLY active", tone: "active" },
  { label: "TEST ONLY waiting", tone: "waiting" },
  { label: "TEST ONLY kept", tone: "kept" },
  { label: "TEST ONLY dropped", tone: "dropped" },
];

const stageTones: Record<StageDisplayStatus, Tone> = {
  not_started: "neutral",
  running: "active",
  succeeded: "kept",
  failed: "dropped",
  asked: "waiting",
  answered: "neutral",
  ended_early: "dropped",
  looped_back: "neutral",
  abandoned: "neutral",
  cancelled: "neutral",
};

export const stageList: StageListProps = {
  heading: "TEST ONLY stages heading",
  currentStepLabel: "TEST ONLY current step",
  currentStage: "TEST ONLY stage running",
  items: (Object.keys(stageTones) as StageDisplayStatus[]).map((status) => ({
    key: `TEST ONLY stage ${status}`,
    name: `TEST ONLY stage ${status}`,
    statusLabel: `TEST ONLY status ${status}`,
    tone: stageTones[status],
    icon: status,
  })),
};

export const terminalPanels: TerminalPanelProps[] = [
  {
    terminal: {
      kind: "succeeded",
      linkText: "TEST ONLY view the report",
      href: "/runs/TEST ONLY/report",
    },
    cancelledLabel: "TEST ONLY cancelled",
  },
  {
    terminal: {
      kind: "early_end",
      heading: "TEST ONLY early end heading",
      body: "TEST ONLY early end body",
      stageLine: "TEST ONLY early end stage line",
    },
    cancelledLabel: "TEST ONLY cancelled",
  },
  {
    terminal: {
      kind: "failed",
      body: "TEST ONLY failed body",
      configFileLine: "TEST ONLY config file line",
    },
    cancelledLabel: "TEST ONLY cancelled",
  },
  {
    terminal: {
      kind: "failed",
      body: "TEST ONLY failed body",
      configFileLine: null,
    },
    cancelledLabel: "TEST ONLY cancelled",
  },
  { terminal: { kind: "cancelled" }, cancelledLabel: "TEST ONLY cancelled" },
];

export const stubNoticeText = "TEST ONLY stub notice";

export const runNotFound = {
  text: "TEST ONLY run not found",
  backLabel: "TEST ONLY back to dashboard",
} as const;

export const runList: RunListProps = {
  heading: "TEST ONLY runs heading",
  emptyText: "TEST ONLY no runs",
  runs: [
    {
      id: "TEST-ONLY-run-1",
      requestText: "TEST ONLY short request",
      statusLabel: "TEST ONLY running",
      tone: "active",
      createdLine: "TEST ONLY created today",
    },
    {
      id: "TEST-ONLY-run-2",
      requestText: `TEST ONLY long request ${"unbroken".repeat(30)} ${"words and more words ".repeat(15)}`,
      statusLabel: "TEST ONLY waiting",
      tone: "waiting",
      createdLine: "TEST ONLY created yesterday",
    },
    {
      id: "TEST-ONLY-run-3",
      requestText: null,
      statusLabel: "TEST ONLY done",
      tone: "kept",
      createdLine: "TEST ONLY created last week",
    },
  ],
};

export const emptyRunList: RunListProps = { ...runList, runs: [] };

export const questionPanel = {
  questionHeading: "TEST ONLY question heading",
  answerOptionsLabel: "TEST ONLY answer options",
  answerTextLabel: "TEST ONLY answer text",
  answerSubmit: "TEST ONLY send answer",
  answerEmpty: "TEST ONLY answer empty",
  answerSent: "TEST ONLY answer sent",
  stageName: "TEST ONLY stage name",
  question: "TEST ONLY question text",
} as const;

export const cancelControl = {
  cancelButton: "TEST ONLY cancel run",
  cancelPrompt: "TEST ONLY cancel prompt",
  cancelYes: "TEST ONLY yes cancel",
  cancelNo: "TEST ONLY no keep",
  runId: "TEST-ONLY-run-1",
} as const;

// visual-committee samples (Tier A). TEST ONLY strings; no copy from copy-text.yaml.
type BenchProps = CommitteeBenchProps;
type BenchItem = CommitteeBenchItem;
type SeatStateName = SeatState;
type StageKey = StageName;

export const memberSeatSamples: {
  stage: StageKey;
  state: SeatStateName;
}[] = (
  [
    "interviewer",
    "literature",
    "item_writer",
    "language_reviewer",
    "content_panel",
    "structural_screening",
    "simulation",
    "reporter",
  ] as const
).flatMap((stage) =>
  (
    [
      "idle",
      "working",
      "asking",
      "done",
      "answered",
      "cancelled",
      "failed",
    ] as const
  ).map((state) => ({ stage, state })),
);

const benchStages: StageKey[] = [
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "content_panel",
  "structural_screening",
  "simulation",
  "reporter",
];

const benchStatuses = Object.keys(stageTones) as StageDisplayStatus[];

function benchItems(statuses: StageDisplayStatus[]): BenchItem[] {
  return statuses.map((status, i) => ({
    key: benchStages[i],
    memberName: `TEST ONLY member ${benchStages[i]}`,
    roleName: `TEST ONLY role ${benchStages[i]}`,
    statusLabel: `TEST ONLY status ${status}`,
    tone: stageTones[status],
    status,
  }));
}

/** Raw `run_page.step_progress_template` for the bench samples (placeholders unfilled). */
const benchStepProgress = "TEST ONLY Step {n} of {total}";

/** Two benches together cover all ten displayed stage statuses. */
export const committeeBenches: BenchProps[] = [
  {
    heading: "TEST ONLY bench heading",
    currentStage: "item_writer",
    items: benchItems(benchStatuses.slice(0, 8)),
    stepProgressTemplate: benchStepProgress,
  },
  {
    heading: "TEST ONLY bench heading, rest",
    currentStage: null,
    items: benchItems(benchStatuses.slice(8)),
    stepProgressTemplate: benchStepProgress,
  },
  {
    // Texts of real length (names about 110 to 125 px, roles up to 185 px at 1280 px).
    heading: "TEST ONLY bench heading, long texts",
    currentStage: "structural_screening",
    stepProgressTemplate: benchStepProgress,
    items: benchItems(benchStatuses.slice(0, 8)).map((item, i) => ({
      ...item,
      memberName: `TEST ONLY The ${["Interviewer", "Librarian", "Writer", "Editor", "Panel", "Analyst", "Rehearser", "Reporter"][i]}`,
      roleName: `TEST ONLY ${["Interview", "Literature research", "Item writing", "Language review", "LLM content screening", "Structural semantic screening", "Technical rehearsal", "Report"][i]}`,
      statusLabel: `TEST ONLY ${["Not started", "In progress", "Done", "Did not finish", "Waiting for your answer", "Ended the run early", "Sent back for rewriting", "Paused, will resume"][i]}`,
    })),
  },
];

export const floorCards: {
  stage: StageKey;
  memberName: string;
  roleName: string;
  eyebrow: string;
  state: "working" | "asking";
  statusLabel: string;
  child?: string;
}[] = [
  {
    stage: "item_writer",
    memberName: "TEST ONLY working member",
    roleName: "TEST ONLY working role",
    eyebrow: "TEST ONLY current step",
    state: "working",
    statusLabel: "TEST ONLY working status",
  },
  {
    stage: "interviewer",
    memberName: "TEST ONLY asking member",
    roleName: "TEST ONLY asking role",
    eyebrow: "TEST ONLY current step",
    state: "asking",
    statusLabel: "TEST ONLY asking status",
    child: "TEST ONLY question text for the floor card",
  },
];

// visual-committee Tier B: run-page parts (Minutes, step progress, cancelled outcome, compact bench, layout).

/** Raw templates, as the run page reads them (placeholders unfilled). */
export const stepProgressTemplate = "TEST ONLY Step {n} of {total}";
export const cancelledStageTemplate = "TEST ONLY Stopped at the {stage} step.";

/** Minutes: a mix of statuses, two not started, one summary and one entry without. */
export const minutesSample: {
  heading: string;
  items: (BenchItem & { summary?: string | null })[];
} = {
  heading: "TEST ONLY Minutes",
  items: benchItems([
    "succeeded",
    "succeeded",
    "running",
    "not_started",
    "not_started",
    "not_started",
    "not_started",
    "not_started",
  ]).map((item, i) => ({
    ...item,
    summary:
      i === 0
        ? "TEST ONLY One-line summary of what this member finished."
        : i === 1
          ? null
          : undefined,
  })),
};

/** Floor card (working) with the step progress built by the page from the raw template. */
export const stepProgressFloorCard = {
  stage: "item_writer" as StageKey,
  memberName: "TEST ONLY working member",
  roleName: "TEST ONLY working role",
  eyebrow: "TEST ONLY current step",
  state: "working" as const,
  statusLabel: "TEST ONLY working status",
  step: { n: 3, total: 8 },
};

/** Cancelled terminal panel; the page fills `{stage}` with this role name. */
export const cancelledOutcome = {
  terminal: { kind: "cancelled" } as TerminalPanelProps["terminal"],
  cancelledLabel: "TEST ONLY Cancelled",
  stageRoleName: "TEST ONLY role item_writer",
};

/** Run-page layout: stacked bench, floor card and Minutes side by side from 960 px. */
export const runPageLayout: {
  bench: BenchProps;
  minutes: typeof minutesSample;
} = {
  bench: {
    heading: "TEST ONLY bench heading",
    currentStage: "item_writer",
    items: benchItems([
      "succeeded",
      "succeeded",
      "running",
      "not_started",
      "not_started",
      "not_started",
      "not_started",
      "not_started",
    ]),
    stepProgressTemplate: benchStepProgress,
  },
  minutes: minutesSample,
};

/** Finished run: every step done, no floor card, so the Minutes take the full width. */
export const runPageFinished: {
  bench: BenchProps;
  minutes: typeof minutesSample;
} = {
  bench: {
    heading: "TEST ONLY bench heading, finished",
    currentStage: null,
    items: benchItems(Array(8).fill("succeeded") as StageDisplayStatus[]),
    stepProgressTemplate: benchStepProgress,
  },
  minutes: {
    heading: "TEST ONLY Minutes, finished",
    items: benchItems(Array(8).fill("succeeded") as StageDisplayStatus[]),
  },
};

/** Committee in Color part C: a report section with a wide table (scrolls inside its own box). */
export const reportSectionSample = {
  id: "TEST-ONLY-gallery-report-section",
  heading: "TEST ONLY report section heading",
  columns: [
    "TEST ONLY item",
    "TEST ONLY text",
    "TEST ONLY stage",
    "TEST ONLY reason",
    "TEST ONLY metrics",
    "TEST ONLY threshold",
    "TEST ONLY config hash",
  ],
  rows: [
    [
      "TEST ONLY it-1@v1",
      "TEST ONLY a long item text that wraps inside its cell instead of widening the page",
      "TEST ONLY stage a",
      "TEST ONLY reason a",
      "TEST ONLY metrics a",
      0.25,
      "TEST ONLY hash 0123456789abcdef0123456789abcdef",
    ],
    [
      "TEST ONLY it-2@v1",
      "TEST ONLY second item text",
      "TEST ONLY stage b",
      "TEST ONLY reason b",
      "TEST ONLY metrics b",
      0.5,
      "TEST ONLY hash fedcba9876543210fedcba9876543210",
    ],
  ],
} as const;

/** The stage chip of a dropped item: member names are TEST ONLY here (real ones come from copy). */
export const reportDroppedSample = {
  decimals: 2,
  memberNames: {
    structural_screening: "TEST ONLY The Analyst",
    content_panel: "TEST ONLY The Panel",
  },
  labels: {
    section: "TEST ONLY dropped items",
    none: "TEST ONLY none",
    notComputed: "TEST ONLY not computed",
    table: {
      item: "TEST ONLY item",
      text: "TEST ONLY text",
      stage: "TEST ONLY stage",
      reason: "TEST ONLY reason",
      metrics: "TEST ONLY metrics",
      threshold: "TEST ONLY threshold",
      config_hash: "TEST ONLY config hash",
    },
  },
  dropped: [
    {
      itemRef: "TEST ONLY it-5@v1",
      itemText: "TEST ONLY dropped item text",
      stage: "structural_screening",
      reason: "TEST ONLY reason",
      metricValues: { sample: 0.9 },
      thresholdValue: 0.25,
      configHash: "TEST ONLY hash",
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      itemRef: "TEST ONLY it-6@v1",
      itemText: "TEST ONLY other dropped item text",
      stage: "content_panel",
      reason: "TEST ONLY reason",
      metricValues: null,
      thresholdValue: null,
      configHash: null,
      createdAt: "2026-01-01T00:00:00Z",
    },
  ],
};

/** App shell samples (app-shell-design): the site chrome texts the gallery's sample provider holds. */
export const siteChromeSample: SiteChromeTexts = {
  brand: "TEST ONLY The Constructors",
  themeToggle: "TEST ONLY Dark mode",
  footerLicense: "TEST ONLY Open source license",
  footerSource: "TEST ONLY Source code",
};

export const shellSample = {
  navLabel: "TEST ONLY Your runs",
  footerLink: "TEST ONLY footer link",
  committeeNote: "TEST ONLY Eight AI agents will work on it.",
  catalogHeading: "TEST ONLY Published scales",
  catalogEmpty: "TEST ONLY No published scales yet.",
  catalogError: "TEST ONLY The catalog could not be loaded.",
  search: {
    label: "TEST ONLY Search scales",
    placeholder: "TEST ONLY Scale name or topic",
    buttonLabel: "TEST ONLY Search",
    defaultValue: "TEST ONLY sunday",
    maxLength: 80, // TEST ONLY
  },
};

/** ReportHeader (Committee in Color report layout): TEST ONLY props. */
export const reportHeaderSample = {
  heading: "TEST ONLY run report",
  scaleName: "TEST ONLY scale name that is long enough to wrap on a phone",
  tier: 3,
  badgeTemplate,
  rungLabels: [
    rungLabels[0],
    rungLabels[1],
    rungLabels[2],
    rungLabels[3],
    rungLabels[4],
    rungLabels[5],
  ] as const,
  humanGate: "TEST ONLY human gate",
  maxRungNote: "TEST ONLY max rung note",
  ladderHeading: "TEST ONLY validity ladder",
  screeningDisclaimer: "TEST ONLY screening draft disclaimer",
  businessDisclaimer: "TEST ONLY business disclaimer",
  tierNote: "TEST ONLY tier note",
  backToRun: { href: "/TEST ONLY run", label: "TEST ONLY back to the run" },
  reviewLink: { href: "/TEST ONLY scale", label: "TEST ONLY open the scale page" },
  exportLink: { href: "/TEST ONLY export", label: "TEST ONLY export" },
  printLabel: "TEST ONLY print",
} as const;

/** EvidenceCard and MemberChip: TEST ONLY props. */
export const evidenceCardSample = {
  title: "TEST ONLY content screening",
  memberName: "TEST ONLY The Panel",
  statement: "TEST ONLY statement about LLM judges",
  facts: [
    { label: "TEST ONLY judges", value: 2 },
    { label: "TEST ONLY items", value: 24 },
    { label: "TEST ONLY S-CVI/Ave", value: 0.93 },
  ],
} as const;

/** Scale review page restyle: TEST ONLY props (actions are no-ops in the gallery). */
export const reviewSample = {
  scaleId: "TEST ONLY scale review",
  updatedAt: "TEST ONLY token",
  name: "TEST ONLY scale name",
  back: { href: "/TEST ONLY dashboard", label: "TEST ONLY back to dashboard" },
  statusLabel: "TEST ONLY draft",
  eyebrow: "TEST ONLY review your draft scale",
  disclaimers: ["TEST ONLY screening draft disclaimer", "TEST ONLY business disclaimer"],
  tierNote: "TEST ONLY tier note",
  report: { href: "/TEST ONLY report", label: "TEST ONLY view the run report" },
  dimensions: ["TEST ONLY dimension one", "TEST ONLY dimension two"],
  items: [
    { id: "TEST ONLY r1", text: "TEST ONLY item text one", dimension: "TEST ONLY dimension one", reverse_keyed: false },
    { id: "TEST ONLY r2", text: "TEST ONLY item text two", dimension: "TEST ONLY dimension one", reverse_keyed: false },
    { id: "TEST ONLY r3", text: "TEST ONLY item text three", dimension: "TEST ONLY dimension two", reverse_keyed: false },
  ],
  warningTemplate: "TEST ONLY {dimension} has {count} items, minimum {minimum}",
  labels: {
    ai: "TEST ONLY AI-written",
    edited: "TEST ONLY edited",
    added: "TEST ONLY added",
    edit: "TEST ONLY edit",
    save: "TEST ONLY save",
    cancel: "TEST ONLY cancel",
    delete: "TEST ONLY delete",
    deleteConfirm: "TEST ONLY delete this item?",
    textField: "TEST ONLY item text",
  },
  renameLabel: "TEST ONLY scale name label",
  publish: {
    heading: "TEST ONLY publish",
    policySentence: "TEST ONLY policy sentence",
    confirmLabel: "TEST ONLY confirm",
    publishLabel: "TEST ONLY publish scale",
    hideResults: {
      legend: "TEST ONLY results legend",
      shown: "TEST ONLY results shown",
      hidden: "TEST ONLY results hidden",
    },
  },
} as const;

/** Committee motifs: the roster members, in committee order. */
export const rosterSample = {
  label: "TEST ONLY roster label",
  members: [
    { stage: "interviewer", name: "TEST ONLY member one", role: "TEST ONLY role one" },
    { stage: "literature", name: "TEST ONLY member two", role: "TEST ONLY role two" },
    { stage: "item_writer", name: "TEST ONLY member three", role: "TEST ONLY role three" },
    { stage: "language_reviewer", name: "TEST ONLY member four", role: "TEST ONLY role four" },
    { stage: "content_panel", name: "TEST ONLY member five", role: "TEST ONLY role five" },
    { stage: "structural_screening", name: "TEST ONLY member six with a long name", role: "TEST ONLY role six, a longer line of text" },
    { stage: "simulation", name: "TEST ONLY member seven", role: "TEST ONLY role seven" },
    { stage: "reporter", name: "TEST ONLY member eight", role: "TEST ONLY role eight" },
  ],
} as const;

/** Report tabs: the tiles and the three sample sections they open (ids used only in the gallery). */
export const reportTabsSample = {
  label: "TEST ONLY report tabs",
  entries: [
    { id: "TEST-ONLY-tab-one", label: "TEST ONLY tab one", stage: "literature" },
    { id: "TEST-ONLY-tab-two", label: "TEST ONLY tab two, a longer name", stage: "item_writer", count: 24 },
    { id: "TEST-ONLY-tab-three", label: "TEST ONLY tab three", count: 7 },
  ],
  sections: [
    { id: "TEST-ONLY-tab-one", heading: "TEST ONLY section one", body: "TEST ONLY body of section one" },
    { id: "TEST-ONLY-tab-two", heading: "TEST ONLY section two", body: "TEST ONLY body of section two" },
    { id: "TEST-ONLY-tab-three", heading: "TEST ONLY section three", body: "TEST ONLY body of section three" },
  ],
} as const;

/** Items per dimension, for the coloured bars. */
export const dimensionBarsSample = [
  { name: "TEST ONLY dimension one", count: 8 },
  { name: "TEST ONLY dimension two with a longer name", count: 5 },
  { name: "TEST ONLY dimension three", count: 3 },
];
