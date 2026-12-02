import { forwardRef, useState } from "react";
import { Eye, EyeOff, Frown, LoaderCircle, X } from "lucide-react";

export function ImmersivePage({ children, className = "", style }) {
  return (
    <div className={`immersive-page ${className}`} style={style}>
      <div className="immersive-content">{children}</div>
    </div>
  );
}

export function ReadingGlassCard({ children, className = "" }) {
  return <div className={`reading-panel ${className}`}>{children}</div>;
}

export function CardComponent({ children, className = "", onClick, variant = "default" }) {
  return (
    <div className={`lake-card lake-card-${variant} ${className}`} onClick={onClick}>
      {children}
    </div>
  );
}

export function ButtonComponent({
  children,
  variant = "primary",
  size = "md",
  loading = false,
  disabled = false,
  className = "",
  type = "button",
  ...props
}) {
  return (
    <button
      {...props}
      type={type}
      className={`lake-button lake-button-${variant} lake-button-${size} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading && <LoaderCircle className="busy-icon" size={16} aria-hidden="true" />}
      {children}
    </button>
  );
}

export const SkeletonComponent = ({ className = "" }) => (
  <div className={`lake-skeleton ${className}`} aria-hidden="true" />
);

export function EmptyStateComponent({
  icon = <Frown size={32} />,
  title = "暂无数据",
  description,
  className = "",
}) {
  return (
    <div className={`lake-empty ${className}`}>
      <span aria-hidden="true">{icon}</span>
      <strong>{title}</strong>
      {description && <p>{description}</p>}
    </div>
  );
}

export const GlassInput = forwardRef(function GlassInput(
  {
    className = "",
    wrapperClassName = "",
    icon,
    inputType = "text",
    type = inputType,
    clearable,
    onChange,
    value = "",
    disabled,
    ...props
  },
  ref,
) {
  const [visible, setVisible] = useState(false);
  const isPassword = type === "password";
  return (
    <div className={`glass-input ${wrapperClassName}`}>
      {icon && <span aria-hidden="true">{icon}</span>}
      <input
        {...props}
        ref={ref}
        type={isPassword && visible ? "text" : type}
        className={className}
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => onChange?.(e.target.value)}
      />
      {clearable && value && (
        <button type="button" disabled={disabled} onClick={() => onChange?.("")} aria-label="清空输入">
          <X size={16} />
        </button>
      )}
      {isPassword && (
        <button
          type="button"
          disabled={disabled}
          aria-pressed={visible}
          aria-label={visible ? "隐藏密码" : "显示密码"}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      )}
    </div>
  );
});
