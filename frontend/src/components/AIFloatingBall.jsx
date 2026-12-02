import { Component, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { Compass } from "lucide-react";
import { getUserSessionUsername, hasUserSession } from "../auth";
import "./lake-assistant.css";

function AssistantStatus({ error, close, retry }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  return <dialog className="lake-chat-status" aria-label="湖畔问答" ref={dialog} onCancel={close}>
    <p role="status">{error ? "问答暂时无法打开，请检查网络后重试。" : "正在打开湖畔问答…"}</p>
    <div>{error && <button type="button" onClick={retry}>重试</button>}<button type="button" autoFocus onClick={close}>关闭</button></div>
  </dialog>;
}

class AssistantBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export default function AIFloatingBall() {
  useLocation();
  const [visible, setVisible] = useState(false);
  const [Panel, setPanel] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [position, setPosition] = useState(null);
  const [mobileSlot, setMobileSlot] = useState(null);
  const opener = useRef(null);
  const failedModuleUrl = useRef(null);
  const drag = useRef(null);
  const moved = useRef(false);

  function open(event) {
    opener.current = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement;
    setError(false);
    setVisible(true);
  }

  useEffect(() => {
    setMobileSlot(document.getElementById("mobile-assistant-slot"));
    window.addEventListener("lugu:open-assistant", open);
    const resetPosition = () => setPosition(null);
    window.addEventListener("resize", resetPosition);
    return () => {
      window.removeEventListener("lugu:open-assistant", open);
      window.removeEventListener("resize", resetPosition);
    };
  }, []);

  function close() {
    setVisible(false);
    requestAnimationFrame(() => opener.current?.focus?.({ preventScroll: true }));
  }

  useEffect(() => {
    if (!visible || Panel) return;
    let cancelled = false;
    // 浏览器会缓存失败的模块请求，仅对本站聊天分块使用新的重试 URL。
    const retryUrl = failedModuleUrl.current && new URL(failedModuleUrl.current);
    if (retryUrl) retryUrl.searchParams.set("retry", String(Date.now()));
    const request = retryUrl ? import(/* @vite-ignore */ retryUrl.href) : import("./LakeAssistant");
    request.then(module => {
      if (!cancelled) { failedModuleUrl.current = null; setPanel(() => module.default); }
    }).catch(failure => {
      const match = String(failure?.message || "").match(/https?:\/\/[^\s"'<>]+/);
      if (match) {
        try {
          const url = new URL(match[0]);
          if (url.origin === window.location.origin && /\/LakeAssistant(?:-[\w-]+)?\.(js|jsx)$/.test(url.pathname)) failedModuleUrl.current = url.href;
        } catch { /* 部分浏览器仅返回简短的错误文本。 */ }
      }
      if (!cancelled) setError(true);
    });
    return () => { cancelled = true; };
  }, [visible, Panel, attempt]);

  function retry() {
    setError(false);
    setAttempt(value => value + 1);
  }

  function move(event) {
    if (!drag.current || drag.current.id !== event.pointerId) return;
    const { x, y, rect } = drag.current;
    const dx = event.clientX - x, dy = event.clientY - y;
    if (!moved.current && Math.hypot(dx, dy) < 6) return;
    moved.current = true;
    setPosition({
      left: Math.max(4, Math.min(innerWidth - rect.width - 4, rect.left + dx)),
      top: Math.max(4, Math.min(innerHeight - rect.height - 4, rect.top + dy)),
      right: "auto", bottom: "auto",
    });
  }

  return <>
    {mobileSlot && createPortal(<button type="button" className="lake-assistant-mobile"
      aria-label="湖畔问答，AI 导游助手" aria-haspopup="dialog" aria-expanded={visible} onClick={open}>
      <Compass aria-hidden="true" size={17} />湖畔问答
    </button>, mobileSlot)}
    <button type="button" className={"lake-assistant-trigger" + (mobileSlot ? " has-header-entry" : "")} style={position || undefined}
      aria-label="湖畔问答，AI 导游助手" aria-haspopup="dialog"
      onClick={event => { if (!moved.current || event.detail === 0) open(event); moved.current = false; }}
      onPointerDown={event => {
        moved.current = false;
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, rect: event.currentTarget.getBoundingClientRect() };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      <Compass aria-hidden="true" size={19} /><span>湖畔问答</span>
    </button>
    {Panel ? <AssistantBoundary key={attempt} fallback={visible ? <AssistantStatus error close={close} retry={retry} /> : null}>
      <Panel key={hasUserSession() ? getUserSessionUsername() || "user" : "guest"} visible={visible} onClose={close} />
    </AssistantBoundary> : visible && <AssistantStatus error={error} close={close} retry={retry} />}
  </>;
}
