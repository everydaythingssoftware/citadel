#!/bin/sh
# Starts the image the way the docs say to and checks that a fresh server is
# ready for setup: healthy, serving the web app and API, printing its setup
# code, and keeping its state as PUID. Then it checks what only the real
# process can show: an e-reader reads the catalog with a device key, a key
# changed with the CLI applies to the running server, and stopping the
# container exits cleanly. usage: docker/smoke-test.sh <image>
set -eu
image=$1
name=citadel-smoke-$$
port=${SMOKE_PORT:-18081}
opds_port=${SMOKE_OPDS_PORT:-18080}
cookies=
cleanup() {
	status=$?
	[ -z "$cookies" ] || rm -f "$cookies"
	if [ "$status" != 0 ]; then docker logs "$name" 2>&1 | tail -40 || true; fi
	docker rm -f "$name" >/dev/null 2>&1 || true
	docker volume rm "$name" >/dev/null 2>&1 || true
	exit "$status"
}
trap cleanup EXIT
fail() { echo "smoke test: $*" >&2; exit 1; }

docker run -d --name "$name" -p "127.0.0.1:$port:8081" -p "127.0.0.1:$opds_port:8080" \
	-v "$name:/var/lib/citadel" \
	-e CITADEL_UPDATE_CHECK=false -e CITADEL_PUBLICURL=http://typo.example "$image" >/dev/null

health=starting
for _ in $(seq 1 60); do
	health=$(docker inspect --format '{{.State.Health.Status}}' "$name")
	[ "$health" = healthy ] && break
	[ "$(docker inspect --format '{{.State.Running}}' "$name")" = true ] || fail "the container stopped"
	sleep 1
done
[ "$health" = healthy ] || fail "not healthy after 60s ($health)"
echo "healthy"

version=$(curl -fsS "http://127.0.0.1:$port/api/v0/version")
echo "version: $version"
curl -fsS -H 'accept: text/html' "http://127.0.0.1:$port/books/1" | grep -q '<div id="root">' \
	|| fail "the web app isn't served"
echo "web app served"
docker logs "$name" 2>&1 | grep -q '"setup_code":"' || fail "no setup code in the log"
echo "setup code printed"
docker logs "$name" 2>&1 | grep -q 'CITADEL_PUBLICURL configure nothing' \
	|| fail "a misspelled setting isn't pointed out"
echo "misspelled setting pointed out"

owner=$(docker exec "$name" stat -c %u:%g /var/lib/citadel/citadel.db)
[ "$owner" = 1000:1000 ] || fail "citadel.db belongs to $owner, not PUID:PGID 1000:1000"
docker exec "$name" sh -c 'echo "a long password" | citadel-server users add smoke --password-stdin --admin' >/dev/null
owner=$(docker exec "$name" stat -c %u:%g /var/lib/citadel/citadel.db)
[ "$owner" = 1000:1000 ] || fail "docker exec left citadel.db owned by $owner"
docker exec "$name" citadel-server users list | grep -q smoke || fail "the CLI didn't see the new user"
echo "CLI works through docker exec as PUID"

# The administrator sets up a library in the browser.
api="http://127.0.0.1:$port"
cookies=$(mktemp)
curl -fsS -c "$cookies" -H "Origin: $api" -H 'content-type: application/json' \
	-d '{"username":"smoke","password":"a long password"}' "$api/api/v0/session" >/dev/null \
	|| fail "the administrator couldn't sign in"
curl -fsS -b "$cookies" -H "Origin: $api" -H 'content-type: application/json' \
	-d '{"mode":"create","path":"/var/lib/citadel/Books"}' "$api/api/v0/setup/library" >/dev/null \
	|| fail "the browser couldn't create a library"
echo "library created in the browser"

# Opening a library starts OPDS, with no reader yet. Wait for it to say so:
# follow the log until the line appears, then stop following.
wait_for_log() {
	fifo=$(mktemp -u)
	mkfifo "$fifo"
	docker logs -f "$name" >"$fifo" 2>&1 &
	follower=$!
	timeout 30 grep -q -m1 "$1" <"$fifo"
	found=$?
	kill "$follower" 2>/dev/null || true
	rm -f "$fifo"
	return "$found"
}
wait_for_log 'state=Running' || fail "OPDS didn't start once the library opened"

# A device key added with the CLI, another process, lets an e-reader in on
# its very next request.
key=$(docker exec "$name" citadel-server users keys smoke add Kobo | sed -n 's/^OPDS device key: //p')
[ -n "$key" ] || fail "the CLI printed no device key"
opds="http://127.0.0.1:$opds_port/opds"
curl -fsS -u "smoke:$key" "$opds" | grep -q 'All Books' || fail "OPDS didn't serve the catalog"
echo "OPDS serves the catalog to a device key"

# Rotating the key applies to the very next request.
rotated=$(docker exec "$name" citadel-server users keys smoke rotate Kobo | sed -n 's/^OPDS device key: //p')
[ "$(curl -s -o /dev/null -w '%{http_code}' -u "smoke:$key" "$opds")" = 401 ] \
	|| fail "the old key still works after rotating it"
curl -fsS -u "smoke:$rotated" "$opds" >/dev/null || fail "the rotated key doesn't work"
echo "a rotated key applies at once"

# Stopping is clean: exit code 0, OPDS reported stopped.
docker stop "$name" >/dev/null
[ "$(docker inspect --format '{{.State.ExitCode}}' "$name")" = 0 ] \
	|| fail "the server didn't exit cleanly"
docker logs "$name" 2>&1 | grep -q 'state=Stopped' || fail "no stop in the log"
echo "stops cleanly"
