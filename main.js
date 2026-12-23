"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// main.ts
var main_exports = {};
__export(main_exports, {
  default: () => PomodoroPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian = require("obsidian");
var VIEW_TYPE = "pomodoro-focus-view";
var RING_RADIUS = 96;
var RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
var SVG_NS = "http://www.w3.org/2000/svg";
var DEFAULT_SETTINGS = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakInterval: 4,
  dailyGoal: 8,
  autoStartBreaks: false,
  autoStartFocus: false,
  soundEnabled: true,
  notifyEnabled: true
};
var MODES = ["focus", "short", "long"];
var MODE_LABEL = {
  focus: "Focus",
  short: "Short break",
  long: "Long break"
};
function isoDate(date = /* @__PURE__ */ new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function formatClock(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1e3));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== void 0) node.textContent = text;
  return node;
}
function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, value);
  }
  return node;
}
var PomodoroPlugin = class extends import_obsidian.Plugin {
  settings = { ...DEFAULT_SETTINGS };
  stats = { date: isoDate(), pomodoros: 0, minutes: 0 };
  timer = {
    mode: "focus",
    status: "idle",
    remainingMs: DEFAULT_SETTINGS.focusMinutes * 6e4,
    endAt: null,
    cycle: 0
  };
  statusEl = null;
  statusDotEl = null;
  statusTextEl = null;
  view = null;
  saveTimeout = null;
  audioCtx = null;
  async onload() {
    await this.loadPluginData();
    this.registerView(VIEW_TYPE, (leaf) => new PomodoroView(leaf, this));
    this.addRibbonIcon("timer", "Open Pomodoro timer", () => {
      void this.activateView();
    });
    this.addCommand({
      id: "toggle-timer",
      name: "Start or pause the timer",
      callback: () => this.toggle()
    });
    this.addCommand({
      id: "reset-timer",
      name: "Reset the timer",
      callback: () => this.reset()
    });
    this.addCommand({
      id: "skip-phase",
      name: "Skip to the next phase",
      callback: () => this.skip()
    });
    this.addSettingTab(new PomodoroSettingTab(this.app, this));
    this.statusEl = this.addStatusBarItem();
    this.statusEl.addClass("pomo-status");
    this.statusDotEl = this.statusEl.createSpan({ cls: "pomo-status-dot" });
    this.statusTextEl = this.statusEl.createSpan({ cls: "pomo-status-text" });
    this.statusEl.setAttribute("aria-label", "Open Pomodoro timer");
    this.registerDomEvent(this.statusEl, "click", () => {
      void this.activateView();
    });
    this.registerInterval(window.setInterval(() => this.tick(), 200));
    this.refresh();
  }
  onunload() {
    if (this.saveTimeout !== null) {
      window.clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
    void this.saveData(this.buildData());
    void this.audioCtx?.close();
    this.audioCtx = null;
  }
  // ---------------------------------------------------------------- data
  async loadPluginData() {
    const raw = await this.loadData();
    this.settings = Object.assign({}, DEFAULT_SETTINGS, raw?.settings ?? {});
    const today = isoDate();
    this.stats = raw?.stats && raw.stats.date === today ? { date: today, pomodoros: raw.stats.pomodoros ?? 0, minutes: raw.stats.minutes ?? 0 } : { date: today, pomodoros: 0, minutes: 0 };
    const saved = raw?.timer;
    if (saved && MODES.includes(saved.mode)) {
      this.timer = {
        mode: saved.mode,
        status: saved.status === "running" || saved.status === "paused" ? saved.status : "idle",
        remainingMs: typeof saved.remainingMs === "number" ? saved.remainingMs : this.modeDuration(saved.mode),
        endAt: typeof saved.endAt === "number" ? saved.endAt : null,
        cycle: typeof saved.cycle === "number" ? saved.cycle : 0
      };
      if (this.timer.status === "running") {
        if (this.timer.endAt === null || this.timer.endAt <= Date.now()) {
          this.timer.remainingMs = 0;
          this.completePhase(true);
        }
      } else {
        this.timer.endAt = null;
        this.timer.remainingMs = Math.min(
          Math.max(0, this.timer.remainingMs),
          this.modeDuration(this.timer.mode)
        );
        if (this.timer.remainingMs === 0) {
          this.timer.status = "idle";
          this.timer.remainingMs = this.modeDuration(this.timer.mode);
        }
      }
    }
  }
  buildData() {
    return { settings: this.settings, stats: this.stats, timer: this.timer };
  }
  requestSave() {
    if (this.saveTimeout !== null) window.clearTimeout(this.saveTimeout);
    this.saveTimeout = window.setTimeout(() => {
      this.saveTimeout = null;
      void this.saveData(this.buildData());
    }, 300);
  }
  async saveNow() {
    if (this.saveTimeout !== null) {
      window.clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
    await this.saveData(this.buildData());
  }
  ensureToday() {
    const today = isoDate();
    if (this.stats.date !== today) {
      this.stats = { date: today, pomodoros: 0, minutes: 0 };
    }
  }
  resetTodayStats() {
    this.stats = { date: isoDate(), pomodoros: 0, minutes: 0 };
    this.refresh();
    void this.saveNow();
  }
  // ---------------------------------------------------------------- timer
  modeDuration(mode) {
    const s = this.settings;
    const minutes = mode === "focus" ? s.focusMinutes : mode === "short" ? s.shortBreakMinutes : s.longBreakMinutes;
    return Math.max(1, Math.round(minutes)) * 6e4;
  }
  getRemainingMs() {
    if (this.timer.status === "running" && this.timer.endAt !== null) {
      return Math.max(0, this.timer.endAt - Date.now());
    }
    return this.timer.remainingMs;
  }
  toggle() {
    if (this.timer.status === "running") this.pause();
    else this.start();
  }
  start() {
    if (this.timer.status === "running") return;
    const remaining = Math.max(1e3, this.timer.remainingMs);
    this.timer.remainingMs = remaining;
    this.timer.endAt = Date.now() + remaining;
    this.timer.status = "running";
    this.ensureAudio();
    this.refresh();
    this.requestSave();
  }
  pause() {
    if (this.timer.status !== "running") return;
    this.timer.remainingMs = this.getRemainingMs();
    this.timer.endAt = null;
    this.timer.status = "paused";
    this.refresh();
    this.requestSave();
  }
  reset() {
    this.timer.remainingMs = this.modeDuration(this.timer.mode);
    this.timer.endAt = null;
    this.timer.status = "idle";
    this.refresh();
    this.requestSave();
  }
  selectMode(mode) {
    if (this.timer.mode === mode) {
      if (this.timer.status !== "idle") this.reset();
      return;
    }
    this.switchMode(mode, false);
  }
  skip() {
    const current = this.timer.mode;
    if (current === "focus") {
      const next = this.timer.cycle + 1 >= this.settings.longBreakInterval ? "long" : "short";
      this.switchMode(next, false);
    } else {
      if (current === "long") this.timer.cycle = 0;
      this.switchMode("focus", false);
    }
  }
  switchMode(mode, autoStart) {
    const duration = this.modeDuration(mode);
    this.timer.mode = mode;
    this.timer.remainingMs = duration;
    this.timer.status = autoStart ? "running" : "idle";
    this.timer.endAt = autoStart ? Date.now() + duration : null;
    if (autoStart) this.ensureAudio();
    this.refresh();
    this.requestSave();
  }
  tick() {
    if (this.timer.status !== "running" || this.timer.endAt === null) return;
    const remaining = this.timer.endAt - Date.now();
    if (remaining <= 0) {
      this.timer.remainingMs = 0;
      this.completePhase(false);
      return;
    }
    this.timer.remainingMs = remaining;
    this.refresh();
  }
  completePhase(silent) {
    const finished = this.timer.mode;
    if (finished === "focus") {
      this.ensureToday();
      this.stats.pomodoros += 1;
      this.stats.minutes += this.settings.focusMinutes;
      this.timer.cycle += 1;
      const next = this.timer.cycle >= this.settings.longBreakInterval ? "long" : "short";
      this.switchMode(next, this.settings.autoStartBreaks);
      if (!silent) {
        this.notify(
          next === "long" ? "Focus done. Time for a long break." : "Focus done. Time for a short break."
        );
        this.playChime("focus");
      }
    } else {
      if (finished === "long") this.timer.cycle = 0;
      this.switchMode("focus", this.settings.autoStartFocus);
      if (!silent) {
        this.notify("Break is over. Ready to focus?");
        this.playChime("break");
      }
    }
    if (!silent) this.view?.flash();
  }
  onSettingsChanged() {
    if (this.timer.status === "idle") {
      this.timer.remainingMs = this.modeDuration(this.timer.mode);
    } else if (this.timer.status === "paused") {
      this.timer.remainingMs = Math.min(this.timer.remainingMs, this.modeDuration(this.timer.mode));
    }
    this.refresh();
    this.requestSave();
  }
  // ---------------------------------------------------------- ui helpers
  attachView(view) {
    this.view = view;
  }
  detachView(view) {
    if (this.view === view) this.view = null;
  }
  refresh() {
    this.updateStatusBar();
    this.view?.update();
  }
  updateStatusBar() {
    if (!this.statusEl || !this.statusTextEl || !this.statusDotEl) return;
    const { mode, status } = this.timer;
    const clock = formatClock(this.getRemainingMs());
    const prefix = status === "running" ? mode === "focus" ? "Focus" : "Break" : status === "paused" ? "Paused" : mode === "focus" ? "Ready" : "Break";
    this.statusTextEl.textContent = `${prefix} \xB7 ${clock}`;
    this.statusEl.dataset.status = status;
    this.statusEl.dataset.mode = mode;
    this.statusEl.toggleClass("is-running", status === "running");
  }
  notify(message) {
    if (!this.settings.notifyEnabled) return;
    new import_obsidian.Notice(message, 5e3);
  }
  ensureAudio() {
    if (!this.audioCtx) {
      try {
        this.audioCtx = new AudioContext();
      } catch {
        this.audioCtx = null;
      }
    }
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      void this.audioCtx.resume();
    }
  }
  playChime(kind) {
    if (!this.settings.soundEnabled) return;
    this.ensureAudio();
    const ctx = this.audioCtx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = kind === "focus" ? [523.25, 659.25, 783.99] : [783.99, 659.25, 523.25];
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = now + index * 0.16;
      gain.gain.setValueAtTime(1e-4, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(1e-4, start + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.7);
    });
  }
  async activateView() {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE);
    if (existing.length > 0) {
      await this.app.workspace.revealLeaf(existing[0]);
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (!leaf) return;
    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }
};
var PomodoroView = class extends import_obsidian.ItemView {
  plugin;
  shell;
  tabs = /* @__PURE__ */ new Map();
  modeLabelEl;
  timeEl;
  statusTextEl;
  ringBar;
  dotsWrap;
  dots = [];
  dotCount = 0;
  mainBtn;
  mainIconEl;
  mainLabelEl;
  statCountEl;
  statMinutesEl;
  statGoalEl;
  flashTimer = null;
  lastClock = "";
  lastMainState = "";
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }
  getViewType() {
    return VIEW_TYPE;
  }
  getDisplayText() {
    return "Pomodoro";
  }
  getIcon() {
    return "timer";
  }
  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("pomodoro-view");
    const shell = el("div", "pomo-shell");
    this.shell = shell;
    const tabsWrap = el("div", "pomo-tabs");
    tabsWrap.setAttribute("role", "tablist");
    for (const mode of MODES) {
      const btn = el("button", "pomo-tab", MODE_LABEL[mode]);
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-label", MODE_LABEL[mode]);
      this.registerDomEvent(btn, "click", () => this.plugin.selectMode(mode));
      tabsWrap.append(btn);
      this.tabs.set(mode, btn);
    }
    shell.append(tabsWrap);
    const stage = el("div", "pomo-stage");
    const ring = svgEl("svg", {
      class: "pomo-ring",
      viewBox: "0 0 220 220",
      "aria-hidden": "true"
    });
    const defs = svgEl("defs");
    const grad = svgEl("linearGradient", {
      id: "pomo-grad",
      x1: "0",
      y1: "0",
      x2: "1",
      y2: "1"
    });
    grad.append(
      svgEl("stop", { offset: "0%", class: "pomo-grad-a" }),
      svgEl("stop", { offset: "100%", class: "pomo-grad-b" })
    );
    defs.append(grad);
    const track = svgEl("circle", {
      class: "pomo-ring-track",
      cx: "110",
      cy: "110",
      r: String(RING_RADIUS)
    });
    const bar = svgEl("circle", {
      class: "pomo-ring-bar",
      cx: "110",
      cy: "110",
      r: String(RING_RADIUS)
    });
    bar.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    bar.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
    this.ringBar = bar;
    ring.append(defs, track, bar);
    const center = el("div", "pomo-center");
    this.modeLabelEl = el("span", "pomo-mode-label", "Focus");
    this.timeEl = el("span", "pomo-time", "25:00");
    this.timeEl.setAttribute("role", "timer");
    this.timeEl.setAttribute("aria-live", "off");
    this.statusTextEl = el("span", "pomo-status-text", "Ready");
    center.append(this.modeLabelEl, this.timeEl, this.statusTextEl);
    stage.append(ring, center);
    shell.append(stage);
    this.dotsWrap = el("div", "pomo-dots");
    this.dotsWrap.setAttribute("aria-label", "Focus sessions in this cycle");
    shell.append(this.dotsWrap);
    const controls = el("div", "pomo-controls");
    const resetBtn = el("button", "pomo-btn pomo-btn-ghost");
    resetBtn.type = "button";
    resetBtn.setAttribute("aria-label", "Reset timer");
    resetBtn.setAttribute("title", "Reset timer");
    (0, import_obsidian.setIcon)(resetBtn, "rotate-ccw");
    this.registerDomEvent(resetBtn, "click", () => this.plugin.reset());
    const mainBtn = el("button", "pomo-btn pomo-btn-main");
    mainBtn.type = "button";
    mainBtn.setAttribute("aria-label", "Start timer");
    this.mainIconEl = el("span", "pomo-btn-icon");
    (0, import_obsidian.setIcon)(this.mainIconEl, "play");
    this.mainLabelEl = el("span", "pomo-btn-label", "Start");
    mainBtn.append(this.mainIconEl, this.mainLabelEl);
    this.mainBtn = mainBtn;
    this.registerDomEvent(mainBtn, "click", () => this.plugin.toggle());
    const skipBtn = el("button", "pomo-btn pomo-btn-ghost");
    skipBtn.type = "button";
    skipBtn.setAttribute("aria-label", "Skip to next phase");
    skipBtn.setAttribute("title", "Skip to next phase");
    (0, import_obsidian.setIcon)(skipBtn, "skip-forward");
    this.registerDomEvent(skipBtn, "click", () => this.plugin.skip());
    controls.append(resetBtn, mainBtn, skipBtn);
    shell.append(controls);
    const statsWrap = el("div", "pomo-stats");
    const makeStat = (label) => {
      const cell = el("div", "pomo-stat");
      const value = el("span", "pomo-stat-value", "0");
      const caption = el("span", "pomo-stat-label", label);
      cell.append(value, caption);
      statsWrap.append(cell);
      return value;
    };
    this.statCountEl = makeStat("Sessions today");
    this.statMinutesEl = makeStat("Focus minutes");
    this.statGoalEl = makeStat("Daily goal");
    shell.append(statsWrap);
    root.append(shell);
    this.registerDomEvent(root, "keydown", (evt) => {
      if (evt.key === " " && !(evt.target instanceof HTMLButtonElement)) {
        evt.preventDefault();
        this.plugin.toggle();
      }
    });
    this.plugin.attachView(this);
    this.update();
  }
  async onClose() {
    if (this.flashTimer !== null) {
      window.clearTimeout(this.flashTimer);
      this.flashTimer = null;
    }
    this.plugin.detachView(this);
  }
  flash() {
    const shell = this.shell;
    shell.removeClass("is-celebrate");
    void shell.offsetWidth;
    shell.addClass("is-celebrate");
    if (this.flashTimer !== null) window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => {
      shell.removeClass("is-celebrate");
      this.flashTimer = null;
    }, 1100);
  }
  update() {
    const { timer, settings, stats } = this.plugin;
    const duration = this.plugin.modeDuration(timer.mode);
    const remaining = this.plugin.getRemainingMs();
    const fraction = Math.min(1, Math.max(0, 1 - remaining / duration));
    this.shell.dataset.mode = timer.mode;
    this.shell.dataset.status = timer.status;
    this.tabs.forEach((btn, mode) => {
      const active = mode === timer.mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    this.modeLabelEl.textContent = MODE_LABEL[timer.mode];
    const clock = formatClock(remaining);
    if (clock !== this.lastClock) {
      this.timeEl.textContent = clock;
      this.lastClock = clock;
    }
    this.statusTextEl.textContent = timer.status === "running" ? timer.mode === "focus" ? "Focusing\u2026" : "On a break" : timer.status === "paused" ? "Paused" : "Ready to start";
    this.ringBar.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - fraction));
    const mainState = timer.status === "running" ? "pause" : timer.status === "paused" ? "resume" : "start";
    if (mainState !== this.lastMainState) {
      this.lastMainState = mainState;
      (0, import_obsidian.setIcon)(this.mainIconEl, timer.status === "running" ? "pause" : "play");
      const label = mainState === "pause" ? "Pause" : mainState === "resume" ? "Resume" : "Start";
      this.mainLabelEl.textContent = label;
      this.mainBtn.setAttribute("aria-label", `${label} timer`);
    }
    const interval = Math.max(1, Math.round(settings.longBreakInterval));
    if (interval !== this.dotCount) {
      this.dotCount = interval;
      this.dotsWrap.empty();
      this.dots = [];
      for (let i = 0; i < interval; i++) {
        const dot = el("span", "pomo-dot");
        this.dotsWrap.append(dot);
        this.dots.push(dot);
      }
    }
    const done = Math.min(this.dots.length, Math.max(0, timer.cycle));
    this.dots.forEach((dot, index) => dot.classList.toggle("is-done", index < done));
    this.statCountEl.textContent = String(stats.pomodoros);
    this.statMinutesEl.textContent = `${stats.minutes}m`;
    const goal = Math.max(1, Math.round(settings.dailyGoal));
    const percent = Math.min(100, Math.round(stats.pomodoros / goal * 100));
    this.statGoalEl.textContent = `${percent}%`;
  }
};
var PomodoroSettingTab = class extends import_obsidian.PluginSettingTab {
  plugin;
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    new import_obsidian.Setting(containerEl).setName("Timer").setHeading();
    new import_obsidian.Setting(containerEl).setName("Focus length").setDesc("Minutes for one focus session.").addSlider(
      (slider) => slider.setLimits(5, 120, 5).setValue(this.plugin.settings.focusMinutes).setDynamicTooltip().onChange((value) => {
        this.plugin.settings.focusMinutes = value;
        this.plugin.onSettingsChanged();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Short break").setDesc("Minutes for a short break.").addSlider(
      (slider) => slider.setLimits(1, 30, 1).setValue(this.plugin.settings.shortBreakMinutes).setDynamicTooltip().onChange((value) => {
        this.plugin.settings.shortBreakMinutes = value;
        this.plugin.onSettingsChanged();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Long break").setDesc("Minutes for a long break.").addSlider(
      (slider) => slider.setLimits(5, 60, 5).setValue(this.plugin.settings.longBreakMinutes).setDynamicTooltip().onChange((value) => {
        this.plugin.settings.longBreakMinutes = value;
        this.plugin.onSettingsChanged();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Long break after").setDesc("Number of focus sessions before a long break.").addSlider(
      (slider) => slider.setLimits(2, 8, 1).setValue(this.plugin.settings.longBreakInterval).setDynamicTooltip().onChange((value) => {
        this.plugin.settings.longBreakInterval = value;
        this.plugin.onSettingsChanged();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Daily goal").setDesc("Focus sessions you want to finish each day.").addSlider(
      (slider) => slider.setLimits(1, 20, 1).setValue(this.plugin.settings.dailyGoal).setDynamicTooltip().onChange((value) => {
        this.plugin.settings.dailyGoal = value;
        this.plugin.onSettingsChanged();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Flow").setHeading();
    new import_obsidian.Setting(containerEl).setName("Auto-start breaks").setDesc("Start a break as soon as a focus session ends.").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.autoStartBreaks).onChange((value) => {
        this.plugin.settings.autoStartBreaks = value;
        this.plugin.requestSave();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Auto-start focus").setDesc("Start the next focus session as soon as a break ends.").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.autoStartFocus).onChange((value) => {
        this.plugin.settings.autoStartFocus = value;
        this.plugin.requestSave();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Completion sound").setDesc("Play a soft chime when a phase ends.").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.soundEnabled).onChange((value) => {
        this.plugin.settings.soundEnabled = value;
        this.plugin.requestSave();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Notifications").setDesc("Show a notice when a phase ends.").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.notifyEnabled).onChange((value) => {
        this.plugin.settings.notifyEnabled = value;
        this.plugin.requestSave();
      })
    );
    new import_obsidian.Setting(containerEl).setName("Today").setHeading();
    new import_obsidian.Setting(containerEl).setName("Reset today's stats").setDesc("Clear today's session count and focus minutes.").addButton(
      (button) => button.setButtonText("Reset stats").setWarning().onClick(() => {
        this.plugin.resetTodayStats();
      })
    );
  }
};
