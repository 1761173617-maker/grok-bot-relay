/**
 * dsh-tool-grok-bot 客户端模块：
 * - sidebar.panellist: 左侧导航栏「Grok Bot 中继」入口图标
 * - main: 嵌入统一新版面板（/grok-bot/ui?embed=dsh）
 * - settings.section: 设置页登录诊断、Agent 接入摘要与快捷打开面板
 */
window.__ModuleLoader__.load({
  id: "dsh-tool-grok-bot",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const react = require("react");
    const h = react.createElement;
    const { useState, useEffect, useCallback } = react;

    const PANEL_ID = "grok-bot";
    const STYLE_ID = "dsh-tool-grok-bot-styles";

    let layoutService = null;

    const CSS = `
.gb_embed_wrap{width:100%;height:100%;min-height:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1,transparent);overflow:hidden}
.gb_embed_frame{width:100%;height:100%;flex:1;min-height:0;border:0;display:block;background:transparent}
.gb_sec{display:flex;flex-direction:column;gap:12px;padding:0 24px 24px}
.gb_card{border:1px solid var(--dsw-alias-border-primary,rgba(128,128,128,.22));border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.04))}
.gb_card_head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.gb_mark{width:22px;height:22px;border-radius:6px;background:var(--dsw-alias-label-primary,#111113);color:var(--dsw-alias-bg-layer-1,#ffffff);display:inline-flex;align-items:center;justify-content:center;flex:none}
.gb_title{font-weight:600;font-size:13.5px}
.gb_pill{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;padding:2px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-primary,rgba(128,128,128,.25));opacity:.9}
.gb_dot{width:7px;height:7px;border-radius:50%;background:#71717a}
.gb_dot.ok{background:#16a34a}
.gb_dot.err{background:#dc2626}
.gb_meta_line{font-size:12.5px;opacity:.78;line-height:1.5}
.gb_actions{display:flex;align-items:center;gap:6px;margin-left:auto;flex-wrap:wrap}
.gb_btn{cursor:pointer;font:inherit;font-size:12px;height:28px;padding:0 10px;border-radius:7px;border:1px solid var(--dsw-alias-border-primary,rgba(128,128,128,.3));background:transparent;color:inherit;display:inline-flex;align-items:center;justify-content:center;white-space:nowrap}
.gb_btn:hover:not(:disabled){background:rgba(128,128,128,.12)}
.gb_btn:disabled{opacity:.48;cursor:default}
.gb_btn.primary{border-color:transparent;background:var(--dsw-alias-label-primary,#111113);color:var(--dsw-alias-bg-layer-1,#ffffff);font-weight:500;padding:0 12px}
.gb_btn.primary:hover:not(:disabled){opacity:.88}
`;

    function ensureStyles() {
      if (typeof document === "undefined") return;
      if (document.getElementById(STYLE_ID)) return;
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS;
      (document.head || document.documentElement).appendChild(style);
    }

    function GrokBotPanelIcon({ size }) {
      const s = size || 16;
      return h("svg", {
        width: s,
        height: s,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.9,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
        h("circle", { cx: 6.5, cy: 12, r: 2.8 }),
        h("circle", { cx: 17.5, cy: 12, r: 2.8 }),
        h("path", { d: "M9.3 12h5.4" }),
        h("path", { d: "M12 6.5c2 0 3.7.9 4.7 2.3" }),
        h("path", { d: "M12 17.5c-2 0-3.7-.9-4.7-2.3" }),
      );
    }

    function GrokBotWorkbench() {
      ensureStyles();
      return h("div", { className: "gb_embed_wrap" },
        h("iframe", {
          className: "gb_embed_frame",
          src: "/grok-bot/ui?embed=dsh",
          title: "Grok Bot 中继",
        }),
      );
    }

    function GrokBotSettingsSection() {
      ensureStyles();
      const [status, setStatus] = useState(null);
      const [scan, setScan] = useState(null);
      const [loading, setLoading] = useState(false);

      const refresh = useCallback(async () => {
        setLoading(true);
        try {
          const [sRes, aRes] = await Promise.all([
            fetch("/grok-bot/api/status").then((r) => r.json()),
            fetch("/grok-bot/api/agents").then((r) => r.json()).catch(() => null),
          ]);
          setStatus(sRes);
          setScan(aRes);
        } catch (err) {
          setStatus({ ok: false, reason: err.message || String(err) });
        } finally {
          setLoading(false);
        }
      }, []);

      useEffect(() => {
        refresh();
      }, [refresh]);

      const openTarget = (tabQuery) => {
        if (layoutService && typeof layoutService.selectPanel === "function" && !tabQuery) {
          try {
            layoutService.selectPanel(PANEL_ID);
            return;
          } catch {}
        }
        window.open("/grok-bot/ui" + (tabQuery || ""), "_blank", "noopener,noreferrer");
      };

      const dotClass = "gb_dot" + (status ? (status.ok ? " ok" : " err") : "");

      return h("div", { className: "gb_sec" },
        h("div", { className: "gb_card" },
          h("div", { className: "gb_card_head" },
            h("span", { className: "gb_mark", "aria-hidden": "true" }, h(GrokBotPanelIcon, { size: 13 })),
            h("span", { className: "gb_title" }, "Grok Bot 中继（Grok Bot Relay）"),
            h("span", { className: "gb_pill" },
              h("span", { className: dotClass }),
              h("span", null, status ? (status.ok ? "已连通" : "未连通") : "检查中"),
            ),
            h("div", { className: "gb_actions" },
              h("button", { type: "button", className: "gb_btn", disabled: loading, onClick: refresh }, "刷新"),
              h("button", { type: "button", className: "gb_btn", onClick: () => openTarget("?tab=agents") }, "接入管理"),
              h("button", { type: "button", className: "gb_btn primary", onClick: () => openTarget("") }, "打开工作台"),
            ),
          ),
          status ? h("div", { className: "gb_meta_line" },
            status.ok
              ? `登录来源：${status.authSource || "本机"} · 共 ${status.bots} 个会话（含 ${status.teams} 个团队房间）`
              : `状态：${status.reason || "未读取到本机 Grok Bot 登录"}`,
          ) : null,
          scan && scan.summary ? h("div", { className: "gb_meta_line" },
            `本机 Agent：已检测到 ${scan.summary.installed} 个，支持一键接入 ${scan.summary.autoSupported} 个，当前已接入 ${scan.summary.connected} 个。`,
          ) : null,
        ),
      );
    }

    function registerWithEffect(ctx, fn) {
      if (typeof ctx.effect === "function") ctx.effect(fn);
      else fn();
    }

    function apply(ctx) {
      if (typeof ctx.inject === "function") {
        try {
          ctx.inject(["layout"], (host) => {
            layoutService = typeof host.get === "function" ? host.get("layout") : host.layout;
          });
        } catch {}
      }

      registerWithEffect(ctx, () => ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
        name: "sidebar.panellist",
        id: PANEL_ID,
        order: 20,
        label: "Grok Bot 中继",
      }, GrokBotPanelIcon)));

      registerWithEffect(ctx, () => ctx.slots.inject("main", () => ctx.slots.register({
        name: "main",
        key: PANEL_ID,
      }, GrokBotWorkbench)));

      registerWithEffect(ctx, () => ctx.slots.inject("settings.section", () => ctx.slots.register({
        name: "settings.section",
        id: PANEL_ID,
        order: 45,
        label: "Grok Bot 中继",
      }, GrokBotSettingsSection)));
    }

    exports.name = "dsh-tool-grok-bot";
    exports.inject = ["slots"];
    exports.apply = apply;
    return module.exports;
  },
});
