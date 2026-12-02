import { useEffect, useMemo, useState, useRef } from "react";
import LucideIcon from "./LucideIcon";
import { useLocation, useNavigate } from "react-router-dom";
import { Toast } from "antd-mobile";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "./lake-assistant.css";
import { deleteChatSession, fetchChatHistory, sceneChat, getUserToken } from "../api";

const createConversationId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const createConversation = () => {
  const now = Date.now();
  return {
    id: createConversationId(),
    title: "新对话",
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
};

const getConversationTitle = (text) => {
  const normalized = typeof text === "string" ? text.trim() : "";
  if (!normalized) return "新对话";
  return normalized.length > 18 ? `${normalized.slice(0, 18)}...` : normalized;
};

const formatHistoryTime = (timestamp) =>
  new Date(timestamp).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

const normalizeServerConversation = (session) => {
  const messages = Array.isArray(session?.messages)
    ? session.messages.map((item, index) => ({
        id: `${item?.id ?? `${session?.session_key || "session"}-${index}`}`,
        role: item?.role || "assistant",
        content: typeof item?.content === "string" ? item.content : String(item?.content ?? ""),
      }))
    : [];

  const createdAt = session?.created_at ? Date.parse(session.created_at) : Date.now();
  const updatedAt = session?.updated_at ? Date.parse(session.updated_at) : Date.now();

  return {
    id: session?.session_key || createConversationId(),
    title: typeof session?.title === "string" && session.title.trim() ? session.title : "新对话",
    messages,
    createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
  };
};

const getScenePromptPackByRoute = (pathname) => {
  const cleanedPath = typeof pathname === "string" ? pathname : "";

  if (cleanedPath.startsWith("/locations/")) {
    return {
      sceneLabel: "景点详情导览",
      capabilityHints: [
        "可引导用户使用[打卡页](/checkin)进行扫码与轨迹打卡。",
        "可引导用户在[旅行记录页](/scroll)沉淀图文与心得。",
      ],
      domainHints: [
        "优先讲清当前景点看点、建议停留时长和下一站衔接。",
        "建议融合泸沽湖自然景观与摩梭文化体验。",
      ],
      answerStyle: "先一句结论，再给 3 条可执行步骤，最后给 1 条跳转建议。",
      recommendedLinks: [
        "[打卡页](/checkin)",
        "[旅行记录页](/scroll)",
        "[首页-全域导览](/home?openPanel=global)",
      ],
    };
  }

  if (cleanedPath === "/checkin") {
    return {
      sceneLabel: "地图打卡助手",
      capabilityHints: [
        "可围绕扫码打卡、实时轨迹、定位补采给出操作步骤。",
        "可引导用户回到[首页-全域导览](/home?openPanel=global)补充景点选择。",
      ],
      domainHints: [
        "优先推荐可连续打卡的路线顺序与时段安排。",
        "提醒湖区天气变化与安全边界。",
      ],
      answerStyle: "给出打卡顺序、耗时预估和风险提醒。",
      recommendedLinks: [
        "[首页-全域导览](/home?openPanel=global)",
        "[泸沽湖专题页](/lugu-lake)",
      ],
    };
  }

  if (cleanedPath === "/scroll") {
    return {
      sceneLabel: "旅行记录助手",
      capabilityHints: [
        "可输出可直接使用的游记文案结构与标题建议。",
        "可引导回[景区一览](/home?openPanel=overview)补充背景信息。",
      ],
      domainHints: [
        "文案可突出高原湖景、日出日落、摩梭文化体验。",
        "鼓励按时间线组织“地点-体验-感受”。",
      ],
      answerStyle: "先给文案模板，再给可替换句式。",
      recommendedLinks: [
        "[景区一览](/home?openPanel=overview)",
        "[摩梭文化页](/mosuo-culture)",
      ],
    };
  }

  if (cleanedPath === "/me") {
    return {
      sceneLabel: "个人中心建议",
      capabilityHints: [
        "可帮助用户总结游玩偏好并给出下一次路线建议。",
        "可结合历史打卡和记录内容给出复盘建议。",
      ],
      domainHints: [
        "优先输出个性化而非通用模板。",
        "强调泸沽湖玩法可按文化深度与景观偏好分层。",
      ],
      answerStyle: "简明总结 + 个性化下一步建议。",
      recommendedLinks: [
        "[首页](/home)",
        "[文化导览](/home?openPanel=culture)",
      ],
    };
  }

  if (cleanedPath === "/guide") {
    return {
      sceneLabel: "智能导览规划",
      capabilityHints: [
        "可输出分时段路线（时间-地点-时长-理由）。",
        "可结合人群偏好给出 A/B 方案。",
      ],
      domainHints: [
        "覆盖泸沽湖景观主线与摩梭文化主线。",
        "优先给出半天/一天可执行行程。",
      ],
      answerStyle: "结构化行程表 + 一句总提醒。",
      recommendedLinks: [
        "[泸沽湖专题页](/lugu-lake)",
        "[摩梭文化页](/mosuo-culture)",
        "[打卡页](/checkin)",
      ],
    };
  }

  if (cleanedPath === "/lugu-lake") {
    return {
      sceneLabel: "泸沽湖专题导览",
      capabilityHints: [
        "可从景观、节奏、停留天数给出专题解读。",
        "可引导用户进入景点详情页继续深挖。",
      ],
      domainHints: [
        "强调高原湖泊景观与环湖慢游体验。",
        "结合季节与时段给出体验优先级。",
      ],
      answerStyle: "专题解读 + 线路建议。",
      recommendedLinks: [
        "[景区一览](/home?openPanel=overview)",
        "[首页-全域导览](/home?openPanel=global)",
      ],
    };
  }

  if (cleanedPath === "/mosuo-culture") {
    return {
      sceneLabel: "摩梭文化专题",
      capabilityHints: [
        "可解释母系文化、礼仪边界与参访方式。",
        "可引导用户组合文化体验与景观游览。",
      ],
      domainHints: [
        "强调尊重在地生活方式与参访礼仪。",
        "优先推荐具讲解价值的体验路径。",
      ],
      answerStyle: "文化解释 + 实践建议。",
      recommendedLinks: [
        "[文化导览](/home?openPanel=culture)",
        "[旅行记录页](/scroll)",
      ],
    };
  }

  return {
    sceneLabel: "首页全局导览",
    capabilityHints: [
      "可从首页四个模块（景区一览/文化导览/全域导览/生态导览）组织回答。",
      "可引导用户按目标快速跳转到对应模块。",
    ],
    domainHints: [
      "优先给泸沽湖入门路线，再给文化深度路线。",
      "建议兼顾拍照、人文、打卡三类诉求。",
    ],
    answerStyle: "先总览后分支，给主方案与备选方案。",
    recommendedLinks: [
      "[景区一览](/home?openPanel=overview)",
      "[文化导览](/home?openPanel=culture)",
      "[全域导览](/home?openPanel=global)",
      "[生态导览](/home?openPanel=eco)",
    ],
  };
};

// 根据路由返回对应的系统提示词
const getSystemPromptByRoute = (pathname) => {
  const pack = getScenePromptPackByRoute(pathname);
  const baseRules = [
    "你是泸沽湖智慧文旅平台内嵌 AI 助手，回答必须贴合当前页面场景。",
    "先给结论，再给 2-4 条可执行建议；建议优先映射到本软件页面。",
    "知识库信息不足时要明确说明，再给出通用方案，不要编造数据。",
    "涉及价格、时效、开放时间等可能变化的信息，补充“以现场和官方信息为准”。",
    "页面跳转建议请使用 Markdown 链接格式：[页面名](真实路径)。",
    `当前界面定位：${pack.sceneLabel}`,
    `回答风格：${pack.answerStyle}`,
    "软件能力提示：",
    ...pack.capabilityHints.map((item) => `- ${item}`),
    "泸沽湖知识重点：",
    ...pack.domainHints.map((item) => `- ${item}`),
    "优先推荐链接：",
    ...pack.recommendedLinks.map((item) => `- ${item}`),
  ].join("\n");

  return baseRules;
};

const getSceneMetaByRoute = (pathname) => {
  if (pathname.startsWith("/locations/")) {
    return {
      title: "景点讲解模式",
      tips: ["这个景点怎么玩更省时间？", "讲讲这里的人文故事", "帮我规划下一站"],
    };
  }
  if (pathname === "/scroll") {
    return {
      title: "旅行记录模式",
      tips: ["帮我整理今天的旅行文案", "推荐朋友圈文案风格", "回顾一下我的足迹亮点"],
    };
  }
  if (pathname === "/checkin") {
    return {
      title: "打卡助手模式",
      tips: ["附近适合打卡的点有哪些？", "现在打卡顺序怎么走更顺？", "帮我写一句打卡心情"],
    };
  }
  if (pathname === "/me") {
    return {
      title: "个人中心模式",
      tips: ["我适合什么旅行风格？", "帮我总结旅行偏好", "给我下次出行建议"],
    };
  }
  return {
    title: "智慧导览模式",
    tips: ["泸沽湖一日游怎么安排？", "哪些景点最值得先去？", "现在适合玩什么项目？"],
  };
};

const getSceneContextByRoute = (pathname) => {
  const cleanedPath = typeof pathname === "string" ? pathname : "";
  const pack = getScenePromptPackByRoute(cleanedPath);
  const scene = {
    pathname: cleanedPath,
    scene_type: "general",
    page_slug: null,
    location_ref: null,
    scene_label: pack.sceneLabel,
    capability_hints: pack.capabilityHints,
    domain_hints: pack.domainHints,
    recommended_links: pack.recommendedLinks,
    answer_style: pack.answerStyle,
  };

  if (cleanedPath.startsWith("/locations/")) {
    const locationRef = cleanedPath.split("/")[2] || "";
    return {
      ...scene,
      scene_type: "location-detail",
      location_ref: locationRef,
    };
  }

  if (cleanedPath === "/lugu-lake" || cleanedPath === "/mosuo-culture") {
    return {
      ...scene,
      scene_type: "page",
      page_slug: cleanedPath.slice(1),
    };
  }

  if (cleanedPath === "/checkin") {
    return { ...scene, scene_type: "checkin" };
  }

  if (cleanedPath === "/scroll") {
    return { ...scene, scene_type: "scroll" };
  }

  if (cleanedPath === "/home") {
    return { ...scene, scene_type: "home" };
  }

  if (cleanedPath === "/guide") {
    return { ...scene, scene_type: "guide" };
  }

  if (cleanedPath === "/me") {
    return { ...scene, scene_type: "profile" };
  }

  return scene;
};

const normalizeReferences = (references) => {
  if (!Array.isArray(references)) return [];
  const seen = new Set();

  return references
    .map((item) => {
      const title = typeof item?.title === "string" ? item.title.trim() : "";
      const path = typeof item?.path === "string" ? item.path.trim() : "";
      const sourceKey = typeof item?.source_key === "string" ? item.source_key.trim() : "";
      if (!path.startsWith("/")) return null;

      const dedupeKey = `${sourceKey || title}-${path}`;
      if (seen.has(dedupeKey)) return null;
      seen.add(dedupeKey);

      return {
        title: title || "参考页面",
        path,
      };
    })
    .filter(Boolean);
};

const appendReferencesToReply = (reply, references) => {
  const base = typeof reply === "string" && reply.trim() ? reply.trim() : "抱歉，未获得回复，请稍后重试。";
  if (!Array.isArray(references) || references.length === 0) return base;
  if (base.includes("参考链接：")) return base;

  const lines = references.map((item) => `- [${item.title}](${item.path})`);
  if (lines.length === 0) return base;
  return `${base}\n\n参考链接：\n${lines.join("\n")}`;
};

export default function LakeAssistant({ visible, onClose }) {
  const location = useLocation();
  const navigate = useNavigate();
  const dialogRef = useRef(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const historyLoaded = useRef(false);
  const initialConversationRef = useRef(null);
  if (!initialConversationRef.current) {
    initialConversationRef.current = createConversation();
  }
  const [conversations, setConversations] = useState(() => [initialConversationRef.current]);
  const [activeConversationId, setActiveConversationId] = useState(() => initialConversationRef.current.id);
  const [historyCollapsed, setHistoryCollapsed] = useState(true);
  const [input, setInput] = useState("");
  const [loadingConversationId, setLoadingConversationId] = useState(null);
  const messagesListRef = useRef(null);
  const sceneMeta = getSceneMetaByRoute(location.pathname);
  const loading = loadingConversationId !== null;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!visible) {
      if (dialog.open) dialog.close();
      return;
    }
    if (!dialog.open) dialog.showModal();
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () => {
      dialog.style.setProperty("--chat-height", viewport.height + "px");
      dialog.style.setProperty("--chat-top", viewport.offsetTop + "px");
    };
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
    };
  }, [visible]);

  const activeConversation = useMemo(
    () => conversations.find((item) => item.id === activeConversationId) || conversations[0] || null,
    [conversations, activeConversationId]
  );

  const messages = activeConversation?.messages || [];

  const historyItems = useMemo(() => {
    return conversations
      .filter((item) => item.messages.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((item) => {
        const latestMessage = [...item.messages].reverse().find((msg) => msg.role === "assistant" || msg.role === "user");
        return {
          id: item.id,
          title: item.title,
          preview: latestMessage?.content || "暂无内容",
          messageCount: item.messages.length,
          updatedAtLabel: formatHistoryTime(item.updatedAt),
        };
      });
  }, [conversations]);

  useEffect(() => {
    const list = messagesListRef.current;
    if (visible && list) list.scrollTop = list.scrollHeight;
  }, [messages, visible]);

  useEffect(() => {
    if (!visible || !getUserToken() || historyLoaded.current) return;
    const token = getUserToken();
    setHistoryBusy(true);
    let cancelled = false;
    const loadChatHistory = async () => {
      try {
        const result = await fetchChatHistory(token);
        const sessions = Array.isArray(result?.sessions) ? result.sessions : [];
        if (cancelled) return;
        historyLoaded.current = true;
        if (sessions.length === 0) {
          const nextConversation = createConversation();
          setConversations([nextConversation]);
          setActiveConversationId(nextConversation.id);
          return;
        }

        const normalized = sessions.map(normalizeServerConversation);
        setConversations(normalized);

        const stillExists = normalized.some((item) => item.id === activeConversationId);
        setActiveConversationId(stillExists ? activeConversationId : normalized[0].id);
      } catch (error) {
        if (!cancelled) Toast.show({ content: "历史对话暂时无法加载。你仍可发起新对话。" });
      } finally {
        if (!cancelled) setHistoryBusy(false);
      }
    };

    loadChatHistory();

    return () => {
      cancelled = true;
    };
  }, [visible]);

  const handleSend = async () => {
    const text = input.trim();
    if (!text || loading || historyBusy) return;
    historyLoaded.current = true;

    let targetConversationId = activeConversation?.id;
    if (!targetConversationId) {
      const nextConversation = createConversation();
      targetConversationId = nextConversation.id;
      setConversations((prev) => [nextConversation, ...prev]);
      setActiveConversationId(nextConversation.id);
    }

    const token = getUserToken();
    if (!token) {
      Toast.show({ content: "请先在“我的”页面登录游客账号" });
      return;
    }

    // 添加用户消息到对话记录
    const userMessageId = `${Date.now()}-user`;
    setConversations((prev) =>
      prev.map((conversation) => {
        if (conversation.id !== targetConversationId) return conversation;
        return {
          ...conversation,
          title: conversation.title === "新对话" ? getConversationTitle(text) : conversation.title,
          messages: [...conversation.messages, { id: userMessageId, role: "user", content: text }],
          updatedAt: Date.now(),
        };
      })
    );
    setInput("");
    setLoadingConversationId(targetConversationId);

    try {
      const systemPrompt = getSystemPromptByRoute(location.pathname);
      const sceneContext = getSceneContextByRoute(location.pathname);
      const result = await sceneChat(text, systemPrompt, token, sceneContext, targetConversationId);
      const normalizedReferences = normalizeReferences(result?.references);
      const normalizedReply = appendReferencesToReply(result?.reply, normalizedReferences);
      const resolvedSessionId = typeof result?.session_key === "string" && result.session_key.trim()
        ? result.session_key.trim()
        : targetConversationId;

      // 添加 AI 回复到对话记录
      const assistantMessageId = `${Date.now()}-assistant`;
      setConversations((prev) =>
        prev.map((conversation) => {
          if (conversation.id !== targetConversationId) return conversation;
          return {
            ...conversation,
            id: resolvedSessionId,
            messages: [
              ...conversation.messages,
              { id: assistantMessageId, role: "assistant", content: normalizedReply },
            ],
            updatedAt: Date.now(),
          };
        })
      );
      setActiveConversationId(current => current === targetConversationId ? resolvedSessionId : current);
    } catch (error) {
      const status = error?.response?.status;
      const detail = error?.response?.data?.detail;
      const isTimeout = error?.code === "ECONNABORTED";

      let content = "对话失败，请稍后再试";
      if (status === 401) {
        content = "登录已过期，请重新登录";
      } else if (isTimeout) {
        content = "AI 响应较慢，请稍后重试";
      } else if (typeof detail === "string" && detail.trim()) {
        content = detail;
      }

      Toast.show({ content });
      const fallbackMessageId = `${Date.now()}-assistant-error`;
      setConversations((prev) =>
        prev.map((conversation) => {
          if (conversation.id !== targetConversationId) return conversation;
          return {
            ...conversation,
            messages: [...conversation.messages, { id: fallbackMessageId, role: "assistant", content }],
            updatedAt: Date.now(),
          };
        })
      );
    } finally {
      setLoadingConversationId((prev) => (prev === targetConversationId ? null : prev));
    }
  };

  const handleCreateConversation = () => {
    const nextConversation = createConversation();
    setConversations((prev) => [nextConversation, ...prev]);
    setActiveConversationId(nextConversation.id);
    setInput("");
  };

  const handleClearHistory = () => {
    if (!activeConversation || activeConversation.messages.length === 0) {
      Toast.show({ content: "当前会话暂无历史可清除" });
      return;
    }

    setConfirmDelete(false);
    const remove = async () => {
        const token = getUserToken();
        if (!token) {
          Toast.show({ content: "请先在“我的”页面登录游客账号" });
          return;
        }
        try {
          await deleteChatSession(activeConversation.id, token);
        } catch (error) {
          Toast.show({ content: error?.response?.data?.detail || "删除失败，请稍后重试" });
          return;
        }

        const remainingConversations = conversations.filter((item) => item.id !== activeConversation.id);
        const nextConversations = remainingConversations.length > 0 ? remainingConversations : [createConversation()];
        setConversations(nextConversations);
        setActiveConversationId(nextConversations[0].id);
        Toast.show({ content: "已删除当前会话" });
    };
    void remove();
  };

  const handleQuickAsk = (text) => {
    setInput(text);
    dialogRef.current?.querySelector("textarea")?.focus();
  };

  const handleInputKeyDown = (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      handleSend();
    }
  };

  const renderMarkdownLink = ({ href, children, ...props }) => {
    const normalizedHref = typeof href === "string" ? href.trim() : "";
    if (!normalizedHref) {
      return <span {...props}>{children}</span>;
    }

    const isInternalPath = normalizedHref.startsWith("/") && !normalizedHref.startsWith("//");
    if (isInternalPath) {
      return (
        <a
          {...props}
          href={normalizedHref}
          onClick={(event) => {
            event.preventDefault();
            navigate(normalizedHref);
            onClose();
          }}
        >
          {children}
        </a>
      );
    }

    return (
      <a {...props} href={normalizedHref} target="_blank" rel="noreferrer noopener">
        {children}
      </a>
    );
  };

  return (
    <dialog className="lake-chat" ref={dialogRef} aria-labelledby="lake-chat-title"
      onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="lake-chat-inner">
        <header className="lake-chat-head">
          <div><span><LucideIcon name="Compass" size={16} /> 泸沽湖导览</span><h2 id="lake-chat-title">湖畔问答</h2></div>
          <button type="button" autoFocus className="lake-chat-icon" onClick={onClose} aria-label="关闭湖畔问答"><LucideIcon name="X" size={20} /></button>
        </header>
        <div className="lake-chat-bar">
          <button onClick={() => { setHistoryCollapsed(!historyCollapsed); setConfirmDelete(false); }} aria-expanded={!historyCollapsed}>会话历史</button>
          <button onClick={() => { handleCreateConversation(); setHistoryCollapsed(true); }} disabled={loading || historyBusy}>新建对话</button>
        </div>
        {!historyCollapsed && <aside className="lake-chat-history">
          {!historyItems.length ? <p>暂无历史对话</p> : historyItems.map(item => (
            <button key={item.id} aria-pressed={activeConversationId === item.id} onClick={() => { setActiveConversationId(item.id); setHistoryCollapsed(true); setConfirmDelete(false); }}>
              <strong>{item.title}</strong><span>{item.updatedAtLabel} · {item.messageCount} 条消息</span>
            </button>
          ))}
          {messages.length > 0 && <div className="lake-chat-delete">
            {confirmDelete ? <><span>删除当前对话？</span><button disabled={loading} onClick={handleClearHistory}>确认删除</button><button onClick={() => setConfirmDelete(false)}>取消</button></>
              : <button disabled={loading} onClick={() => setConfirmDelete(true)}>删除当前对话</button>}
          </div>}
        </aside>}
        <div className="lake-chat-messages" ref={messagesListRef} role="log" aria-live="polite" aria-label="导览对话">
          {messages.length === 0 && <div className="lake-chat-empty">
            <h3>{sceneMeta.title}</h3><p>{getUserToken() ? "从一个问题开始，规划你的湖畔行程。" : "登录后，可咨询湖区景点、当地文化与游览路线。"}</p>
            {getUserToken() ? sceneMeta.tips.map(tip => <button key={tip} onClick={() => handleQuickAsk(tip)}>{tip}</button>) :
              <button onClick={() => { onClose(); navigate("/me"); }}>去登录 <LucideIcon name="ArrowRight" size={14} /></button>}
          </div>}
          {messages.map((msg, index) => <div key={msg.id || index} className={"lake-chat-bubble " + (msg.role === "user" ? "is-user" : "")}>
            {msg.role === "assistant" ? <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: renderMarkdownLink }}>{msg.content}</ReactMarkdown> : msg.content}
          </div>)}
          {loadingConversationId === activeConversation?.id && <p role="status">正在整理回复…</p>}
        </div>
        <form className="lake-chat-compose" onSubmit={event => { event.preventDefault(); void handleSend(); }}>
          <textarea aria-label="你的问题" rows={2} value={input} onChange={event => setInput(event.target.value)} onKeyDown={handleInputKeyDown}
            placeholder={getUserToken() ? "问问泸沽湖的玩法…" : "登录后可发送问题"} disabled={!getUserToken() || loading || historyBusy} />
          <button type="submit" disabled={!getUserToken() || !input.trim() || loading || historyBusy}>发送</button>
        </form>
      </div>
    </dialog>
  );
}
