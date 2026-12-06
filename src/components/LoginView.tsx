import React, { useState } from "react";
import type { AuthUser, ThemeMode } from "../../shared/types.ts";
import { api, ApiError } from "../api/client.ts";
import { AppLogo, FluentIcon } from "./FluentIcon.tsx";
import { SemanticPill } from "./SemanticPill.tsx";

interface LoginViewProps {
  themeMode: ThemeMode;
  themeLabel: string;
  initialMessage?: string | null;
  onCycleTheme: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

type AuthMode = "login" | "register";

export const LoginView: React.FC<LoginViewProps> = ({
  themeMode,
  themeLabel,
  initialMessage,
  onCycleTheme,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<AuthMode>("login");

  const [username, setUsername] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [displayName, setDisplayName] = useState<string>("");
  const [role, setRole] = useState<"planner" | "lead">("planner");

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialMessage ?? null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg(null);
  };

  const fillDemoCredentials = (demoRole: "lead" | "planner") => {
    setMode("login");
    setUsername(demoRole);
    setPassword("HangarFlow2026!");
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedUser = username.trim();
    if (!trimmedUser) {
      setErrorMsg("Vul een gebruikersnaam in.");
      return;
    }

    if (mode === "login") {
      if (!password) {
        setErrorMsg("Vul uw wachtwoord in.");
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.login({ username: trimmedUser, password });
        if (res.authenticated && res.user) {
          onAuthenticated(res.user);
        } else {
          setErrorMsg("Inloggen mislukt. Controleer uw gegevens.");
        }
      } catch (err) {
        if (err instanceof ApiError) {
          setErrorMsg(err.message);
        } else {
          setErrorMsg(
            err instanceof Error ? err.message : "Kan geen verbinding maken met de server.",
          );
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const trimmedDisplay = displayName.trim();
    if (!trimmedDisplay) {
      setErrorMsg("Vul een weergavenaam in.");
      return;
    }
    if (password.length < 8) {
      setErrorMsg("Wachtwoord moet minimaal 8 tekens bevatten.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.register({
        username: trimmedUser,
        displayName: trimmedDisplay,
        password,
        role,
      });
      if (res.authenticated && res.user) {
        onAuthenticated(res.user);
      } else {
        setErrorMsg("Account aanmaken mislukt.");
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : "Registreren mislukt.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="login-topbar">
        <button
          type="button"
          className="btn"
          onClick={onCycleTheme}
          title={`Thema wisselen (huidig: ${themeLabel})`}
          aria-label={`Thema wisselen (${themeMode})`}
        >
          <FluentIcon name="theme" size={14} tint="folder" />
          <span>{themeLabel}</span>
        </button>
      </div>

      <main className="login-card" aria-label="Aanmelden bij HangarFlow Web">
        <div className="login-brand-row">
          <AppLogo size={36} />
          <div style={{ minWidth: 0 }}>
            <h1 className="login-title">HangarFlow Web v2.1.1</h1>
            <div className="muted-text" style={{ fontSize: 12 }}>
              C-check &amp; Leadreview werkbank
            </div>
          </div>
        </div>

        <div className="row-gap-6">
          <SemanticPill tone="imported">100% Fictieve Data</SemanticPill>
          <SemanticPill tone="teal" dot>
            PostgreSQL Sessiebeveiliging
          </SemanticPill>
        </div>

        <div className="segmented" role="tablist" aria-label="Authenticatiemodus" style={{ width: "100%" }}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            className={`segmented-btn${mode === "login" ? " is-active" : ""}`}
            style={{ flex: 1, justifyContent: "center" }}
            onClick={() => switchMode("login")}
          >
            Inloggen
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            className={`segmented-btn${mode === "register" ? " is-active" : ""}`}
            style={{ flex: 1, justifyContent: "center" }}
            onClick={() => switchMode("register")}
          >
            Account aanmaken
          </button>
        </div>

        {errorMsg && (
          <div className="banner banner-danger" role="alert">
            <FluentIcon name="warning" size={14} tint="danger" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="col-gap-7" style={{ gap: 9 }}>
          <div>
            <label className="field-label" htmlFor="login-username">
              Gebruikersnaam
            </label>
            <input
              id="login-username"
              type="text"
              className="input"
              style={{ width: "100%" }}
              autoComplete="username"
              placeholder={mode === "login" ? "bijv. lead of planner" : "bijv. j.devries"}
              value={username}
              disabled={submitting}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>

          {mode === "register" && (
            <div>
              <label className="field-label" htmlFor="login-displayname">
                Weergavenaam
              </label>
              <input
                id="login-displayname"
                type="text"
                className="input"
                style={{ width: "100%" }}
                autoComplete="name"
                placeholder="bijv. Jan de Vries"
                value={displayName}
                disabled={submitting}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
          )}

          <div>
            <label className="field-label" htmlFor="login-password">
              {mode === "register" ? "Wachtwoord (min. 8 tekens)" : "Wachtwoord"}
            </label>
            <input
              id="login-password"
              type="password"
              className="input"
              style={{ width: "100%" }}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              placeholder={mode === "register" ? "Minimaal 8 tekens" : "••••••••"}
              value={password}
              disabled={submitting}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {mode === "register" && (
            <div>
              <label className="field-label" htmlFor="login-role">
                Rol
              </label>
              <select
                id="login-role"
                className="select"
                style={{ width: "100%" }}
                value={role}
                disabled={submitting}
                onChange={(e) => setRole(e.target.value as "planner" | "lead")}
              >
                <option value="planner">planner — Onderhoudsplanner (lezen &amp; advies)</option>
                <option value="lead">lead — Lead Engineer (volledige review &amp; ML)</option>
              </select>
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: "100%", marginTop: 2 }}
            disabled={submitting}
          >
            <FluentIcon name="lock" size={14} />
            <span>
              {submitting
                ? "Bezig..."
                : mode === "login"
                  ? "Inloggen"
                  : "Account aanmaken"}
            </span>
          </button>
        </form>

        <div className="readonly-box col-gap-7" style={{ gap: 6 }}>
          <div className="field-label" style={{ marginBottom: 0 }}>
            Demo-inloggegevens (1-klik vullen voor RBAC-test)
          </div>
          <div className="row-gap-6">
            <button
              type="button"
              className="btn btn-sm btn-teal"
              style={{ flex: 1 }}
              disabled={submitting}
              onClick={() => fillDemoCredentials("lead")}
            >
              Vul Lead in (lead)
            </button>
            <button
              type="button"
              className="btn btn-sm btn-accent"
              style={{ flex: 1 }}
              disabled={submitting}
              onClick={() => fillDemoCredentials("planner")}
            >
              Vul Planner in (planner)
            </button>
          </div>
          <div className="muted-text" style={{ fontSize: 11.5 }}>
            <strong>lead</strong> heeft volledige review-, import- en ML-trainrechten;{" "}
            <strong>planner</strong> werkt met beperkte schrijfrechten (HTTP 403 op beheerroutes).
          </div>
        </div>
      </main>
    </div>
  );
};
