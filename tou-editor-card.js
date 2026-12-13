/*!
 * tou-editor-card
 * Compact, directly editable Time-of-Use table for Home Assistant
 * (Deye / Sunsynk / Solarman inverters and anything exposing the same entities).
 * MIT License
 */

const CARD_VERSION = "1.0.0";

const I18N = {
  es: {
    title: "Tiempo de uso",
    grid: "Red",
    start: "Inicio",
    end: "Fin",
    power: "Pot (W)",
    soc: "Bat (%)",
    program: "Programa",
    invalid: "Valor no válido",
    missing: "Entidad no encontrada",
    modes: {
      disabled: "Desactivado",
      enabled: "Activado",
      weekdays: "Entre semana",
      weekend: "Fin de semana",
      week: "Toda la semana",
    },
  },
  en: {
    title: "Time of use",
    grid: "Grid",
    start: "Start",
    end: "End",
    power: "Power (W)",
    soc: "Batt (%)",
    program: "Program",
    invalid: "Invalid value",
    missing: "Entity not found",
    modes: {
      disabled: "Disabled",
      enabled: "Enabled",
      weekdays: "Weekdays",
      weekend: "Weekend",
      week: "Whole week",
    },
  },
};

const BAD_STATES = ["unavailable", "unknown", "", undefined, null];

class TouEditorCard extends HTMLElement {
  /* ------------------------------------------------------------------ *
   * Pure helpers (static so they can be unit-tested without a browser)  *
   * ------------------------------------------------------------------ */

