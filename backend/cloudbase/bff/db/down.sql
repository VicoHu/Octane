-- 只回收本次 P0 对象，不级联删除。
drop function public.octane_p0_sync_v3(text, text, text);
drop table octane_p0_bff.bookmarks;
drop table octane_p0_bff.bindings;
drop table octane_p0_bff.anchor;
drop function octane_p0_bff.headers();
drop schema octane_p0_bff;
