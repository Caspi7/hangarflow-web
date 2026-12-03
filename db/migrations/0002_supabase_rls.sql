-- Apply after 0001_initial.sql and 0003_auth_tables.sql.
BEGIN;

DO $$
DECLARE
    table_name TEXT;
    sequence_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'checks', 'raw_imports', 'plan_versions', 'task_cards', 'dependencies',
        'reviews', 'mutations', 'model_versions', 'settings', 'ai_audit_logs', 'rate_limits',
        'users', 'sessions'
    ]
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO postgres, service_role', table_name);
        EXECUTE format('DROP POLICY IF EXISTS backend_access ON public.%I', table_name);
        EXECUTE format(
            'CREATE POLICY backend_access ON public.%I FOR ALL TO postgres, service_role USING (true) WITH CHECK (true)',
            table_name
        );
    END LOOP;

    FOREACH sequence_name IN ARRAY ARRAY[
        'raw_imports_id_seq', 'dependencies_id_seq', 'reviews_id_seq',
        'mutations_id_seq', 'ai_audit_logs_id_seq', 'users_id_seq'
    ]
    LOOP
        EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM PUBLIC, anon, authenticated', sequence_name);
        EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE public.%I TO postgres, service_role', sequence_name);
    END LOOP;
END
$$;

COMMIT;
