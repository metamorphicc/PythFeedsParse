import WebSocket from "ws";
import readline from "readline";
import chalk from "chalk";
import dotenv from "dotenv";

dotenv.config();

const TOKEN = process.env.PYTH_TOKEN?.trim() ?? "";
const ENDPOINT = "wss://pyth-lazer-0.dourolabs.app/v1/stream";

const ASSETS = [
  { name: "GOLD (XAU/USD)", id: 346 },
  { name: "SILVER (XAG/USD)", id: 345 },
  { name: "APPLE (AAPL)", id: 922 },
  { name: "TESLA (TSLA)", id: 1435 },
  { name: "NVIDIA (NVDA)", id: 1314 },
  { name: "USD", id: 1398 },
  { name: "MICROSOFT (MSFT)", id: 1292 },
  { name: "AMAZON (AMZN)", id: 954 },
  { name: "GOOGLE (GOOGL)", id: 1163 },
];

if (!TOKEN) {
  console.error("Missing PYTH_TOKEN in environment");
  process.exit(1);
}

const ui = {
  border: chalk.hex("#3a3f58"),
  accent: chalk.hex("#7c9cff"),
  accent2: chalk.hex("#65f0c7"),
  gold: chalk.hex("#f5c451"),
  muted: chalk.hex("#7d8596"),
  danger: chalk.hex("#ff6b81"),
  up: chalk.hex("#4ade80"),
  down: chalk.hex("#fb7185"),
  text: chalk.hex("#e6eaf2"),
};

type Asset = { name: string; id: number };
type PriceState = {
  price: number | null;
  lastPrice: number | null;
  exponent: number | null;
  bid: number | null;
  ask: number | null;
  confidence: number | null;
  publisherCount: number | null;
  marketSession: string | null;
  status: "live" | "closed" | "waiting";
  updatedAt: string | null;
};

type TableState = {
  asset: Asset;
  price: number | null;
  bid: number | null;
  ask: number | null;
  spread: number | null;
  conf: number | null;
  session: string | null;
  fresh: "fresh" | "stale" | "unknown";
  updatedAt: string | null;
  trend: "▲" | "▼" | "•";
};

function line(width = 86) {
  return ui.border("─".repeat(width));
}

function center(text: string, width = 86) {
  const plain = text.replace(/\x1B\[[0-9;]*m/g, "");
  const pad = Math.max(0, Math.floor((width - plain.length) / 2));
  return `${" ".repeat(pad)}${text}`;
}

function chunkIntoColumns<T>(items: T[], columns: number): T[][] {
  const rows = Math.ceil(items.length / columns);
  const out: any = Array.from({ length: rows }, () => []);
  items?.forEach((item, index) => {
    out[index % rows].push(item);
  });
  return out;
}

function renderMenuGrid() {
  const rows = chunkIntoColumns(ASSETS, 2);
  const leftWidth = 39;
  const rightWidth = 39;

  for (const row of rows) {
    const left = row[0];
    const right = row[1];

    const leftText = left
      ? `${ui.accent(
          String(ASSETS.indexOf(left) + 1).padStart(2, " ")
        )}  ${ui.text(left.name)}`
      : "";

    const rightText = right
      ? `${ui.accent(
          String(ASSETS.indexOf(right) + 1).padStart(2, " ")
        )}  ${ui.text(right.name)}`
      : "";

    console.log(
      ` ${leftText.padEnd(leftWidth)} ${rightText.padEnd(rightWidth)}`
    );
  }
}

function showMenu() {
  process.stdin.removeAllListeners("keypress");
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  process.stdin.pause();

  console.clear();
  console.log(ui.border("┌" + "─".repeat(84) + "┐"));
  console.log(
    ui.border("│") +
      center(ui.accent.bold("PYTH LAZER PRICE TERMINAL"), 84) +
      ui.border("│")
  );
  console.log(
    ui.border("│") +
      center(ui.muted("multi-asset parser for pro feeds"), 84) +
      ui.border("│")
  );
  console.log(ui.border("└" + "─".repeat(84) + "┘"));
  console.log("");
  console.log(center(ui.muted("created by @morpphhhaw")));
  console.log("");
  console.log(line());
  renderMenuGrid();
  console.log(line());
  console.log(ui.gold("Select one or more assets: 1,3,7"));
  console.log(ui.gold("Type 'a' to select all"));
  console.log(ui.muted("Ctrl+C to exit"));

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  rl.question(ui.gold("\n> "), (answer) => {
    const value = answer.trim().toLowerCase();

    if (value === "a") {
      rl.close();
      connect(ASSETS);
      return;
    }

    const indexes = Array.from(
      new Set(
        value
          .split(",")
          .map((x) => Number.parseInt(x.trim(), 10))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= ASSETS.length)
      )
    );

    const selected = indexes
      .map((i) => ASSETS[i - 1])
      .filter((asset): asset is Asset => asset !== undefined);

    rl.close();

    if (selected.length > 0) {
      connect(selected);
    } else {
      showMenu();
    }
  });
}

