#!/usr/bin/env bash
# Access rules of the database (Row Level Security), checked role by role.
# Needs a PostgreSQL server (14 or later) and psql. Connection: the usual PG* variables, e.g.
#   PGHOST=localhost PGUSER=postgres PGPASSWORD=postgres bash tests/db/run.sh
# It creates (and replaces) a database named chrono_test.
set -u
cd "$(dirname "$0")/../.."
DB=${TEST_DB:-chrono_test}
q() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }
q -d postgres -c "drop database if exists $DB" -c "create database $DB" || exit 1
for f in tests/db/supabase-stub.sql supabase/schema.sql supabase/update-1.12.sql supabase/update-1.15.sql supabase/schema.sql; do
  # schema.sql twice and the update on top: every script must be safe to run again
  q -d $DB -f $f >/dev/null 2>/tmp/chrono-sql.err || { echo "FAIL running $f"; cat /tmp/chrono-sql.err; exit 1; }
done
q -d $DB >/dev/null <<'SQL'
insert into allowed_users(email,name,role) values ('a@x','A','admin'),('c@x','C','coach'),('s@x','S','screen'),('y@x','Y','sync');
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','a@x'),('00000000-0000-0000-0000-00000000000c','c@x'),('00000000-0000-0000-0000-00000000000e','s@x'),('00000000-0000-0000-0000-00000000000f','y@x');
insert into riders(id,name) values ('11111111-1111-1111-1111-111111111111','Léo');
insert into sessions(id,name) values ('22222222-2222-2222-2222-222222222222','Training'),('33333333-3333-3333-3333-333333333333','Competition');
insert into screens(id,name) values ('ecran1','Screen 1');
SQL
A=00000000-0000-0000-0000-00000000000a; C=00000000-0000-0000-0000-00000000000c; S=00000000-0000-0000-0000-00000000000e; Y=00000000-0000-0000-0000-00000000000f
T=22222222-2222-2222-2222-222222222222; K=33333333-3333-3333-3333-333333333333
n=0; fail=0
# check <user> <ok|ko> <label> <sql>: runs the SQL as that signed-in user; ko = refused, or no row read/changed
check() {
  out=$(psql -X -d $DB -qtA -v ON_ERROR_STOP=1 -c "begin; set local role authenticated; select set_config('request.jwt.claim.sub','$1',true); $4; commit;" 2>&1); rc=$?
  zero=$(echo "$out" | grep -c '^ZERO$')
  if [ "$2" = ok ] && { [ $rc -ne 0 ] || [ $zero -gt 0 ]; }; then echo "FAIL $3: $out"; fail=$((fail+1));
  elif [ "$2" = ko ] && [ $rc -eq 0 ] && [ $zero -eq 0 ]; then echo "FAIL $3 (should be refused): $out"; fail=$((fail+1));
  else echo "ok   $3"; fi; n=$((n+1)); }
rows() { echo "with r as ($1 returning 1) select case when count(*)=0 then 'ZERO' else 'ROWS' end from r"; }
reads() { echo "select case when count(*)=0 then 'ZERO' else 'ROWS' end from $1"; }
tap() { echo "insert into events(id,session_id,rider_id,type,ts,source) values (gen_random_uuid(),'$1','11111111-1111-1111-1111-111111111111','start',1,'$2')"; }

