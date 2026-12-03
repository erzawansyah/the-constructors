-- literature-agent task 21.3 (Requirement 22): the Research_Store gains the entry kind
-- 'framework_revision' (the framework revised after the theory choices were resolved).
-- Subject is the constant 'framework', so the existing unique index on (run_id, kind, subject)
-- keeps one revision per run, and the existing subject check (null only for the draft) holds.
alter table public.literature_research_entries
  drop constraint literature_research_entries_kind;
alter table public.literature_research_entries
  add constraint literature_research_entries_kind check (
    kind in ('tool_call', 'draft_report', 'scale_match', 'key_decision_check', 'framework_revision')
  );