function formatPrice(price: number) {
  if (price >= 1000) return price.toFixed(2);
  if (price >= 100) return price.toFixed(3);
  if (price >= 1) return price.toFixed(4);
  return price.toFixed(6);
}
function sessionLabel(session: string | null): string {
  if (!session) return ui.muted("—");
  switch (session) {
    case "regular":
      return ui.accent2("REGULAR");
    case "preMarket":
      return ui.gold("PRE");
    case "postMarket":
      return ui.gold("POST");
    case "overNight":
      return ui.muted("NIGHT");
    case "closed":
      return ui.danger("CLOSED");
    default:
      return ui.muted(session);
  }
}
function renderTable(selected: Asset[], state: Map<number, PriceState>) {
  console.clear();
  console.log(ui.border("┌" + "─".repeat(114) + "┐"));
  console.log(ui.border("│") + center(ui.accent.bold(`TRACKING ${selected.length} ASSET${selected.length > 1 ? "S" : ""}`), 114) + ui.border("│"));
  console.log(ui.border("│") + center(ui.muted("ESC / BACKSPACE = menu"), 114) + ui.border("│"));
  console.log(ui.border("└" + "─".repeat(114) + "┘"));
  console.log("");
  console.log(line(116));
  console.log(
    `${ui.muted("ASSET".padEnd(20))}` +
    `${ui.muted("PRICE".padEnd(14))}` +
    `${ui.muted("BID".padEnd(14))}` +
    `${ui.muted("ASK".padEnd(14))}` +
    `${ui.muted("SPREAD".padEnd(12))}` +
    `${ui.muted("CONF".padEnd(12))}` +
    `${ui.muted("PUB".padEnd(6))}` +
    `${ui.muted("SESSION".padEnd(12))}` +
    `${ui.muted("UPDATED")}`
  );
  console.log(line(116));

  for (const asset of selected) {
    const item = state.get(asset.id);

    if (!item || item.status === "waiting") {
      console.log(
        `${ui.text(asset.name.padEnd(20))}` +
        `${ui.muted("waiting...".padEnd(14))}` +
        `${ui.muted("—".padEnd(14))}` +
        `${ui.muted("—".padEnd(14))}` +
        `${ui.muted("—".padEnd(12))}` +
        `${ui.muted("—".padEnd(12))}` +
        `${ui.muted("—".padEnd(6))}` +
        `${ui.muted("—".padEnd(12))}` +
        `${ui.muted("—")}`
      );
      continue;
    }

    if (item.status === "closed") {
      console.log(
        `${ui.text(asset.name.padEnd(20))}` +
        `${ui.gold("CLOSED".padEnd(14))}` +
        `${ui.muted("—".padEnd(14))}` +
        `${ui.muted("—".padEnd(14))}` +
        `${ui.muted("—".padEnd(12))}` +
        `${ui.muted("—".padEnd(12))}` +
        `${ui.muted("—".padEnd(6))}` +
        `${sessionLabel(item.marketSession)}${" ".repeat(Math.max(0, 12 - (item.marketSession ?? "—").length))}` +
        `${ui.muted(item.updatedAt ?? "—")}`
      );
      continue;
    }

    let trend = "•";
    let color = ui.text;

    if (item.lastPrice !== null && item.price !== null) {
      if (item.price > item.lastPrice) { trend = "▲"; color = ui.up; }
      else if (item.price < item.lastPrice) { trend = "▼"; color = ui.down; }
    }

    const priceStr = item.price !== null ? `${trend} ${formatPrice(item.price)}` : "—";
    const bidStr = item.bid !== null ? formatPrice(item.bid) : "—";
    const askStr = item.ask !== null ? formatPrice(item.ask) : "—";
    const spreadStr = item.bid !== null && item.ask !== null
      ? formatPrice(item.ask - item.bid)
      : "—";
    const confStr = item.confidence !== null && item.exponent !== null
      ? formatPrice(item.confidence * Math.pow(10, item.exponent))
      : "—";
    const pubStr = item.publisherCount !== null ? String(item.publisherCount) : "—";
    const sessionRaw = item.marketSession ?? "—";

    console.log(
      `${ui.text(asset.name.padEnd(20))}` +
      `${color(priceStr.padEnd(14))}` +
      `${ui.muted(bidStr.padEnd(14))}` +
      `${ui.muted(askStr.padEnd(14))}` +
      `${ui.accent(spreadStr.padEnd(12))}` +
      `${ui.muted(confStr.padEnd(12))}` +
      `${ui.muted(pubStr.padEnd(6))}` +
      `${sessionLabel(item.marketSession)}${" ".repeat(Math.max(0, 12 - sessionRaw.length))}` +
      `${ui.muted(item.updatedAt ?? "—")}`
    );
  }

  console.log(line(116));
}

