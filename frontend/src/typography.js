// 海报与页面共用字体顺序，缺字时由设备字体补齐。
export const UI_FONT = "'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, sans-serif";
export const DISPLAY_FONT = "'LXGW WenKai', 'Songti SC', 'STSong', 'SimSun', serif";

export function canvasFont({ weight = 400, size = 16, family = UI_FONT, style = "normal" } = {}) {
  return `${style} ${weight} ${size}px ${family}`;
}

export async function loadBrandFonts(specs = []) {
  if (typeof document === "undefined" || !document.fonts) return;
  try {
    await Promise.all(
      specs.map(({ text = "泸沽湖", ...options }) => document.fonts.load(canvasFont(options), text)),
    );
  } catch {
    // 离线时 Canvas 仍可使用系统字体绘制海报。
  }
}
