const path = require("path");

const TITLE_CHARS = 24;
const ROW_CHARS = 40;
const MAX_ITEMS = 20;
const TICK_MS = 30_000;
const START_EARLY_MS = 60_000;
const START_LATE_MS = 5 * 60_000;
const TITLE_AHEAD_MS = 60 * 60_000;
const RED_DOT = "\u001b[31m●\u001b[0m";
const KINDS = ["event", "task", "routine"];

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const text = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const PNG_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_ICON_CHARS = 100_000;
const pageIcon = value => (typeof value === "string" && value.length <= MAX_ICON_CHARS && PNG_URL.test(value) ? value : null);
const instant = value => (typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null);

const cleanNotice = raw => {
  const notice = { title: text(raw?.title, 120), body: text(raw?.body, 200), action: text(raw?.action, 40) };
  return notice.title ? notice : null;
};

const cleanAgenda = raw =>
  (Array.isArray(raw) ? raw : []).slice(0, MAX_ITEMS).flatMap(item => {
    const id = text(item?.id, 100);
    const title = text(item?.title, 200);
    const kind = KINDS.includes(item?.kind) ? item.kind : null;
    if (!id || !title || !kind) return [];
    const icon = pageIcon(item.icon);
    return [{ id, kind, title, time: text(item.time, 20) || null, startsAt: instant(item.startsAt), endsAt: instant(item.endsAt), joinable: kind === "event" && item.joinable === true, ...(icon ? { icon, iconTemplate: item.iconTemplate === true } : {}) }];
  });

const startOf = item => (item.startsAt ? Date.parse(item.startsAt) : Number.NaN);
const endOf = item => (item.endsAt ? Date.parse(item.endsAt) : Number.NaN);

const nextItem = (items, now) =>
  items
    .filter(i => startOf(i) > now || (startOf(i) <= now && now < endOf(i)))
    .sort((a, b) => startOf(a) - startOf(b))[0] ?? null;

const startKey = item => `${item.id}@${item.startsAt}`;

const startingNow = (items, now, notified) =>
  items.filter(i => i.joinable && Number.isFinite(startOf(i)) && now >= startOf(i) - START_EARLY_MS && now <= startOf(i) + START_LATE_MS && !notified.has(startKey(i)));

const whenLabel = (item, now) => {
  if (startOf(item) <= now) return "now";
  const minutes = Math.ceil((startOf(item) - now) / 60_000);
  return minutes < 60 ? `in ${minutes} min` : `in ${Math.round(minutes / 60)} hr`;
};

const trayTitle = ({ items, recording, hidden }, now) => {
  if (recording) return `${RED_DOT} Recording`;
  if (hidden) return "";
  const next = nextItem(items, now);
  return next && startOf(next) - now <= TITLE_AHEAD_MS ? `${clip(next.title, TITLE_CHARS)} • ${whenLabel(next, now)}` : "";
};

