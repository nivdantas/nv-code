#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-fetch -- A one-shot fork tool; plain Node APIs keep it small.
// Draws NV-CODE's interface with Phosphor icons, as J3 Code does. Components keep importing from
// "lucide-react"; `interfaceIconsPlugin` sends those imports to the file written here. A Lucide
// name missing from the map below keeps its Lucide drawing, so a new upstream icon never breaks.
//
//   vp run icons:nv    download the drawings and rewrite src/nv/icons/interfaceIcons.ts
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";

const PHOSPHOR_VERSION = "2.1.1";
const root = NodePath.resolve(import.meta.dirname, "..");
const web = NodePath.join(root, "apps/web");
const output = NodePath.join(web, "src/nv/icons/interfaceIcons.ts");

// Phosphor name: the Lucide names it stands in for. Lucide icons whose meaning Phosphor cannot
// show are left out on purpose: closed and draft pull requests, worktree folders, most "off"
// variants, the ship wheel.
const ICONS: Record<string, string> = {
  alarm: "AlarmClock",
  "app-window": "AppWindow",
  archive: "Archive ArchiveX",
  "arrow-bend-left-up": "CornerLeftUp",
  "arrow-bend-up-left": "Reply Undo2",
  "arrow-bend-up-right": "CornerUpRight Redo2",
  "arrow-circle-up": "ArrowUpCircle CircleArrowUp",
  "arrow-clockwise": "RotateCw",
  "arrow-counter-clockwise": "RotateCcw",
  "arrow-down": "ArrowDown",
  "arrow-left": "ArrowLeft",
  "arrow-right": "ArrowRight",
  "arrow-square-down-left": "SquareArrowDownLeft",
  "arrow-square-out": "ExternalLink SquareArrowOutUpRight",
  "arrow-up": "ArrowUp",
  "arrow-up-left": "ArrowUpLeft",
  "arrow-up-right": "ArrowUpRight MoveUpRight",
  "arrows-clockwise": "RefreshCw",
  "arrows-down-up": "ArrowDownUp ArrowUpDown",
  "arrows-in-line-vertical": "ChevronsDownUp FoldVertical",
  "arrows-left-right": "ArrowLeftRight ArrowRightLeft ChevronsLeftRightEllipsis",
  "arrows-out-line-vertical": "UnfoldVertical",
  at: "AtSign",
  "battery-full": "Battery",
  "book-bookmark": "BookMarked",
  "book-open": "BookOpen",
  bookmark: "Bookmark",
  brain: "Brain",
  broadcast: "RadioTower",
  bug: "Bug",
  building: "Building",
  calendar: "Calendar",
  "calendar-dots": "CalendarClock",
  "calendar-minus": "CalendarArrowDown",
  "calendar-plus": "CalendarArrowUp",
  camera: "Camera",
  "caret-down": "ChevronDown",
  "caret-left": "ChevronLeft",
  "caret-right": "ChevronRight",
  "caret-up": "ChevronUp",
  "caret-up-down": "ChevronsUpDown",
  "chart-bar": "ChartNoAxesColumn",
  chat: "MessageSquare",
  "chat-centered-dots": "MessageSquareWarning",
  "chat-circle": "MessageCircle",
  "chat-teardrop": "MessageSquarePlus",
  "chat-text": "MessageSquareText",
  chats: "MessagesSquare",
  check: "Check",
  "check-circle": "CheckCircle2 CircleCheck",
  checks: "CheckCheck",
  circle: "Circle",
  "circle-dashed": "CircleDashed CircleDotDashed",
  "circle-notch": "LoaderCircle",
  "clipboard-text": "ClipboardCopy",
  clock: "Clock Clock3",
  "clock-countdown": "ClockAlert",
  "clock-counter-clockwise": "History",
  cloud: "Cloud",
  "cloud-arrow-down": "CloudDownload",
  "cloud-arrow-up": "CloudUpload",
  "cloud-slash": "CloudOff",
  code: "Code Code2 CodeXml",
  columns: "Columns2",
  copy: "Copy",
  "corners-in": "Minimize2",
  "corners-out": "Maximize Maximize2",
  cpu: "Cpu",
  cube: "Box",
  cursor: "MousePointer2",
  "cursor-click": "MousePointerClick",
  database: "Database",
  "device-mobile": "Smartphone",
  "device-tablet": "Tablet",
  devices: "MonitorSmartphone",
  "dots-six-vertical": "GripVertical",
  "dots-three": "Ellipsis MoreHorizontal",
  "dots-three-vertical": "MoreVertical",
  download: "Download",
  envelope: "Mail",
  "envelope-open": "MailOpen",
  eraser: "Eraser",
  export: "Share",
  eye: "Eye",
  "eye-slash": "EyeOff",
  file: "File",
  "file-code": "FileCode2 FileJson",
  "file-magnifying-glass": "FileSearch",
  "file-text": "FileDiff FileText",
  "file-xls": "FileSpreadsheet",
  files: "Files",
  "film-strip": "Film",
  fingerprint: "FingerprintPattern",
  flask: "FlaskConical",
  folder: "Folder",
  "folder-open": "FolderOpen",
  "folder-plus": "FolderPlus",
  "folder-simple": "FolderClosed",
  "folder-simple-minus": "FolderX",
  "funnel-simple": "ListFilter",
  gauge: "Gauge",
  gear: "Settings",
  gift: "Gift",
  "git-branch": "GitBranch",
  "git-commit": "GitCommit GitCommitHorizontal",
  "git-fork": "GitFork",
  "git-merge": "GitMerge",
  "git-pull-request": "GitPullRequestArrow",
  globe: "Globe",
  "globe-hemisphere-west": "Globe2",
  hammer: "Hammer",
  "hard-drive": "HardDrive",
  "hard-drives": "Server",
  hash: "Hash",
  headphones: "Headphones",
  hourglass: "Hourglass",
  house: "Home",
  image: "Image",
  info: "Info",
  key: "KeyRound",
  keyboard: "Keyboard",
  laptop: "Laptop",
  layout: "PanelsTopLeft",
  lightbulb: "Lightbulb",
  lightning: "Zap",
  link: "Link",
  "link-break": "Link2Off Unlink2",
  "link-simple": "Link2",
  list: "SquareMenu",
  "list-checks": "ListChecks ListTodo",
  "list-plus": "ListPlus",
  lock: "Lock",
  "lock-open": "LockOpen",
  "magnifying-glass": "Search",
  memory: "MemoryStick",
  microphone: "Mic",
  "microphone-slash": "MicOff",
  minus: "Minus",
  monitor: "Monitor",
  "monitor-arrow-up": "MonitorUp",
  moon: "Moon",
  network: "Network",
  "note-pencil": "SquarePen",
  package: "Package PackageOpen PackagePlus",
  "paint-brush": "Paintbrush",
  palette: "Palette",
  "paper-plane-tilt": "Send",
  paperclip: "Paperclip",
  paragraph: "Pilcrow",
  path: "Route",
  pause: "Pause",
  pencil: "Pencil",
  "pencil-line": "PenLine",
  "picture-in-picture": "PictureInPicture2",
  play: "Play",
  plug: "Plug Plug2",
  plugs: "Cable Unplug",
  plus: "Plus",
  power: "Power",
  presentation: "Presentation",
  prohibit: "CircleSlash",
  pulse: "Activity",
  "push-pin": "Pin",
  "push-pin-slash": "PinOff",
  "qr-code": "QrCode",
  question: "CircleHelp MessageCircleQuestion",
  quotes: "Quote",
  "radio-button": "CircleDot",
  robot: "Bot",
  rows: "Rows3",
  scales: "Scale",
  scan: "Scan",
  scroll: "ScrollText",
  selection: "SquareDashed",
  shapes: "Blocks",
  shield: "Shield",
  "shield-check": "ShieldCheck",
  "shield-slash": "ShieldOff",
  "shield-warning": "ShieldQuestion",
  shuffle: "Shuffle",
  "sidebar-simple": "PanelLeft PanelLeftClose",
  "sign-in": "LogIn",
  sliders: "Settings2",
  "sliders-horizontal": "SlidersHorizontal",
  smiley: "SmilePlus",
  "speaker-high": "Volume2",
  "speaker-slash": "VolumeOff VolumeX",
  square: "Square",
  "square-split-horizontal": "SquareSplitHorizontal",
  "square-split-vertical": "SquareSplitVertical",
  "squares-four": "LayoutGrid Ungroup",
  stack: "Layers",
  star: "Star",
  "stop-circle": "CircleStop",
  sun: "Sun",
  table: "Table2",
  tag: "Tag",
  target: "Target",
  terminal: "Terminal",
  "terminal-window": "TerminalSquare",
  "text-align-left": "Text",
  "text-indent": "TextWrap WrapText",
  "text-t": "TextSearch Type",
  ticket: "Ticket",
  timer: "Timer",
  translate: "Languages",
  trash: "Trash2",
  tray: "Inbox",
  "tree-structure": "FolderTree ListTree Workflow",
  "trend-down": "TrendingDown",
  "trend-up": "TrendingUp",
  upload: "Upload",
  user: "User UserRound",
  "user-check": "UserCheck",
  "user-gear": "UserLock",
  "user-minus": "UserRoundX",
  "user-plus": "UserPlus",
  users: "Users",
  warning: "AlertTriangle TriangleAlert",
  "warning-circle": "CircleAlert",
  "warning-octagon": "OctagonAlert",
  waveform: "AudioLines",
  "wifi-slash": "WifiOff",
  wrench: "Wrench",
  x: "X",
  "x-circle": "CircleX OctagonX XCircle",
};