check $C ok "coach adds a tap" "$(tap $T webapp)"
check $C ok "coach adds a tap without source (app before 1.12)" "insert into events(id,session_id,rider_id,type,ts) values (gen_random_uuid(),'$T','11111111-1111-1111-1111-111111111111','start',1)"
check $C ko "coach writes as the OMR" "$(tap $T omr)"
check $C ko "coach locks a session" "$(rows "update sessions set locked=true where id='$K'")"
check $A ok "admin locks a session" "$(rows "update sessions set locked=true where id='$K'")"
check $C ko "coach taps in a locked session" "$(tap $K webapp)"
check $A ko "admin taps in a locked session" "$(tap $K webapp)"
check $C ko "coach renames a locked session" "$(rows "update sessions set name='x' where id='$K'")"
check $C ok "coach renames an open session" "$(rows "update sessions set name='y' where id='$T'")"
check $C ok "coach reads sessions" "$(reads sessions)"
check $Y ok "sync writes OMR results in a locked session" "$(tap $K omr)"
check $Y ko "sync writes as the app" "$(tap $K webapp)"
check $C ko "coach changes a tap" "$(rows "update events set ts=2")"
check $A ko "admin deletes a tap" "$(rows "delete from events")"
check $S ko "screen adds a tap" "$(tap $T webapp)"
check $S ok "screen reads the screens" "$(reads screens)"
check $S ko "screen drives a screen" "$(rows "update screens set live=true")"
check $C ko "coach drives a screen" "$(rows "update screens set live=true")"
check $S ko "screen sees a session not on air" "$(reads "sessions where id='$K'")"
check $A ok "admin puts a session on air" "$(rows "update screens set session_id='$K', live=true where id='ecran1'")"
check $S ok "screen sees the session on air" "$(reads "sessions where id='$K'")"
check $S ko "screen sees another session" "$(reads "sessions where id='$T'")"
check $S ko "screen reads taps of another session" "$(reads "events where session_id='$T'")"
check $S ok "screen reads taps on air" "$(reads "events where session_id='$K'")"
check $S ok "screen reads rider names" "$(reads riders)"
check $Y ok "sync publishes a ranking (seq 5)" "insert into published_results(session_id,payload,seq) values ('$K','{\"r\":1}',5)"
check $Y ko "sync republishes an older one (seq 3)" "update published_results set seq=3 where session_id='$K'"
check $Y ok "sync publishes a newer one (seq 6)" "$(rows "update published_results set seq=6 where session_id='$K'")"
check $C ko "coach publishes a ranking" "$(rows "update published_results set seq=9 where session_id='$K'")"
check $S ok "screen reads the published ranking" "$(reads published_results)"
check $S ko "screen publishes" "insert into published_results(session_id,payload,seq) values ('$T','{}',1)"
check $C ko "coach reads the publication log" "$(reads published_results_log)"
check $A ok "admin reads the publication log" "$(reads published_results_log)"
check $S ko "screen reads other accounts" "select case when count(*)<=1 then 'ZERO' else 'ROWS' end from allowed_users"
check $C ko "coach makes himself admin" "$(rows "update allowed_users set role='admin' where user_id='$C'")"
check $A ok "admin makes a layout" "insert into layouts(id,name,grid) values ('44444444-4444-4444-4444-444444444444','Two zones','{\"rows\":[]}')"
check $C ko "coach makes a layout" "insert into layouts(name,grid) values ('x','{}')"
check $C ko "coach changes a layout" "$(rows "update layouts set name='x'")"
check $S ko "screen changes a layout" "$(rows "update layouts set name='x'")"
check $S ok "screen reads layouts" "$(reads layouts)"
check $A ok "admin gives a screen a layout and an orientation" "$(rows "update screens set layout_id='44444444-4444-4444-4444-444444444444', orientation='portrait' where id='ecran1'")"
check $A ko "orientation must be landscape or portrait" "update screens set orientation='upside' where id='ecran1'"
check $A ok "rider gender F" "$(rows "update riders set gender='F'")"
check $A ko "rider gender must be F, M or empty" "update riders set gender='X'"
check $A ok "admin unlocks" "$(rows "update sessions set locked=false where id='$K'")"
check $C ok "coach taps after unlock" "$(tap $K webapp)"
out=$(psql -X -d $DB -qtA -c "begin; set local role anon; select count(*) from screens;" 2>&1)
if echo "$out" | grep -q "permission denied"; then echo "ok   anonymous visitor reads nothing"; else echo "FAIL anonymous visitor: $out"; fail=$((fail+1)); fi; n=$((n+1))
echo "$n checks, $fail failed"
[ $fail -eq 0 ]
