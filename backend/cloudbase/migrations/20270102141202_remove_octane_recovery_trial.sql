-- 仅对本轮已核准的合成试验执行。
drop function public.octane_p0_trial_v2(text, text, text);
drop table octane_p0_trial.bookmarks;
drop table octane_p0_trial.bindings;
drop table octane_p0_trial.devices;
drop schema octane_p0_trial;