// Phosphor draws only a left side panel. The right one is its mirror, the bottom one is ours.
const MIRROR = "matrix(-1 0 0 1 256 0)";
const PANEL_BOTTOM =
  "M216,40H40A16,16,0,0,0,24,56V200a16,16,0,0,0,16,16H216a16,16,0,0,0,16-16V56A16,16,0,0,0,216,40Zm0,16V144H40V56Zm0,144H40V160H216Z";

/** Drawn solid where the app gives the icon a `fill-*` class. */
const FILLED = new Set(["lightning", "pause", "play", "push-pin", "square", "star"]);
/** Drawn heavier where the app asks for a thick stroke, mostly at 8 to 12 px. */
const BOLD = new Set(["arrow-up", "caret-down", "caret-up", "check", "plus", "x"]);

const lucide: Record<string, unknown> = NodeModule.createRequire(
  NodePath.join(web, "package.json"),
)("lucide-react");

async function drawing(name: string, weight: "regular" | "bold" | "fill"): Promise<string> {
  const file = weight === "regular" ? name : `${name}-${weight}`;
  const url = `https://unpkg.com/@phosphor-icons/core@${PHOSPHOR_VERSION}/assets/${weight}/${file}.svg`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const paths = [...(await response.text()).matchAll(/<path d="([^"]+)"\s*\/>/g)];
  if (paths.length !== 1) throw new Error(`${url} has ${paths.length} paths, expected one`);
  return paths[0]![1]!;
}