function connect(selected: Asset[]) {
  process.stdin.removeAllListeners("keypress");

  const ws = new WebSocket(ENDPOINT, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  });

  let isExiting = false;

  const state = new Map<number, PriceState>(
    selected.map((asset) => [
      asset.id,
      {
        price: null,
        lastPrice: null,
        exponent: null,
        bid: null,
        ask: null,
        confidence: null,
        publisherCount: null,
        marketSession: null,
        status: "waiting",
        updatedAt: null,
      },
    ])
  );

  renderTable(selected, state);

  readline.emitKeypressEvents(process.stdin);
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.resume();

  const handleKey = (
    _chunk: unknown,
    key: { name?: string; ctrl?: boolean }
  ) => {
    if (key?.ctrl && key.name === "c") {
      process.exit(0);
    }
    if (key && (key.name === "escape" || key.name === "backspace")) {
      if (isExiting) return;
      isExiting = true;
      process.stdin.removeListener("keypress", handleKey);
      ws.terminate();
      showMenu();
    }
  };

  process.stdin.on("keypress", handleKey);

  ws.on("open", () => {
    ws.send(
      JSON.stringify({
        type: "subscribe",
        subscriptionId: 1,
        priceFeedIds: selected.map((a) => a.id),
        properties: [
          "price",
          "exponent",
          "bestBidPrice",
          "bestAskPrice",
          "confidence",
          "publisherCount",
          "marketSession",
          "feedUpdateTimestamp",
        ],
        channel: "fixed_rate@200ms",
        formats: ["evm"],
        deliveryFormat: "json",
        parsed: true,
      })
    );
  });

  ws.on("message", (data) => {
    if (isExiting) return;

    let res: any;
    try {
      res = JSON.parse(data.toString());
    } catch {
      return;
    }

    if (res.type === "error") {
      console.log(ui.danger(`\n[SERVER ERROR] ${res.error}`));
      return;
    }

    if (res.type !== "streamUpdated") return;

    const feeds = res.parsed?.priceFeeds;

    if (!feeds || feeds.length === 0) {
      for (const asset of selected) {
        const current = state.get(asset.id);
        if (current) {
          state.set(asset.id, {
            ...current,
            status: "closed",
            updatedAt: new Date().toLocaleTimeString(),
          });
        }
      }
      renderTable(selected, state);
      return;
    }

    for (const f of feeds) {
      const current = state.get(f.priceFeedId);
      if (!current) continue;
      const exp = Number(f.exponent);
      const price = Number(f.price) * Math.pow(10, exp);
      const bid =
        f.bestBidPrice != null
          ? Number(f.bestBidPrice) * Math.pow(10, exp)
          : null;
      const ask =
        f.bestAskPrice != null
          ? Number(f.bestAskPrice) * Math.pow(10, exp)
          : null;
      const confidence = f.confidence != null ? Number(f.confidence) : null;
      const publisherCount =
        f.publisherCount != null ? Number(f.publisherCount) : null;
      const marketSession = f.marketSession ?? null;

      state.set(f.priceFeedId, {
        price,
        lastPrice: current.price,
        exponent: exp,
        bid,
        ask,
        confidence,
        publisherCount,
        marketSession,
        status: "live",
        updatedAt: new Date().toLocaleTimeString(),
      });
    }

    renderTable(selected, state);
  });

  ws.on("error", (err) => {
    if (!isExiting) {
      console.log(`\n${ui.danger(`Error: ${err.message}`)}`);
    }
  });

  ws.on("close", () => {
    if (!isExiting) {
      isExiting = true;
      process.stdin.removeListener("keypress", handleKey);
      console.log(`\n${ui.danger("Connection lost")}`);
      setTimeout(showMenu, 1500);
    }
  });
}

showMenu();
