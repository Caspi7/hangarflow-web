CREATE TABLE IF NOT EXISTS checks (
    check_id TEXT PRIMARY KEY,
    check_name TEXT NOT NULL,
    start_date TEXT NOT NULL,
    base_plan_id TEXT,
    simulation_variant TEXT,
    active_version INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL DEFAULT 'demo',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS raw_imports (
    id SERIAL PRIMARY KEY,
    source TEXT NOT NULL,
    cards_sha256 TEXT NOT NULL,
    deps_sha256 TEXT,
    reviews_sha256 TEXT,
    row_count INTEGER NOT NULL,
    status TEXT NOT NULL,
    imported_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plan_versions (
    check_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    import_id INTEGER,
    source TEXT NOT NULL,
    card_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    PRIMARY KEY (check_id, version),
    CONSTRAINT plan_versions_check_id_checks_check_id_fk FOREIGN KEY (check_id)
        REFERENCES checks (check_id) ON DELETE CASCADE,
    CONSTRAINT plan_versions_import_id_raw_imports_id_fk FOREIGN KEY (import_id)
        REFERENCES raw_imports (id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS task_cards (
    check_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    card_id TEXT NOT NULL,
    task_code TEXT NOT NULL,
    title TEXT NOT NULL,
    phase TEXT NOT NULL,
    work_area TEXT NOT NULL,
    planned_start TEXT NOT NULL,
    planned_end TEXT NOT NULL,
    is_critical_path BOOLEAN NOT NULL DEFAULT FALSE,
    base_plan_id TEXT,
    simulation_variant TEXT,
    PRIMARY KEY (check_id, version, card_id),
    CONSTRAINT task_cards_plan_fk FOREIGN KEY (check_id, version)
        REFERENCES plan_versions (check_id, version) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS dependencies (
    id SERIAL PRIMARY KEY,
    check_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    predecessor_card_id TEXT NOT NULL,
    successor_card_id TEXT NOT NULL,
    origin TEXT NOT NULL DEFAULT 'planning',
    CONSTRAINT dependencies_edge_key UNIQUE (check_id, version, predecessor_card_id, successor_card_id),
    CONSTRAINT dependencies_predecessor_fk FOREIGN KEY (check_id, version, predecessor_card_id)
        REFERENCES task_cards (check_id, version, card_id) ON DELETE CASCADE,
    CONSTRAINT dependencies_successor_fk FOREIGN KEY (check_id, version, successor_card_id)
        REFERENCES task_cards (check_id, version, card_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS reviews (
    id SERIAL PRIMARY KEY,
    review_id TEXT NOT NULL,
    check_id TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    card_id TEXT NOT NULL,
    old_shift INTEGER NOT NULL,
    new_shift INTEGER NOT NULL,
    reason TEXT NOT NULL,
    related_card_id TEXT,
    status TEXT NOT NULL DEFAULT 'finalized',
    CONSTRAINT reviews_card_fk FOREIGN KEY (check_id, version, card_id)
        REFERENCES task_cards (check_id, version, card_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS mutations (
    id SERIAL PRIMARY KEY,
    check_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    card_id TEXT NOT NULL,
    old_shift INTEGER NOT NULL,
    new_shift INTEGER NOT NULL,
    reason TEXT NOT NULL,
    related_card_id TEXT,
    status TEXT NOT NULL DEFAULT 'applied',
    created_at TEXT NOT NULL,
    CONSTRAINT mutations_card_fk FOREIGN KEY (check_id, version, card_id)
        REFERENCES task_cards (check_id, version, card_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS model_versions (
    version TEXT PRIMARY KEY,
    trained_at TEXT NOT NULL,
    train_rows INTEGER NOT NULL,
    accuracy DOUBLE PRECISION NOT NULL,
    f1_score DOUBLE PRECISION NOT NULL,
    notes TEXT NOT NULL,
    artifact_json JSONB NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_audit_logs (
    id SERIAL PRIMARY KEY,
    check_id TEXT,
    card_id TEXT,
    action_type TEXT NOT NULL,
    model TEXT NOT NULL,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    pii_redacted BOOLEAN NOT NULL DEFAULT FALSE,
    injection_blocked BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
    client_hash TEXT NOT NULL,
    window_start BIGINT NOT NULL,
    request_count INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (client_hash, window_start)
);

CREATE INDEX IF NOT EXISTS idx_task_cards_check_ver ON task_cards (check_id, version);
CREATE INDEX IF NOT EXISTS idx_dependencies_check_ver ON dependencies (check_id, version);
CREATE INDEX IF NOT EXISTS idx_reviews_check_ver ON reviews (check_id, version);
CREATE INDEX IF NOT EXISTS idx_mutations_check_ver ON mutations (check_id, version);
CREATE INDEX IF NOT EXISTS idx_ai_audit_logs_recent ON ai_audit_logs (created_at DESC, id DESC);
