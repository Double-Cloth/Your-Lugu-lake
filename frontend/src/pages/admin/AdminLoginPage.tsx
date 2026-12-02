import { useState } from "react";
import type { ReactElement } from "react";
import { Toast } from "antd-mobile";
import { useNavigate } from "react-router-dom";

import { loginUser } from "../../api";
import { buildAdminDashboardPath, setAdminSession } from "../../auth";
import "../../traveler-tools.css";
import { GlassInput } from "../../components/SharedUI";
import LucideIcon from "../../components/LucideIcon";

type LoginResponse = {
	username?: string;
	role?: string;
};

export default function AdminLoginPage(): ReactElement {
	const [username, setUsername] = useState<string>("");
	const [password, setPassword] = useState<string>("");
	const [loading, setLoading] = useState<boolean>(false);
	const navigate = useNavigate();

	async function handleLogin(): Promise<void> {
		if (loading || !username.trim() || !password) return;
		setLoading(true);
		try {
			const data = (await loginUser({ username: username.trim(), password })) as LoginResponse;
			if (data.role !== "admin") {
				Toast.show({ content: "当前账号不是管理员" });
				return;
			}
			setAdminSession("", data?.username || username);
			navigate(buildAdminDashboardPath(), { replace: true });
		} catch (error: any) {
			const detail = error?.response?.data?.detail;
			if (detail) {
				Toast.show({ content: String(detail) });
			} else {
				Toast.show({ content: "登录失败，请检查账号密码" });
			}
		} finally {
			setLoading(false);
		}
	}

	return (
		<main className="lake-admin-login">
			<section className="lake-auth">
				<figure className="lake-auth-image"><img src="/knowledge-base/locations/luowa-peninsula/images/1.jpeg" alt="洛洼半岛水岸" /><figcaption><LucideIcon name="MapPin" size={15} />洛洼半岛 · 泸沽湖</figcaption></figure>
				<div className="lake-auth-content">
					<a className="lake-back" href="/home">← 返回游客导览</a>
					<h1>管理员登录</h1><p>登录泸沽湖导览后台，维护景点、游客记录与打卡二维码。</p>
					<form className="lake-form" onSubmit={event => { event.preventDefault(); void handleLogin(); }}>
						<label htmlFor="admin-name">管理员账号</label>
						<GlassInput id="admin-name" name="username" value={username} onChange={setUsername} required autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="输入管理员账号" />
						<label htmlFor="admin-password">密码</label>
						<GlassInput id="admin-password" name="password" inputType="password" value={password} onChange={setPassword} required autoComplete="current-password" placeholder="输入密码" />
						<button className="lake-submit" disabled={loading} type="submit">{loading ? "正在登录…" : "登录后台"}<LucideIcon name="ArrowRight" size={16} /></button>
					</form>
				</div>
			</section>
		</main>
	);
}
