# 18. Listener and admission limits

Status: Accepted - 2026-11-21, amended 2026-12-03

## Context

The API and OPDS shared 64 request slots, and a request held its slot until
its response was fully read, so slow or stalled clients could fill them.
Listeners had no header or idle timeouts and no connection caps, and HTTP/2
cleartext was on by accident. `/api/health` waited in the same queue, so a
busy server reported itself down and Docker restarted it. A request without
`Host` skipped the public-URL check.

## Decision

- **One listener** serves the API and every OPDS address: HTTP/1.1 only,
  headers within 10 s and 32 KiB, idle connections closed after 60 s, at most
  1,024 connections (evicting the oldest idle one) with 32 kept for loopback,
  and at most 32 per peer unless it is a trusted proxy.
- **Admission:** each listener has its own pools for public, short and stream
  requests, and each client may have 8, 16 and 4 in flight. Any response that
  averages under 1 KiB/s over a minute ends and frees its slot.
- **Health** is answered outside admission from a result cached every 2 s.
- **Public URLs:** scheme and host come from the configured forwarded header
  family, rightmost value. A `publicUrls` list always restricts, even when it
  names only this machine, and a request with no `Host` is refused while it
  is set.

All numbers are constants.

## Amendment - 2026-12-03

Fuzzing found two ways for an unauthenticated client to deny service at
almost no cost. A request that declared a body and never sent it held an
admission slot for 30 s, so 4 IPv6 /64s of one /56 held the API's 64 short
slots and every sign-in got 503. And the per-peer connection cap counted
IPv6 addresses one by one while admission counts a /64, and connections with
half-sent headers couldn't be evicted, so one /64 filled the connection table.
An editor trickling a byte every 29 s kept an upload's stream slot forever.

- **Bodies before slots:** admission reads a request's body before taking a
  slot (except uploads, whose handlers stream them): no pause over 10 s, all
  of it within 30 s, then 408 and the connection closes. Each request may
  buffer 16 KiB; beyond that, bodies still arriving share a 32 MiB budget per
  listener, 2 MiB per client. Waiting costs a connection, never a slot.
- **Connections per client and network:** the per-peer cap counts clients as
  admission does (IPv4 address, IPv6 /64), with caps of 128 per IPv4 /24, 64
  per IPv6 /56 and 128 per IPv6 /48 for public addresses. The caps apply only
  once 512 connections are open, so many people behind one address aren't
  refused while the server is quiet. At the global cap a
  newcomer evicts the oldest idle keep-alive connection, or else the oldest
  stalled one (nothing sent yet, or headers or a pre-admission body still
  arriving) of the client holding the most. Behind a reverse proxy that is the proxy, so new connections displace
  its oldest stalled ones; limiting connections per client is the proxy's job.
- **Uploads:** request bodies that handlers stream must keep the same
  1 KiB/s over 60 s as answers, and may take only half the stream slots, so
  downloads always have the rest.
- **Health:** a `requests` check is degraded while any API or OPDS pool was
  full and turned requests away in the last 30 s (a client at its own cap
  doesn't count). Health stays 200: restarting a busy
  or attacked server helps no one.

## Consequences

- Slow readers, idle connections and floods can't hold every slot, and health
  stays answerable under load.
- Idle keep-alive connections last 60 s, so a proxy with a longer upstream
  keep-alive may occasionally retry a request.
- A body that pauses for 10 s is refused even when the server is idle.
- An attacker with many networks can still fill the connection table with
  stalled connections, but each newcomer evicts one, so it can't keep new
  clients out. Connections busy with requests aren't evicted; admission
  bounds those.
