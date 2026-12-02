/**
 * dsh-tool-grok-bot 客户端模块：
 * - sidebar.panellist: 左侧导航栏「Grok Bot」入口图标
 * - main: 全页 Grok Bot 列表、会话与本机 Agent 接入管理工作台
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
    const { useState, useEffect, useCallback, useRef } = react;

    const PANEL_ID = "grok-bot";
    const STYLE_ID = "dsh-tool-grok-bot-styles";

    let layoutService = null;

    const CSS = `
.gb_shell{display:flex;flex-direction:column;width:100%;height:100%;min-height:0;background:var(--dsw-alias-bg-layer-1,inherit);color:var(--dsw-alias-label-primary,inherit);font-size:13.5px}
.gb_topbar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 16px;border-bottom:1px solid var(--dsw-alias-border-primary,rgba(128,128,128,.22));background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.04));flex:none}
.gb_wrap{display:flex;flex:1;min-height:0;width:100%}
.gb_side{width:280px;flex:0 0 280px;border-right:1px solid var(--dsw-alias-border-primary,rgba(128,128,128,.22));display:flex;flex-direction:column;min-width:0;min-height:0;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.04))}
.gb_side_title{font-weight:600;font-size:15px;display:flex;align-items:center;gap:8px}
.gb_dot{width:8px;height:8px;border-radius:50%;background:#888}
.gb_dot.ok{background:#16a34a}
.gb_dot.err{background:#dc2626}
.gb_controls{padding:10px 12px;display:flex;flex-direction:column;gap:8px;border-bottom:1px solid var(--dsw-alias-border-primary,rgba(128,128,128,.2))}
.gb_input{width:100%;box-sizing:border-box;padding:7px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-primary,rgba(128,128,128,.32));background:var(--dsw-alias-bg-layer-1,transparent);color:inherit;font:inherit;font-size:12.5px;outline:none}
.gb_input:focus{border-color:#2563eb}
.gb_tabs{display:flex;gap:4px;background:rgba(128,128,128,.12);padding:2px;border-radius:8px}
.gb_tab{flex:1;border:0;background:transparent;color:inherit;opacity:.72;font:inherit;font-size:12px;padding:4px 10px;border-radius:6px;cursor:pointer;white-space:nowrap}
.gb_tab.active{background:var(--dsw-alias-bg-layer-1,#fff);color:inherit;opacity:1;font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,.08)}
.gb_list{flex:1;min-height:0;overflow-y:auto;padding:8px;display:flex;flex-direction:column;gap:4px}
.gb_bot_btn{display:flex;align-items:flex-start;gap:10px;width:100%;text-align:left;padding:9px 10px;border:1px solid transparent;border-radius:10px;background:transparent;color:inherit;cursor:pointer;font:inherit}
.gb_bot_btn:hover{background:rgba(128,128,128,.1)}
.gb_bot_btn.active{background:rgba(37,99,235,.12);border-color:rgba(37,99,235,.55)}
.gb_avatar{width:32px;height:32px;border-radius:9px;display:inline-flex;align-items:center;justify-content:center;font-weight:600;font-size:13px;color:#fff;flex:none}
.gb_bot_meta{flex:1;min-width:0}
.gb_bot_row{display:flex;align-items:center;gap:6px}
.gb_bot_name{font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gb_badge{font-size:10.5px;padding:1px 6px;border-radius:999px;border:1px solid rgba(128,128,128,.35);opacity:.88;flex:none;white-space:nowrap}
.gb_badge.team{color:#2563eb;border-color:rgba(37,99,235,.4);background:rgba(37,99,235,.08)}
.gb_badge.ok{color:#16a34a;border-color:rgba(22,163,74,.45);background:rgba(22,163,74,.1)}
.gb_badge.warn{color:#d97706;border-color:rgba(217,119,6,.45);background:rgba(217,119,6,.1)}
.gb_bot_desc{margin-top:2px;font-size:11.5px;opacity:.68;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gb_main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column}
.gb_chat_head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 18px;border-bottom:1px solid var(--dsw-alias-border-primary,rgba(128,128,128,.2))}
.gb_msgs{flex:1;min-height:0;overflow-y:auto;padding:16px 20px;display:flex;flex-direction:column;gap:12px}
.gb_msg{display:flex;flex-direction:column;max-width:84%;gap:4px}
.gb_msg.user{align-self:flex-end;align-items:flex-end}
.gb_msg.bot{align-self:flex-start;align-items:flex-start}
.gb_msg_who{font-size:11px;opacity:.6}
.gb_bubble{padding:10px 14px;border-radius:14px;white-space:pre-wrap;word-break:break-word;line-height:1.55}
.gb_msg.user .gb_bubble{background:#2563eb;color:#fff;border-bottom-right-radius:4px}
.gb_msg.bot .gb_bubble{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12));border:1px solid var(--dsw-alias-border-primary,rgba(128,128,128,.2));border-bottom-left-radius:4px}
.gb_wait{margin:0 18px 8px;padding:8px 12px;border-radius:10px;background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.45);font-size:12px;display:flex;align-items:center;justify-content:space-between;gap:8px}
.gb_composer{padding:12px 18px 14px;border-top:1px solid var(--dsw-alias-border-primary,rgba(128,128,128,.2));display:flex;flex-direction:column;gap:8px}
.gb_composer_row{display:flex;gap:8px;align-items:flex-end}
.gb_textarea{flex:1;min-height:44px;max-height:150px;resize:vertical;padding:8px 11px;border-radius:10px;border:1px solid var(--dsw-alias-border-primary,rgba(128,128,128,.35));background:transparent;color:inherit;font:inherit;line-height:1.45;outline:none}
.gb_textarea:focus{border-color:#2563eb}
.gb_btn{cursor:pointer;font:inherit;font-size:12px;padding:5px 11px;border-radius:8px;border:1px solid rgba(128,128,128,.38);background:transparent;color:inherit}
.gb_btn:hover{background:rgba(128,128,128,.12)}
.gb_btn:disabled{opacity:.48;cursor:default}
.gb_btn.primary{border-color:transparent;background:#2563eb;color:#fff;font-weight:500;padding:7px 14px}
.gb_btn.primary:hover{background:#1d4ed8}
.gb_err{margin:12px 18px 0;padding:9px 12px;border-radius:10px;border:1px solid rgba(220,38,38,.55);color:#dc2626;font-size:12.5px}
.gb_notice{padding:9px 12px;border-radius:10px;border:1px solid rgba(37,99,235,.45);background:rgba(37,99,235,.1);font-size:12.5px}
.gb_empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;opacity:.68;padding:24px;text-align:center}
.gb_sec{display:flex;flex-direction:column;gap:14px;padding:0 24px 24px}
.gb_card{border:1px solid rgba(128,128,128,.28);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:10px}
.gb_mem_list{flex:1;min-height:0;overflow-y:auto;padding:16px 20px;display:flex;flex-direction:column;gap:10px}
.gb_ag_wrap{flex:1;min-height:0;overflow-y:auto;padding:18px 20px;display:flex;flex-direction:column;gap:14px}
.gb_ag_stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.gb_ag_grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:12px}
.gb_ag_card{border:1px solid rgba(128,128,128,.28);border-radius:12px;padding:13px 15px;display:flex;flex-direction:column;gap:8px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.04))}
.gb_ag_card.connected{border-color:#2563eb}
.gb_ag_card.dim{opacity:.68}
.gb_switch{position:relative;display:inline-block;width:42px;height:24px;flex:none}
.gb_switch input{opacity:0;width:0;height:0;position:absolute}
.gb_slider{position:absolute;inset:0;border-radius:999px;background:rgba(128,128,128,.25);border:1px solid rgba(128,128,128,.4);cursor:pointer;transition:background .15s}
.gb_slider::before{content:"";position:absolute;width:18px;height:18px;left:2px;top:2px;border-radius:50%;background:#fff;transition:transform .15s}
.gb_switch input:checked + .gb_slider{background:#2563eb;border-color:#2563eb}
.gb_switch input:checked + .gb_slider::before{transform:translateX(18px)}
.gb_switch input:disabled + .gb_slider{opacity:.4;cursor:not-allowed}
.gb_hint{padding:7px 9px;border-radius:8px;border:1px dashed rgba(128,128,128,.4);font-size:11.5px;white-space:pre-wrap;word-break:break-all;opacity:.85}
`;

    function ensureStyles() {
      if (typeof document === "undefined") return;
      if (document.getElementById(STYLE_ID)) return;
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS;
      (document.head || document.documentElement).appendChild(style);
    }

    function avatarColor(bot) {
      const palette = ["#2563eb", "#7c3aed", "#059669", "#d97706", "#db2777", "#0891b2"];
      if (bot && bot.avatarColor && /^#[0-9a-fA-F]{3,8}$/.test(bot.avatarColor)) return bot.avatarColor;
      const seed = String((bot && (bot.name || bot.id)) || "G");
      let hash = 0;
      for (let i = 0; i < seed.length; i++) hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
      return palette[Math.abs(hash) % palette.length];
    }

    async function rpcCall(tool, args) {
      const res = await fetch("/grok-bot/api/rpc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tool, args: args || {} }),
      });
      const doc = await res.json();
      if (!res.ok || !doc || doc.ok === false) {
        throw new Error((doc && (doc.error || doc.message)) || ("HTTP " + res.status));
      }
      return doc.result;
    }

    function GrokBotPanelIcon({ size }) {
      const s = size || 16;
      return h("svg", {
        width: s,
        height: s,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
        h("rect", { x: 4, y: 6, width: 16, height: 12, rx: 4 }),
        h("circle", { cx: 9.5, cy: 12, r: 1.4, fill: "currentColor", stroke: "none" }),
        h("circle", { cx: 14.5, cy: 12, r: 1.4, fill: "currentColor", stroke: "none" }),
        h("path", { d: "M12 3v3" }),
      );
    }

    function GrokBotWorkbench() {
      ensureStyles();
      const [workspace, setWorkspace] = useState("bots");
      const [bots, setBots] = useState([]);
      const [authOk, setAuthOk] = useState(null);
      const [filter, setFilter] = useState("all");
      const [query, setQuery] = useState("");
      const [selectedId, setSelectedId] = useState("");
      const [messages, setMessages] = useState([]);
      const [tab, setTab] = useState("chat");
      const [sendMode, setSendMode] = useState("ask");
      const [draft, setDraft] = useState("");
      const [sending, setSending] = useState(false);
      const [loadingBots, setLoadingBots] = useState(false);
      const [loadingChat, setLoadingChat] = useState(false);
      const [activeWait, setActiveWait] = useState(null);
      const [error, setError] = useState("");
      const [memories, setMemories] = useState([]);
      const [memQuery, setMemQuery] = useState("");
      const [memDraft, setMemDraft] = useState("");
      const [memScope, setMemScope] = useState("user");
      const [memTier, setMemTier] = useState("log");
      const [agentsScan, setAgentsScan] = useState(null);
      const [showAllAgents, setShowAllAgents] = useState(false);
      const [agentsBusy, setAgentsBusy] = useState(false);
      const [agentsNotice, setAgentsNotice] = useState("");
      const msgsEndRef = useRef(null);

      const loadSession = useCallback(async (botId) => {
        if (!botId) return;
        setLoadingChat(true);
        try {
          const doc = await rpcCall("grok_bot_session_messages", { bot: botId, limit: 50 });
          setMessages(Array.isArray(doc.messages) ? doc.messages : []);
          setError("");
        } catch (err) {
          setError(err.message || String(err));
        } finally {
          setLoadingChat(false);
        }
      }, []);

      const loadBots = useCallback(async () => {
        setLoadingBots(true);
        setError("");
        try {
          const doc = await rpcCall("grok_bot_panel", {});
          if (doc && doc.ok === false) {
            setAuthOk(false);
            setBots([]);
            setError(doc.reason || "未读取到本机 Grok Bot 登录");
            return;
          }
          setAuthOk(true);
          const list = Array.isArray(doc.bots) ? doc.bots : [];
          setBots(list);
          if (doc.selectedBot && doc.selectedBot.id && !selectedId) {
            setSelectedId(doc.selectedBot.id);
            setMessages(Array.isArray(doc.messages) ? doc.messages : []);
          } else if (selectedId) {
            await loadSession(selectedId);
          } else if (list[0]) {
            setSelectedId(list[0].id);
            await loadSession(list[0].id);
          }
        } catch (err) {
          setAuthOk(false);
          setError(err.message || String(err));
        } finally {
          setLoadingBots(false);
        }
      }, [selectedId, loadSession]);

      const loadAgents = useCallback(async () => {
        setAgentsBusy(true);
        try {
          const scan = await rpcCall("grok_bot_agents_scan", {});
          setAgentsScan(scan);
        } catch (err) {
          setAgentsNotice("扫描失败：" + (err.message || String(err)));
        } finally {
          setAgentsBusy(false);
        }
      }, []);

      const handleToggleAgent = async (agentId, enabled) => {
        setAgentsBusy(true);
        setAgentsNotice("");
        try {
          const res = await rpcCall("grok_bot_agent_toggle", { agent: agentId, enabled });
          if (res.scan) setAgentsScan(res.scan);
          else await loadAgents();
          if (agentId === "all") {
            const okCount = (res.results || []).filter((r) => r.ok).length;
            setAgentsNotice((enabled ? "已批量接入 " : "已批量断开 ") + okCount + " 个 Agent，重启对应工具会话生效。");
          } else {
            const name = (res.agent && res.agent.name) || agentId;
            setAgentsNotice(name + (enabled ? " 已接入" : " 已断开") + (res.restartHint ? "（" + res.restartHint + "）" : ""));
          }
        } catch (err) {
          setAgentsNotice("操作失败：" + (err.message || String(err)));
          await loadAgents();
        } finally {
          setAgentsBusy(false);
        }
      };

      useEffect(() => {
        loadBots();
        loadAgents();
      }, []);

      useEffect(() => {
        if (msgsEndRef.current) {
          msgsEndRef.current.scrollIntoView({ behavior: "smooth" });
        }
      }, [messages, activeWait]);

      useEffect(() => {
        if (!activeWait || !activeWait.waitId) return undefined;
        let cancelled = false;
        const timer = setTimeout(async () => {
          try {
            const job = await rpcCall("grok_bot_wait", { waitId: activeWait.waitId });
            if (cancelled) return;
            if (job.status === "pending") {
              setActiveWait({
                waitId: activeWait.waitId,
                botId: activeWait.botId,
                note: job.replies && job.replies.length
                  ? ("已收到 " + job.replies.length + " 条片段，仍在等待完成…")
                  : (job.note || "后台正在等待回复…"),
                replies: job.replies || [],
                onDone: activeWait.onDone,
              });
              return;
            }
            const doneCb = activeWait.onDone;
            const botId = activeWait.botId;
            setActiveWait(null);
            if (job.status === "error") setError(job.error || "回复失败");
            else if (typeof doneCb === "function") doneCb(job);
            await loadSession(botId);
          } catch (err) {
            if (!cancelled) {
              setActiveWait(null);
              setError(err.message || String(err));
            }
          }
        }, 1800);
        return () => {
          cancelled = true;
          clearTimeout(timer);
        };
      }, [activeWait, loadSession]);

      const selectedBot = bots.find((b) => b.id === selectedId) || null;
      const visibleBots = bots.filter((b) => {
        if (filter !== "all" && b.kind !== filter) return false;
        const q = query.trim().toLowerCase();
        if (!q) return true;
        return (b.name || "").toLowerCase().includes(q)
          || (b.description || "").toLowerCase().includes(q)
          || (b.id || "").toLowerCase().includes(q);
      });

      const handleSelect = (bot) => {
        setSelectedId(bot.id);
        setMemories([]);
        setError("");
        if (bot.kind === "team" && tab === "memory") setTab("chat");
        loadSession(bot.id);
      };

      const handleSend = async () => {
        const text = draft.trim();
        if (!selectedBot || !text || sending) return;
        setSending(true);
        setError("");
        try {
          const tool = sendMode === "computer" ? "grok_bot_computer" : "grok_bot_ask";
          const args = sendMode === "computer"
            ? { bot: selectedBot.id, task: text }
            : { bot: selectedBot.id, text };
          const job = await rpcCall(tool, args);
          setDraft("");
          setMessages((prev) => prev.concat([{ seq: Date.now(), role: "user", text, timestampMs: Date.now() }]));
          setActiveWait({
            waitId: job.waitId,
            botId: selectedBot.id,
            note: job.note || "已发送，正在等待回复…",
            replies: [],
          });
        } catch (err) {
          setError(err.message || String(err));
        } finally {
          setSending(false);
        }
      };

      const handleLoadMemories = async () => {
        if (!selectedBot) return;
        setError("");
        try {
          const res = await rpcCall("grok_bot_memory_list", { bot: selectedBot.id });
          if (res.waitId) {
            setActiveWait({
              waitId: res.waitId,
              botId: selectedBot.id,
              note: "正在导出云端记忆…",
              replies: [],
              onDone: (job) => setMemories(job.memories || []),
            });
          } else {
            setMemories(res.memories || []);
          }
        } catch (err) {
          setError(err.message || String(err));
        }
      };

      const handleRecallMemories = async () => {
        const q = memQuery.trim();
        if (!selectedBot || !q) return;
        setError("");
        try {
          const res = await rpcCall("grok_bot_memory_recall", { bot: selectedBot.id, query: q });
          if (res.waitId) {
            setActiveWait({
              waitId: res.waitId,
              botId: selectedBot.id,
              note: "正在回忆相关记忆…",
              replies: [],
              onDone: (job) => setMemories(job.memories || []),
            });
          }
        } catch (err) {
          setError(err.message || String(err));
        }
      };

      const handleWriteMemory = async () => {
        const text = memDraft.trim();
        if (!selectedBot || !text) return;
        setError("");
        try {
          const res = await rpcCall("grok_bot_memory_write", {
            bot: selectedBot.id,
            text,
            scope: memScope,
            tier: memTier,
          });
          setMemDraft("");
          if (res.waitId) {
            setActiveWait({
              waitId: res.waitId,
              botId: selectedBot.id,
              note: "正在写入云端记忆…",
              replies: [],
              onDone: () => { handleLoadMemories(); },
            });
          }
        } catch (err) {
          setError(err.message || String(err));
        }
      };

      const handleForgetMemory = async (text) => {
        if (!selectedBot || !text) return;
        setError("");
        try {
          const res = await rpcCall("grok_bot_memory_forget", { bot: selectedBot.id, text });
          if (res.waitId) {
            setActiveWait({
              waitId: res.waitId,
              botId: selectedBot.id,
              note: "正在请求忘掉记忆…",
              replies: [],
              onDone: () => { handleLoadMemories(); },
            });
          }
        } catch (err) {
          setError(err.message || String(err));
        }
      };

      const visibleAgents = agentsScan
        ? (showAllAgents ? agentsScan.agents : agentsScan.agents.filter((a) => a.installed))
        : [];

      return h("div", { className: "gb_shell" },
        h("div", { className: "gb_topbar" },
          h("div", { className: "gb_side_title" },
            h("span", { className: "gb_dot " + (authOk === true ? "ok" : authOk === false ? "err" : "") }),
            h("span", null, "Grok Bot"),
          ),
          h("div", { className: "gb_tabs" },
            h("button", {
              type: "button",
              className: "gb_tab" + (workspace === "bots" ? " active" : ""),
              onClick: () => setWorkspace("bots"),
            }, "Bot 会话"),
            h("button", {
              type: "button",
              className: "gb_tab" + (workspace === "agents" ? " active" : ""),
              onClick: () => { setWorkspace("agents"); loadAgents(); },
            }, agentsScan ? `接入管理 (${agentsScan.summary.connected}/${agentsScan.summary.installed})` : "接入管理"),
          ),
          h("button", {
            className: "gb_btn",
            type: "button",
            disabled: workspace === "bots" ? loadingBots : agentsBusy,
            onClick: workspace === "bots" ? loadBots : loadAgents,
          }, "刷新"),
        ),
        workspace === "agents"
          ? h("div", { className: "gb_ag_wrap" },
            agentsScan ? h("div", { className: "gb_ag_stats" },
              h("div", { className: "gb_card" }, h("span", { style: { fontSize: 11.5, opacity: 0.7 } }, "本机已检测"), h("strong", { style: { fontSize: 18 } }, `${agentsScan.summary.installed} / ${agentsScan.summary.total}`)),
              h("div", { className: "gb_card" }, h("span", { style: { fontSize: 11.5, opacity: 0.7 } }, "支持一键接入"), h("strong", { style: { fontSize: 18 } }, String(agentsScan.summary.autoSupported))),
              h("div", { className: "gb_card" }, h("span", { style: { fontSize: 11.5, opacity: 0.7 } }, "当前已接入"), h("strong", { style: { fontSize: 18 } }, String(agentsScan.summary.connected))),
              h("div", { className: "gb_card" }, h("span", { style: { fontSize: 11.5, opacity: 0.7 } }, "Grok Bot 登录"), h("strong", { style: { fontSize: 16 } }, agentsScan.auth?.ok ? `已就绪 (${agentsScan.auth.source})` : "未就绪")),
            ) : null,
            agentsNotice ? h("div", { className: "gb_notice" }, agentsNotice) : null,
            h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 } },
              h("div", { style: { display: "flex", gap: 8 } },
                h("button", { type: "button", className: "gb_btn", disabled: agentsBusy, onClick: loadAgents }, "重新扫描"),
                h("button", { type: "button", className: "gb_btn primary", disabled: agentsBusy, onClick: () => handleToggleAgent("all", true) }, "一键全部接入"),
                h("button", { type: "button", className: "gb_btn", disabled: agentsBusy, onClick: () => handleToggleAgent("all", false) }, "全部断开"),
              ),
              h("label", { style: { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" } },
                h("input", { type: "checkbox", checked: showAllAgents, onChange: (e) => setShowAllAgents(e.target.checked) }),
                h("span", null, "显示未安装工具"),
              ),
            ),
            h("div", { className: "gb_ag_grid" },
              visibleAgents.map((ag) => h("div", {
                key: ag.id,
                className: "gb_ag_card" + (ag.connected ? " connected" : "") + (ag.installed ? "" : " dim"),
              },
                h("div", { style: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 } },
                  h("div", { style: { display: "flex", flexDirection: "column", gap: 5, minWidth: 0 } },
                    h("div", { style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" } },
                      h("strong", null, ag.name),
                      h("span", { className: "gb_badge" }, ag.category === "ide" ? "IDE" : ag.category === "desktop" ? "桌面端" : "CLI"),
                    ),
                    h("div", { style: { display: "flex", gap: 5, flexWrap: "wrap" } },
                      h("span", { className: "gb_badge" + (ag.installed ? " ok" : "") }, ag.installed ? "已安装" : "未检测到"),
                      h("span", { className: "gb_badge" + (ag.supportStatus === "auto" ? " team" : ag.supportStatus === "manual" ? " warn" : "") }, ag.supportStatus === "auto" ? "支持一键接入" : ag.supportStatus === "manual" ? "支持手动接入" : "暂不支持自动"),
                      h("span", { className: "gb_badge" + (ag.connectionState === "connected" ? " ok" : ag.connectionState === "partial" ? " warn" : "") }, ag.connectionState === "connected" ? "已接入" : ag.connectionState === "partial" ? "部分接入" : ag.connectionState === "unsupported" ? "仅 CLI 配合" : ag.installed ? "未接入" : "未安装"),
                    ),
                  ),
                  h("label", { className: "gb_switch" },
                    h("input", {
                      type: "checkbox",
                      checked: Boolean(ag.connected),
                      disabled: agentsBusy || !ag.installed || !ag.canToggle,
                      onChange: (e) => handleToggleAgent(ag.id, e.target.checked),
                    }),
                    h("span", { className: "gb_slider" }),
                  ),
                ),
                h("div", { style: { fontSize: 12, opacity: 0.78 } }, "状态：" + ag.statusDetail),
                h("div", { style: { fontSize: 12, opacity: 0.78 } }, "前端：" + ag.frontendCapability),
                ag.configPath ? h("div", { style: { fontSize: 11, opacity: 0.6, wordBreak: "break-all" } }, ag.configPath) : null,
                Array.isArray(ag.linkedProviders) && ag.linkedProviders.length
                  ? h("div", { style: { display: "flex", gap: 4, flexWrap: "wrap" } },
                    ag.linkedProviders.map((p) => h("span", { key: p.id, className: "gb_badge" + (p.connected ? " ok" : "") }, p.name + (p.connected ? " ✓" : " ✗"))),
                  )
                  : null,
                ag.manualHint ? h("div", { className: "gb_hint" }, ag.manualHint) : null,
              )),
            ),
          )
          : h("div", { className: "gb_wrap" },
            h("aside", { className: "gb_side" },
              h("div", { className: "gb_controls" },
                h("input", {
                  className: "gb_input",
                  type: "search",
                  placeholder: "搜索 Bot 名称或简介…",
                  value: query,
                  onChange: (e) => setQuery(e.target.value),
                }),
                h("div", { className: "gb_tabs" },
                  ["all", "bot", "team"].map((k) => h("button", {
                    key: k,
                    type: "button",
                    className: "gb_tab" + (filter === k ? " active" : ""),
                    onClick: () => setFilter(k),
                  }, k === "all" ? "全部" : k === "bot" ? "Bot" : "团队")),
                ),
              ),
              h("div", { className: "gb_list" },
                visibleBots.length
                  ? visibleBots.map((bot) => h("button", {
                    key: bot.id,
                    type: "button",
                    className: "gb_bot_btn" + (bot.id === selectedId ? " active" : ""),
                    onClick: () => handleSelect(bot),
                  },
                    h("span", { className: "gb_avatar", style: { background: avatarColor(bot) } }, (bot.name || "G").slice(0, 1).toUpperCase()),
                    h("div", { className: "gb_bot_meta" },
                      h("div", { className: "gb_bot_row" },
                        h("span", { className: "gb_bot_name" }, bot.name),
                        h("span", { className: "gb_badge" + (bot.kind === "team" ? " team" : "") }, bot.kind === "team" ? "团队" : "Bot"),
                      ),
                      h("div", { className: "gb_bot_desc" }, bot.description || bot.shortId || bot.id),
                    ),
                  ))
                  : h("div", { className: "gb_empty" }, bots.length ? "没有匹配的 Bot" : "暂无可用 Bot"),
              ),
            ),
            h("section", { className: "gb_main" },
              error ? h("div", { className: "gb_err" }, error) : null,
              !selectedBot
                ? h("div", { className: "gb_empty" },
                  h("strong", null, "选择一个 Grok Bot 开始会话"),
                  h("span", null, "支持查看历史消息、发送聊天/云端电脑任务与管理云端记忆。"),
                )
                : h(react.Fragment, null,
                  h("header", { className: "gb_chat_head" },
                    h("div", { style: { display: "flex", alignItems: "center", gap: 10, minWidth: 0 } },
                      h("span", { className: "gb_avatar", style: { background: avatarColor(selectedBot) } }, (selectedBot.name || "G").slice(0, 1).toUpperCase()),
                      h("div", { style: { minWidth: 0 } },
                        h("div", { style: { display: "flex", alignItems: "center", gap: 6 } },
                          h("strong", null, selectedBot.name),
                          h("span", { className: "gb_badge" + (selectedBot.kind === "team" ? " team" : "") }, selectedBot.kind === "team" ? "团队房间" : "Grok Bot"),
                        ),
                        h("div", { style: { fontSize: 12, opacity: 0.68, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, selectedBot.description || selectedBot.id),
                      ),
                    ),
                    h("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
                      selectedBot.kind !== "team" ? h("div", { className: "gb_tabs" },
                        h("button", { type: "button", className: "gb_tab" + (tab === "chat" ? " active" : ""), onClick: () => setTab("chat") }, "对话"),
                        h("button", { type: "button", className: "gb_tab" + (tab === "memory" ? " active" : ""), onClick: () => setTab("memory") }, "记忆"),
                      ) : null,
                      h("button", { type: "button", className: "gb_btn", disabled: loadingChat, onClick: () => loadSession(selectedBot.id) }, loadingChat ? "加载中" : "刷新"),
                    ),
                  ),
                  tab === "chat"
                    ? h(react.Fragment, null,
                      h("div", { className: "gb_msgs" },
                        messages.length
                          ? messages.map((m, idx) => h("div", { key: m.id || idx, className: "gb_msg " + m.role },
                            h("div", { className: "gb_msg_who" }, m.role === "user" ? "我" : selectedBot.name),
                            h("div", { className: "gb_bubble" }, m.text),
                          ))
                          : h("div", { className: "gb_empty" }, "暂无历史消息，发一句话开始对话吧。"),
                        activeWait && activeWait.replies && activeWait.replies.length
                          ? activeWait.replies.map((replyText, idx) => h("div", { key: "w-" + idx, className: "gb_msg bot" },
                            h("div", { className: "gb_msg_who" }, selectedBot.name + "（接收中）"),
                            h("div", { className: "gb_bubble" }, replyText),
                          ))
                          : null,
                        h("div", { ref: msgsEndRef }),
                      ),
                      activeWait ? h("div", { className: "gb_wait" },
                        h("span", null, activeWait.note),
                      ) : null,
                      h("div", { className: "gb_composer" },
                        h("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
                          h("button", { type: "button", className: "gb_btn", style: sendMode === "ask" ? { borderColor: "#2563eb", color: "#2563eb" } : null, onClick: () => setSendMode("ask") }, "聊天消息"),
                          h("button", { type: "button", className: "gb_btn", style: sendMode === "computer" ? { borderColor: "#2563eb", color: "#2563eb" } : null, onClick: () => setSendMode("computer") }, "云端电脑任务"),
                          h("span", { style: { marginLeft: "auto", fontSize: 11.5, opacity: 0.6 } }, "Enter 发送 · Shift+Enter 换行"),
                        ),
                        h("div", { className: "gb_composer_row" },
                          h("textarea", {
                            className: "gb_textarea",
                            rows: 2,
                            value: draft,
                            placeholder: sendMode === "computer" ? "输入要 Bot 在云端电脑执行的任务…" : "向 Grok Bot 发一句话…",
                            onChange: (e) => setDraft(e.target.value),
                            onKeyDown: (e) => {
                              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) {
                                e.preventDefault();
                                handleSend();
                              }
                            },
                          }),
                          h("button", { type: "button", className: "gb_btn primary", disabled: sending || !draft.trim(), onClick: handleSend }, sending ? "发送中" : "发送"),
                        ),
                      ),
                    )
                    : h("div", { className: "gb_mem_list" },
                      h("div", { className: "gb_card" },
                        h("div", { style: { display: "flex", gap: 8, alignItems: "center" } },
                          h("strong", null, "云端记忆"),
                          h("button", { type: "button", className: "gb_btn", style: { marginLeft: "auto" }, onClick: handleLoadMemories }, "导出记忆"),
                        ),
                        h("div", { style: { display: "flex", gap: 8 } },
                          h("input", {
                            className: "gb_input",
                            placeholder: "按一句话回忆相关事实…",
                            value: memQuery,
                            onChange: (e) => setMemQuery(e.target.value),
                          }),
                          h("button", { type: "button", className: "gb_btn", onClick: handleRecallMemories }, "回忆"),
                        ),
                      ),
                      h("div", { className: "gb_card" },
                        h("strong", null, "写入新记忆"),
                        h("textarea", {
                          className: "gb_textarea",
                          rows: 2,
                          placeholder: "输入要写入的事实或指令原文…",
                          value: memDraft,
                          onChange: (e) => setMemDraft(e.target.value),
                        }),
                        h("div", { style: { display: "flex", gap: 8, alignItems: "center" } },
                          h("select", { className: "gb_btn", value: memScope, onChange: (e) => setMemScope(e.target.value) },
                            h("option", { value: "user" }, "账号共用 (user)"),
                            h("option", { value: "agent" }, "仅此 Bot (agent)"),
                          ),
                          h("select", { className: "gb_btn", value: memTier, onChange: (e) => setMemTier(e.target.value) },
                            h("option", { value: "log" }, "普通事实 (log)"),
                            h("option", { value: "profile" }, "指令 (profile)"),
                          ),
                          h("button", { type: "button", className: "gb_btn primary", style: { marginLeft: "auto", padding: "5px 12px" }, onClick: handleWriteMemory }, "写入"),
                        ),
                      ),
                      memories.map((item, idx) => h("div", { key: idx, className: "gb_card" },
                        h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, opacity: 0.7 } },
                          h("span", null, [item.scopeLabel || item.scope, item.tierLabel || item.tier, item.learnedAt].filter(Boolean).join(" · ") || "记忆"),
                          h("button", { type: "button", className: "gb_btn", onClick: () => handleForgetMemory(item.text) }, "忘掉"),
                        ),
                        h("div", { style: { whiteSpace: "pre-wrap" } }, item.text),
                      )),
                    ),
                ),
            ),
          ),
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

      return h("div", { className: "gb_sec" },
        h("div", { className: "gb_card" },
          h("div", { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } },
            h("strong", null, "Grok Bot 连接与接入"),
            h("span", { className: "gb_badge" }, status ? (status.ok ? "已连通" : "未连通") : "检查中"),
            h("button", { type: "button", className: "gb_btn", style: { marginLeft: "auto" }, disabled: loading, onClick: refresh }, "刷新"),
            h("button", { type: "button", className: "gb_btn", onClick: () => openTarget("?tab=agents") }, "接入管理"),
            h("button", { type: "button", className: "gb_btn primary", style: { padding: "5px 12px" }, onClick: () => openTarget("") }, "打开 Grok Bot 面板"),
          ),
          status ? h("div", { style: { fontSize: 12.5, opacity: 0.78 } },
            status.ok
              ? `登录来源：${status.authSource || "本机"} · 共 ${status.bots} 个会话（含 ${status.teams} 个团队房间）`
              : `状态：${status.reason || "未读取到本机 Grok Bot 登录"}`,
          ) : null,
          scan && scan.summary ? h("div", { style: { fontSize: 12.5, opacity: 0.78 } },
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
        label: "Grok Bot",
      }, GrokBotPanelIcon)));

      registerWithEffect(ctx, () => ctx.slots.inject("main", () => ctx.slots.register({
        name: "main",
        key: PANEL_ID,
      }, GrokBotWorkbench)));

      registerWithEffect(ctx, () => ctx.slots.inject("settings.section", () => ctx.slots.register({
        name: "settings.section",
        id: PANEL_ID,
        order: 45,
        label: "Grok Bot",
      }, GrokBotSettingsSection)));
    }

    exports.name = "dsh-tool-grok-bot";
    exports.inject = ["slots"];
    exports.apply = apply;
    return module.exports;
  },
});