const plain = title => title.replace(/\u001b\[\d+m/g, "");

const BAR_SCALE = 2;
const BAR_GAP_PX = 6;

// Two bitmaps (BGRA, `width` by `height` pixels) side by side, `gap` pixels apart, each centered vertically.
const composeBitmaps = (left, right, gap) => {
  const width = left.width + gap + right.width;
  const height = Math.max(left.height, right.height);
  const data = Buffer.alloc(width * height * 4);
  const paste = (bitmap, x0) => {
    const y0 = Math.floor((height - bitmap.height) / 2);
    for (let y = 0; y < bitmap.height; y++) {
      bitmap.data.copy(data, ((y0 + y) * width + x0) * 4, y * bitmap.width * 4, (y + 1) * bitmap.width * 4);
    }
  };
  paste(left, 0);
  paste(right, left.width + gap);
  return { width, height, data };
};

const inOrder = items => [...items].sort((a, b) => (Number.isFinite(startOf(a)) ? startOf(a) : -Infinity) - (Number.isFinite(startOf(b)) ? startOf(b) : -Infinity));

const trayMenu = ({ items, recording, hidden, notetaker }, act, iconFor = () => undefined) => {
  const rows = inOrder(items).map(i => {
    const icon = iconFor(i);
    return {
      label: i.time ? `${i.time}   ${clip(i.title, ROW_CHARS)}` : clip(i.title, ROW_CHARS),
      ...(icon ? { icon } : {}),
      click: () => act.open(i.id),
    };
  });
  return [
    ...(rows.length ? rows : [{ label: "Nothing else today", enabled: false }]),
    { type: "separator" },
    ...(notetaker || recording ? [{ label: recording ? "Open Notetaker" : "Record a meeting", click: act.notetaker }] : []),
    { label: "Open QTR", click: act.show },
    { label: "Hide next item", type: "checkbox", checked: hidden, click: act.toggleHidden },
    { type: "separator" },
    { label: "Quit QTR", click: act.quit },
  ];
};

const setupTray = ({ Tray, Menu, nativeImage, iconPath, platform, readHidden, writeHidden, act, now = Date.now }) => {
  const state = { items: [], notetaker: false, recording: false, hidden: readHidden() };
  const notified = new Set();
  const image = nativeImage.createFromPath(iconPath);
  if (platform === "darwin") image.setTemplateImage(true);
  const tray = new Tray(platform === "darwin" ? image : image.resize({ width: 16, height: 16 }));
  const icons = Object.fromEntries(KINDS.map(kind => {
    const icon = nativeImage.createFromPath(path.join(path.dirname(iconPath), `${kind}Template.png`));
    if (platform === "darwin") icon.setTemplateImage(true);
    return [kind, icon];
  }));
  const drawn = new Map();
  const iconFor = item => {
    if (item.icon) {
      const key = `${item.iconTemplate ? "t" : "c"}:${item.icon}`;
      if (!drawn.has(key)) {
        if (drawn.size >= 64) drawn.clear();
        const image = nativeImage.createFromBuffer(Buffer.from(item.icon.slice(item.icon.indexOf(",") + 1), "base64"), { scaleFactor: 2 });
        if (platform === "darwin" && item.iconTemplate) image.setTemplateImage(true);
        drawn.set(key, image.isEmpty() ? null : image);
      }
      const image = drawn.get(key);
      if (image) return image;
    }
    return icons[item.kind];
  };
  // The menu bar shows the logo, and while the title names the next item, the logo and that item's glyph side by
  // side (one template image, so the menu bar tints both). A glyph that is in colour, like a Google or Outlook
  // logo, can't be tinted: the bar takes the plain mark for its kind instead.
  const bitmapOf = img => {
    const size = img.getSize(BAR_SCALE);
    const width = Math.round(size.width * BAR_SCALE);
    const height = Math.round(size.height * BAR_SCALE);
    const data = img.toBitmap({ scaleFactor: BAR_SCALE });
    return data.length === width * height * 4 ? { width, height, data } : null;
  };
  const withGlyph = glyph => {
    try {
      const left = bitmapOf(image);
      const right = bitmapOf(glyph);
      if (!left || !right) return null;
      const out = composeBitmaps(left, right, BAR_GAP_PX);
      const composed = nativeImage.createFromBitmap(out.data, { width: out.width, height: out.height, scaleFactor: BAR_SCALE });
      composed.setTemplateImage(true);
      return composed;
    } catch {
      return null;
    }
  };
  const bars = new Map();
  let shown = "logo";
  const showBar = title => {
    const next = title && !state.recording ? nextItem(state.items, now()) : null;
    const own = !!(next && next.icon && next.iconTemplate);
    const glyph = next ? (own ? iconFor(next) : icons[next.kind]) : null;
    const key = glyph ? (own ? `p:${next.icon}` : `k:${next.kind}`) : "logo";
    if (key === shown) return;
    shown = key;
    if (key === "logo") return tray.setImage(image);
    if (!bars.has(key)) {
      if (bars.size >= 16) bars.clear();
      bars.set(key, withGlyph(glyph));
    }
    tray.setImage(bars.get(key) ?? image);
  };
  const toggleHidden = () => {
    state.hidden = !state.hidden;
    writeHidden(state.hidden);
    render();
  };
  const announce = () => {
    if (!state.notetaker || state.recording || !act.meetingStarting) return;
    for (const item of startingNow(state.items, now(), notified)) {
      notified.add(startKey(item));
      act.meetingStarting(item);
    }
  };
  const render = () => {
    announce();
    const title = trayTitle(state, now());
    if (platform === "darwin") {
      tray.setTitle(title);
      showBar(title);
    }
    tray.setToolTip(plain(title) || "QTR");
    tray.setContextMenu(Menu.buildFromTemplate(trayMenu(state, { ...act, toggleHidden }, iconFor)));
  };
  render();
  const timer = setInterval(render, TICK_MS);
  return {
    setAgenda: raw => {
      state.items = cleanAgenda(raw?.items);
      state.notetaker = raw?.notetaker === true;
      render();
    },
    setRecording: on => {
      if (state.recording === !!on) return;
      state.recording = !!on;
      render();
    },
    destroy: () => {
      clearInterval(timer);
      tray.destroy();
    },
  };
};

module.exports = { composeBitmaps, cleanAgenda, cleanNotice, nextItem, startingNow, startKey, whenLabel, trayTitle, trayMenu, setupTray };
