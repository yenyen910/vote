-- Read-only audit: review before deploying. Does not change legacy grants.
select p.proname,pg_get_function_identity_arguments(p.oid) as arguments,p.prosecdef,p.proacl
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' order by 1,2;