  /** "HH:MM[:SS]" -> minutes since midnight, or null when invalid. */
  static toMinutes(value) {
    if (typeof value !== "string") return null;
    const m = value.match(/^(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }

  /**
   * Index (0-based) of the program running at `nowMin`: the one with the
   * latest start that is not in the future. Before the first start of the
   * day, the program that started last (yesterday's) is still running.
   */
  static activeIndex(starts, nowMin) {
    let best = -1;
    let bestMin = -1;
    let latest = -1;
    let latestMin = -1;
    starts.forEach((m, i) => {
      if (m === null) return;
      if (m <= nowMin && m > bestMin) {
        best = i;
        bestMin = m;
      }
      if (m > latestMin) {
        latest = i;
        latestMin = m;
      }
    });
    return best !== -1 ? best : latest;
  }

  /** Is the grid charging ticked for this select state? */
  static gridIsOn(state, cfg) {
    return state === cfg.grid_option || state === cfg.both_option;
  }

  /**
   * Next option when the grid tick is toggled. Keeps the generator flag
   * intact for installs that have one (Grid <-> Disabled, Both <-> Generator).
   */
  static nextGridOption(state, cfg, options) {
    const on = TouEditorCard.gridIsOn(state, cfg);
    let next;
    if (on) next = state === cfg.both_option ? cfg.generator_option : cfg.off_option;
    else next = state === cfg.generator_option ? cfg.both_option : cfg.grid_option;
    if (Array.isArray(options) && options.length && !options.includes(next)) {
      next = on ? cfg.off_option : cfg.grid_option;
    }
    return next;
  }

  /* ------------------------------------------------------------------ *
   * Lovelace card API                                                   *
   * ------------------------------------------------------------------ */

  static getStubConfig() {
    return { type: "custom:tou-editor-card", prefix: "inversor_deye", programs: 6 };
  }

  getCardSize() {
    return (this._config ? this._config.programs : 6) + 2;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6, rows: "auto" };
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._hass = null;
    this._config = null;
    this._built = false;
    this._timer = null;
  }

  setConfig(config) {
    if (!config || typeof config !== "object") {
      throw new Error("Invalid configuration");
    }
    const prefix = config.prefix || "inversor_deye";
    const programs = Math.max(1, Math.min(12, Number(config.programs ?? 6) || 6));
    this._config = {
      prefix,
      programs,
      title: config.title,
      entity: config.entity || `select.${prefix}_time_of_use`,
      show_mode: config.show_mode !== false,
      show_grid: config.show_grid !== false,
      highlight_active: config.highlight_active !== false,
      grid_option: config.grid_option || "Grid",
      generator_option: config.generator_option || "Generator",
      both_option: config.both_option || "Both",
      off_option: config.off_option || "Disabled",
    };
    this._built = false;
    if (this._hass) this._build();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    if (!this._built) this._build();
    this._update();
  }

  connectedCallback() {
    // Re-evaluate which program is active even if no entity changes.
    this._timer = setInterval(() => this._update(), 30000);
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    this._timer = null;
  }

  /* ------------------------------------------------------------------ *
   * Helpers                                                             *
   * ------------------------------------------------------------------ */

  _t(key) {
    const lang = (this._hass?.locale?.language || this._hass?.language || "en").slice(0, 2);
    return (I18N[lang] || I18N.en)[key];
  }

  _ids(i) {
    const p = this._config.prefix;
    return {
      time: `time.${p}_program_${i}_time`,
      power: `number.${p}_program_${i}_power`,
      soc: `number.${p}_program_${i}_soc`,
      charging: `select.${p}_program_${i}_charging`,
    };
  }

  _state(entityId) {
    return this._hass?.states?.[entityId];
  }

  _modeLabel(option) {
    const modes = this._t("modes");
    return modes[String(option).toLowerCase()] || option;
  }

  /* ------------------------------------------------------------------ *
   * DOM                                                                 *
   * ------------------------------------------------------------------ */

  _build() {
    const cfg = this._config;
    const cols = cfg.show_grid ? "44px repeat(4, 1fr)" : "repeat(4, 1fr)";
    this._rows = [];

    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        ha-card { padding: 6px 0 4px; overflow: hidden; }
        .head {
          display: flex; align-items: center; gap: 10px;
          padding: 4px 14px 8px;
        }
        .title {
          flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px;
          font-size: 15px; font-weight: 500; color: var(--primary-text-color);
        }
        .title ha-icon { --mdc-icon-size: 22px; color: var(--primary-color); }
        .title.off ha-icon { color: var(--disabled-text-color); }
        select.mode {
          font: inherit; font-size: 13px; font-weight: 500;
          color: var(--primary-color); background: transparent;
          border: 1px solid var(--divider-color); border-radius: 8px;
          padding: 5px 8px; max-width: 55%;
        }
        select.mode.off { color: var(--disabled-text-color); }
        select.mode:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 1px; }
        .table { display: flex; flex-direction: column; }
        .row {
          display: grid; grid-template-columns: ${cols}; align-items: center;
          min-height: 38px; padding: 0 8px 0 5px;
          border-left: 3px solid transparent;
          transition: background-color .2s;
        }
        .row + .row { border-top: 1px solid color-mix(in srgb, var(--divider-color) 60%, transparent); }
        .row.th {
          min-height: 22px; font-size: 11px; font-weight: 500;
          color: var(--secondary-text-color); text-align: center;
          border-top: 1px solid var(--divider-color);
        }
        .row.th + .row { border-top: 0; }
        .row.active {
          background: color-mix(in srgb, var(--primary-color) 14%, transparent);
          border-left-color: var(--primary-color);
        }
        .row.off:not(.th) { opacity: .5; }
        .row.bad:not(.th) { opacity: .45; }
        .end {
          text-align: center; font-size: 14px;
          color: var(--secondary-text-color); font-variant-numeric: tabular-nums;
        }
        input {
          width: 100%; box-sizing: border-box; min-width: 0;
          font: inherit; font-size: 14px; text-align: center;
          font-variant-numeric: tabular-nums;
          color: var(--primary-text-color); background: transparent;
          border: 0; border-bottom: 2px solid transparent; border-radius: 6px;
          padding: 7px 2px; -moz-appearance: textfield;
        }
        input::-webkit-outer-spin-button,
        input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        input[type="time"]::-webkit-calendar-picker-indicator { display: none; }
        input:hover { background: var(--secondary-background-color); }
        input:focus { outline: none; background: var(--secondary-background-color); border-bottom-color: var(--primary-color); }
        input:disabled { pointer-events: none; }
        input.err { border-bottom-color: var(--error-color); }
        @media (prefers-reduced-motion: no-preference) {
          input.saved { animation: tou-saved .9s ease-out; }
          @keyframes tou-saved {
            from { background: color-mix(in srgb, var(--success-color, #43a047) 35%, transparent); }
            to   { background: transparent; }
          }
        }
        button.check {
          all: unset; cursor: pointer; display: flex; justify-content: center; align-items: center;
          height: 34px; border-radius: 8px; color: var(--secondary-text-color);
        }
        button.check[aria-checked="true"] { color: var(--primary-color); }
        button.check:hover { background: var(--secondary-background-color); }
        button.check:focus-visible { outline: 2px solid var(--primary-color); }
        button.check ha-icon { --mdc-icon-size: 22px; }
        .warn { padding: 12px 16px; color: var(--error-color); font-size: 13px; }
      </style>
      <ha-card>
        ${
          cfg.show_mode || cfg.title !== undefined
            ? `<div class="head">
                 <div class="title" id="title"><ha-icon icon="mdi:clock-outline"></ha-icon><span id="titletext"></span></div>
                 ${cfg.show_mode ? `<select class="mode" id="mode" aria-label=""></select>` : ""}
               </div>`
            : ""
        }
        <div class="table" id="table"></div>
      </ha-card>`;

    const table = this.shadowRoot.getElementById("table");
    const th = document.createElement("div");
    th.className = "row th";
    th.id = "thead";
    table.appendChild(th);

    for (let n = 1; n <= cfg.programs; n++) {
      const ids = this._ids(n);
      const row = document.createElement("div");
      row.className = "row";
      row.innerHTML = `
        ${
          cfg.show_grid
            ? `<button class="check" role="checkbox" aria-checked="false" type="button"><ha-icon icon="mdi:checkbox-blank-outline"></ha-icon></button>`
            : ""
        }
        <input class="start" type="time" step="60" />
        <span class="end">–</span>
        <input class="power" type="number" inputmode="numeric" />
        <input class="soc" type="number" inputmode="numeric" />`;
      table.appendChild(row);

      const r = {
        n,
        ids,
        el: row,
        check: row.querySelector(".check"),
        start: row.querySelector(".start"),
        end: row.querySelector(".end"),
        power: row.querySelector(".power"),
        soc: row.querySelector(".soc"),
      };
      this._rows.push(r);

      if (r.check) r.check.addEventListener("click", () => this._toggleGrid(r));
      this._wireInput(r.start, ids.time, "time");
      this._wireInput(r.power, ids.power, "number");
      this._wireInput(r.soc, ids.soc, "number");
    }

    const mode = this.shadowRoot.getElementById("mode");
    if (mode) {
      mode.addEventListener("change", () => {
        this._hass.callService("select", "select_option", {
          entity_id: cfg.entity,
          option: mode.value,
        });
      });
    }

    this._built = true;
  }

  _wireInput(input, entityId, kind) {
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") input.blur();
      if (ev.key === "Escape") {
        input.dataset.cancel = "1";
        input.blur();
      }
    });
    input.addEventListener("change", () => this._commit(input, entityId, kind));
    input.addEventListener("blur", () => {
      if (input.dataset.cancel) {
        delete input.dataset.cancel;
        this._syncInput(input, this._state(entityId), kind, true);
      }
    });
  }

  _flash(input, ok) {
    input.classList.remove("saved", "err");
    // restart the animation
    void input.offsetWidth;
    input.classList.add(ok ? "saved" : "err");
    if (!ok) input.title = this._t("invalid");
    else input.removeAttribute("title");
  }

  _commit(input, entityId, kind) {
    if (input.dataset.cancel) return;
    const st = this._state(entityId);
    const raw = input.value;

    if (kind === "time") {
      if (TouEditorCard.toMinutes(raw) === null) {
        this._flash(input, false);
        this._syncInput(input, st, kind, true);
        return;
      }
      input._pending = { value: raw, at: Date.now() };
      this._hass.callService("time", "set_value", { entity_id: entityId, time: `${raw}:00` });
      this._flash(input, true);
      return;
    }

    const num = Number(raw);
    const min = st?.attributes?.min;
    const max = st?.attributes?.max;
    const bad =
      raw === "" ||
      !Number.isFinite(num) ||
      (min !== undefined && num < Number(min)) ||
      (max !== undefined && num > Number(max));
    if (bad) {
      this._flash(input, false);
      this._syncInput(input, st, kind, true);
      return;
    }
    input._pending = { value: String(num), at: Date.now() };
    this._hass.callService("number", "set_value", { entity_id: entityId, value: num });
    this._flash(input, true);
  }

  _toggleGrid(r) {
    const st = this._state(r.ids.charging);
    if (!st || BAD_STATES.includes(st.state)) return;
    const next = TouEditorCard.nextGridOption(st.state, this._config, st.attributes?.options);
    this._hass.callService("select", "select_option", {
      entity_id: r.ids.charging,
      option: next,
    });
  }

  /* ------------------------------------------------------------------ *
   * State -> DOM                                                        *
   * ------------------------------------------------------------------ */

  _syncInput(input, st, kind, force = false) {
    if (!st || BAD_STATES.includes(st.state)) {
      input.value = "";
      input.disabled = true;
      return;
    }
    input.disabled = false;

    if (kind === "number") {
      const a = st.attributes || {};
      if (a.min !== undefined) input.min = a.min;
      if (a.max !== undefined) input.max = a.max;
      if (a.step !== undefined) input.step = a.step;
    }

    const focused = this.shadowRoot.activeElement === input;
    if (focused && !force) return;

    const shown = kind === "time" ? String(st.state).slice(0, 5) : String(Number(st.state));
    const p = input._pending;
    if (p && !force) {
      if (p.value === shown || Date.now() - p.at > 8000) input._pending = null;
      else return; // wait for the device to confirm the new value
    } else if (force) {
      input._pending = null;
    }
    if (input.value !== shown) input.value = shown;
  }

  _update() {
    if (!this._hass || !this._config || !this._built) return;
    const cfg = this._config;

    // Header: title + mode selector
    const modeSt = this._state(cfg.entity);
    const modeOff = !modeSt || ["disabled", "unavailable", "unknown"].includes(String(modeSt.state).toLowerCase());
    const titleEl = this.shadowRoot.getElementById("titletext");
    if (titleEl) titleEl.textContent = cfg.title !== undefined ? cfg.title : this._t("title");
    const titleBox = this.shadowRoot.getElementById("title");
    if (titleBox) titleBox.classList.toggle("off", modeOff);

    const mode = this.shadowRoot.getElementById("mode");
    if (mode) {
      mode.setAttribute("aria-label", cfg.title !== undefined ? cfg.title : this._t("title"));
      if (!modeSt) {
        mode.innerHTML = `<option>${this._t("missing")}</option>`;
        mode.disabled = true;
      } else {
        mode.disabled = BAD_STATES.includes(modeSt.state);
        const options = modeSt.attributes?.options || [modeSt.state];
        const sig = options.join("|");
        if (mode._sig !== sig) {
          mode.innerHTML = options
            .map((o) => `<option value="${o}">${this._modeLabel(o)}</option>`)
            .join("");
          mode._sig = sig;
        }
        if (this.shadowRoot.activeElement !== mode) mode.value = modeSt.state;
        mode.classList.toggle("off", modeOff);
      }
    }

    // Table header
    const head = this.shadowRoot.getElementById("thead");
    if (head && head._lang !== this._t("start")) {
      head.innerHTML =
        (cfg.show_grid ? `<span>${this._t("grid")}</span>` : "") +
        `<span>${this._t("start")}</span><span>${this._t("end")}</span><span>${this._t("power")}</span><span>${this._t("soc")}</span>`;
      head._lang = this._t("start");
    }

    // Rows
    const startsStr = this._rows.map((r) => {
      const st = this._state(r.ids.time);
      return st && !BAD_STATES.includes(st.state) ? st.state : null;
    });
    const starts = startsStr.map((s) => TouEditorCard.toMinutes(s));
    const now = new Date();
    const active = TouEditorCard.activeIndex(starts, now.getHours() * 60 + now.getMinutes());

    this._rows.forEach((r, idx) => {
      const timeSt = this._state(r.ids.time);
      this._syncInput(r.start, timeSt, "time");
      this._syncInput(r.power, this._state(r.ids.power), "number");
      this._syncInput(r.soc, this._state(r.ids.soc), "number");

      const nextStr = startsStr[(idx + 1) % this._rows.length];
      r.end.textContent = nextStr ? String(nextStr).slice(0, 5) : "–";

      if (r.check) {
        const chSt = this._state(r.ids.charging);
        const bad = !chSt || BAD_STATES.includes(chSt.state);
        const on = !bad && TouEditorCard.gridIsOn(chSt.state, cfg);
        r.check.setAttribute("aria-checked", String(on));
        r.check.disabled = bad;
        r.check.setAttribute("aria-label", `${this._t("program")} ${r.n} · ${this._t("grid")}`);
        const icon = r.check.querySelector("ha-icon");
        const name = on ? "mdi:checkbox-marked" : "mdi:checkbox-blank-outline";
        if (icon && icon.getAttribute("icon") !== name) icon.setAttribute("icon", name);
      }

      r.start.setAttribute("aria-label", `${this._t("program")} ${r.n} · ${this._t("start")}`);
      r.power.setAttribute("aria-label", `${this._t("program")} ${r.n} · ${this._t("power")}`);
      r.soc.setAttribute("aria-label", `${this._t("program")} ${r.n} · ${this._t("soc")}`);

      r.el.classList.toggle("active", cfg.highlight_active && !modeOff && idx === active);
      r.el.classList.toggle("off", modeOff);
      r.el.classList.toggle("bad", !timeSt || BAD_STATES.includes(timeSt.state));
    });
  }
}

if (!customElements.get("tou-editor-card")) {
  customElements.define("tou-editor-card", TouEditorCard);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "tou-editor-card")) {
  window.customCards.push({
    type: "tou-editor-card",
    name: "TOU Editor Card",
    description: "Compact Time-of-Use table for solar inverters with in-place editing.",
    preview: false,
    documentationURL: "https://github.com/YOUR-USER/tou-editor-card",
  });
}

console.info(
  `%c TOU-EDITOR-CARD %c v${CARD_VERSION} `,
  "color:#fff;background:#03a9f4;font-weight:600;border-radius:3px 0 0 3px",
  "color:#03a9f4;background:#fff;border:1px solid #03a9f4;border-radius:0 3px 3px 0"
);
