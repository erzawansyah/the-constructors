-- Task 10.1 / Req 16.4: tables, columns, indexes, triggers, functions and RLS flags exist.
begin;
select plan(84);

-- tables (13)
select has_table('public', t, 'table public.' || t || ' exists')
  from unnest(array[
    'scales', 'user_profiles', 'human_responses', 'share_links',
    'pipeline_runs', 'stage_results', 'agent_decisions', 'dropped_items',
    'interrupts', 'item_edits', 'sim_personas', 'sim_responses', 'sim_cfa_rehearsals',
    'literature_research_entries', 'item_pool_entries'
  ]) as t;

-- columns (13)
select columns_are('public', v.t, v.c, 'columns of public.' || v.t)
  from (values
    ('scales', array['id','created_at','updated_at','name','construct_name','source_type','status',
      'items','dimensions','response_format','construct_framework','creator_id','creator_role',
      'data_policy','hide_results','validity_tier','response_count','citation','doi',
      'verification_note','license_status','pipeline_run_id','search_vector']),
    ('user_profiles', array['id','role','organization','preferred_language','email_notifications',
      'created_at','updated_at']),
    ('human_responses', array['id','created_at','scale_id','answers','dimension_scores',
      'data_policy','completion_time','user_agent']),
    ('share_links', array['id','created_at','scale_id','token','purpose','active','expires_at',
      'max_uses','use_count']),
    ('pipeline_runs', array['id','creator_id','scale_id','status','current_stage','creator_role',
      'created_at','started_at','finished_at','resume_state','config_snapshot','request_text','early_end_outcome','failure_reason']),
    ('stage_results', array['id','run_id','stage_name','status','attempt','started_at','finished_at',
      'prompt_version','model_id','model_version','temperature','sampling_params','metrics',
      'output_ref','error_message','is_stub','loop_round']),
    ('agent_decisions', array['id','run_id','stage','decision','rationale','details','created_at']),
    ('dropped_items', array['id','run_id','item_ref','stage','reason','metric_values',
      'threshold_value','config_hash','created_at']),
    ('interrupts', array['id','run_id','stage','target_role','question','options','answer',
      'created_at','answered_at','purpose']),
    ('item_edits', array['id','scale_id','run_id','item_id','edit_type','previous_text',
      'new_text','created_at']),
    ('sim_personas', array['id','run_id','latent_params','sampling_seed','created_at','persona_index']),
    ('sim_responses', array['id','run_id','persona_id','answers','dimension_scores','created_at']),
    ('sim_cfa_rehearsals', array['id','run_id','label_text','config_hash','results','created_at','round']),
    ('literature_research_entries', array['id','run_id','stage_result_id','seq','kind','subject',
      'payload','created_at']),
    ('item_pool_entries', array['id','run_id','stage_result_id','seq','kind','subject',
      'payload','created_at'])
  ) as v(t, c);

-- indexes (21): search GIN, unique token, partial one-catalog-link, FK indexes
select has_index('public', v.t, v.i, 'index ' || v.i || ' on ' || v.t)
  from (values
    ('scales', 'scales_search_vector_idx'),
    ('scales', 'scales_creator_id_idx'),
    ('scales', 'scales_status_data_policy_idx'),
    ('scales', 'scales_pipeline_run_id_idx'),
    ('human_responses', 'human_responses_scale_id_idx'),
    ('human_responses', 'human_responses_data_policy_idx'),
    ('share_links', 'share_links_token_key'),
    ('share_links', 'share_links_scale_id_idx'),
    ('share_links', 'one_catalog_link_per_scale'),
    ('pipeline_runs', 'pipeline_runs_creator_id_idx'),
    ('pipeline_runs', 'pipeline_runs_scale_id_idx'),
    ('stage_results', 'stage_results_run_id_idx'),
    ('agent_decisions', 'agent_decisions_run_id_idx'),
    ('dropped_items', 'dropped_items_run_id_idx'),
    ('interrupts', 'interrupts_run_id_idx'),
    ('item_edits', 'item_edits_scale_id_idx'),
    ('item_edits', 'item_edits_run_id_idx'),
    ('sim_personas', 'sim_personas_run_id_idx'),
    ('sim_responses', 'sim_responses_run_id_idx'),
    ('sim_responses', 'sim_responses_persona_id_idx'),
    ('sim_cfa_rehearsals', 'sim_cfa_rehearsals_run_id_idx'),
    ('literature_research_entries', 'literature_research_entries_run_seq'),
    ('literature_research_entries', 'literature_research_entries_one_draft'),
    ('literature_research_entries', 'literature_research_entries_one_subject'),
    ('item_pool_entries', 'item_pool_entries_run_seq'),
    ('item_pool_entries', 'item_pool_entries_run_kind_subject'),
    ('scales', 'scales_external_doi_unique')
  ) as v(t, i);

-- triggers (10), attached to the right tables
select has_trigger(v.s, v.t, v.g, 'trigger ' || v.g || ' on ' || v.s || '.' || v.t)
  from (values
    ('public', 'scales', 'scales_00_validate_and_normalize'),
    ('public', 'scales', 'scales_10_enforce_lifecycle'),
    ('public', 'scales', 'scales_50_create_catalog_link'),
    ('public', 'scales', 'scales_60_track_item_edits'),
    ('public', 'scales', 'scales_90_set_updated_at'),
    ('public', 'user_profiles', 'user_profiles_90_set_updated_at'),
    ('public', 'share_links', 'share_links_10_validate'),
    ('public', 'human_responses', 'human_responses_50_count_insert'),
    ('public', 'human_responses', 'human_responses_50_count_delete'),
    ('auth', 'users', 'on_auth_user_created')
  ) as v(s, t, g);

-- functions (14), with parameter types
select has_function('public', v.f, v.a, 'function ' || v.f || '(' || array_to_string(v.a, ',') || ')')
  from (values
    ('catalog_list', array['text']),
    ('catalog_scale', array['uuid']),
    ('resolve_share_link', array['text']),
    ('submit_response', array['text','jsonb','integer','text']),
    ('response_summary', array['uuid','integer']),
    ('ping', array[]::text[]),
    ('set_updated_at', array[]::text[]),
    ('enforce_scale_lifecycle', array[]::text[]),
    ('validate_and_normalize_scale_insert', array[]::text[]),
    ('validate_share_link', array[]::text[]),
    ('create_catalog_link', array[]::text[]),
    ('maintain_response_count', array[]::text[]),
    ('track_item_edits', array[]::text[]),
    ('handle_new_user', array[]::text[]),
    ('upsert_external_scale', array['uuid','text','text','text','text','timestamp with time zone']),
    ('attach_run_scale', array['uuid','jsonb','integer'])
  ) as v(f, a);

-- RLS enabled on every table of schema public
select is(
  (select count(*)::int
     from pg_catalog.pg_class c
     join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0,
  'RLS is enabled on every table in schema public'
);

select * from finish();
rollback;