const kebab = (name: string) =>
  name
    .replace(/([a-z])([A-Z0-9])/g, "$1-$2")
    .replace(/([0-9])([A-Z])/g, "$1-$2")
    .toLowerCase();

function section(
  constant: string,
  names: string,
  drawings: Record<string, string | undefined>,
): string {
  const lines = [`const ${constant} = ${JSON.stringify(drawings)};`];
  for (const name of names.split(" ")) {
    const exported = [`${name}Icon`, name].filter((each) => each in lucide);
    if (exported.length === 0) throw new Error(`lucide-react has no ${name}`);
    lines.push(
      `export const ${exported[0]} = /* @__PURE__ */ phosphorIcon("${kebab(name)}", ${constant});`,
      ...(exported[1] ? [`export { ${exported[0]} as ${exported[1]} };`] : []),
    );
  }
  return lines.join("\n");
}

const regularByLucideName = new Map<string, string>();
const sections = await Promise.all(
  Object.entries(ICONS).map(async ([phosphor, names]) => {
    const [regular, bold, fill] = await Promise.all([
      drawing(phosphor, "regular"),
      BOLD.has(phosphor) ? drawing(phosphor, "bold") : undefined,
      FILLED.has(phosphor) ? drawing(phosphor, "fill") : undefined,
    ]);
    for (const name of names.split(" ")) regularByLucideName.set(kebab(name), regular);
    const constant = phosphor.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());
    return section(`${constant}Drawing`, names, { regular, bold, fill });
  }),
);
sections.push(
  section("sidebarRightDrawing", "PanelRight PanelRightClose", {
    regular: await drawing("sidebar-simple", "regular"),
    transform: MIRROR,
  }),
  section("sidebarBottomDrawing", "PanelBottom", { regular: PANEL_BOTTOM }),
);

const header = `// Written by scripts/nv-phosphor-icons.ts. Run \`vp run icons:nv\` to change it.
// Drawings from Phosphor Icons ${PHOSPHOR_VERSION}, Copyright (c) 2023 Phosphor Icons, MIT License.`;

// The right-click menu builds its icons outside React, from names of its own.
const menuSource = NodeFS.readFileSync(NodePath.join(web, "src/contextMenuFallback.ts"), "utf8");
const menuNames = [...menuSource.matchAll(/^ {2}"?([a-z0-9-]+)"?: \[/gm)].map((match) => match[1]!);
const menuDrawings = Object.fromEntries(
  menuNames.flatMap((name) => {
    const regular = regularByLucideName.get(name === "trash" ? "trash-2" : name);
    return regular ? [[name, regular]] : [];
  }),
);
NodeFS.writeFileSync(
  NodePath.join(NodePath.dirname(output), "menuDrawings.ts"),
  `${header}
export const MENU_DRAWINGS: Readonly<Record<string, string>> = ${JSON.stringify(menuDrawings)};
`,
);

NodeFS.writeFileSync(
  output,
  `${header}
// oxlint-disable-next-line eslint/no-restricted-imports -- Every icon without a Phosphor drawing keeps its Lucide one.
export * from "lucide-react";
import { phosphorIcon } from "./phosphorIcon";

${sections.join("\n\n")}
`,
);
console.log(`${sections.length} drawings written to ${NodePath.relative(root, output)}`);
