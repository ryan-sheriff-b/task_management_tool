-- Daily updates get a free-text "Today" note (FR-UPD-01), next to Yesterday and Blockers. All three
-- may mention tasks as "@KEY" (plain text; the app links them). Tasks of the person's own that are
-- mentioned under Today are also added to their Today picks by the app (the existing trigger keeps
-- picks limited to the person's own open tasks). Write rules are unchanged (self, today only).

alter table public.daily_updates
  add column today_text text not null default ''
  check (char_length(today_text) <= 2000);
