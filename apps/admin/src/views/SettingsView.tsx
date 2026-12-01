import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ApiError, api, type SessionUser } from "../api.ts";
import { usePageEdits } from "../page-edits.ts";
import { Field, InlineError, SectionIcon, SkeletonRows } from "../ui.tsx";

export default function SettingsView({ onCredentialsUpdated }: { onCredentialsUpdated: (username: string) => void }) {
  const [savedName, setSavedName] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const r = await api.get<{ user: SessionUser }>("/api/auth/session");
      setSavedName(r.user.username);
      setUsername(r.user.username);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "加载当前账号失败");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changed = savedName !== null && (username.trim() !== savedName || Boolean(newPassword));
  usePageEdits(changed || Boolean(currentPassword || confirmPassword), saving);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !changed) return;
    const nextUsername = username.trim();
    if (newPassword !== confirmPassword) {
      setConfirmError("两次输入的新密码不一致");
      setConfirmPassword("");
      return;
    }
    setSaving(true);
    setFormError(null);
    setConfirmError(null);
    try {
      await api.patch("/api/admin/me", {
        currentPassword,
        ...(nextUsername !== savedName ? { username: nextUsername } : {}),
        ...(newPassword !== "" ? { newPassword } : {}),
      });
      onCredentialsUpdated(nextUsername === "" ? username : nextUsername);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "保存失败");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="settings-page space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">管理员设置</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">管理当前管理员的登录身份和密码。</p>
      </div>

      {loadError && <InlineError message={loadError} onRetry={() => void load()} />}

      {savedName === null ? (
        loadError ? null : (
          <Card>
            <CardContent className="pt-4">
              <SkeletonRows rows={3} />
            </CardContent>
          </Card>
        )
      ) : (
        <form className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2" onSubmit={submit}>
          <Card>
            <CardHeader>
              <div className="flex items-center gap-3 pb-3 border-b border-border">
                <span
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
                  aria-hidden="true"
                >
                  {savedName.slice(0, 1).toUpperCase()}
                </span>
                <div className="profile-text min-w-0 flex-1">
                  <b className="block truncate text-sm font-semibold text-foreground">{savedName}</b>
                  <span className="text-xs text-muted-foreground">管理员 · 当前登录</span>
                </div>
                <Badge tone="ok">会话正常</Badge>
              </div>
              <CardTitle className="pt-2">登录身份</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field id="me-username" label="用户名" hint="1..100 字符。">
                {(ctl) => (
                  <Input
                    {...ctl}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    maxLength={100}
                    disabled={saving}
                    autoComplete="username"
                    required
                  />
                )}
              </Field>
              <Field id="me-current" label="当前密码" hint="必须输入当前密码才能保存。">
                {(ctl) => (
                  <Input
                    {...ctl}
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    disabled={saving}
                    autoComplete="current-password"
                    required
                  />
                )}
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                <SectionIcon name="key" />
                更换密码
              </CardTitle>
              <CardDescription>新密码 8..200 字符，首尾空格也算字符；两个字段都留空则只改用户名。</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field id="me-new" label="新密码（留空表示只改用户名）">
                {(ctl) => (
                  <Input
                    {...ctl}
                    type="password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setConfirmError(null);
                    }}
                    disabled={saving}
                    maxLength={200}
                    autoComplete="new-password"
                  />
                )}
              </Field>
              <Field id="me-confirm" label="确认新密码" error={confirmError}>
                {(ctl) => (
                  <Input
                    {...ctl}
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setConfirmError(null);
                    }}
                    disabled={saving}
                    maxLength={200}
                    autoComplete="new-password"
                  />
                )}
              </Field>

              {formError && <InlineError message={formError} />}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  variant="default"
                  type="submit"
                  disabled={saving || !changed || !currentPassword || !username.trim()}
                  title={saving ? "正在保存…" : undefined}
                  aria-busy={saving}
                >
                  {saving ? "保存中…" : "保存"}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {changed ? "保存成功后，需在所有设备上重新登录。" : "修改用户名或密码后可保存。"}
                </span>
              </div>
            </CardContent>
          </Card>
        </form>
      )}
    </div>
  );
}
