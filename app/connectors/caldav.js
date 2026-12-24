function createCalDavAdapter({ baseUrl, authHeader, request = fetch }) {
  if (!/^https:\/\//i.test(baseUrl))
    throw Error("CalDAV base URL must use https://");
  return {
    async listUpcoming() {
      const res = await request(baseUrl, {
        method: "PROPFIND",
        headers: {
          Authorization: authHeader,
          Depth: "1",
          "Content-Type": "application/xml",
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw Error(`CalDAV error: HTTP ${res.status}`);
      return res.text();
    },
    async putEvent(uid, icsBody) {
      const url = `${baseUrl.replace(/\/$/, "")}/${encodeURIComponent(uid)}.ics`;
      const res = await request(url, {
        method: "PUT",
        headers: {
          Authorization: authHeader,
          "Content-Type": "text/calendar; charset=utf-8",
        },
        body: icsBody,
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw Error(`CalDAV PUT failed: HTTP ${res.status}`);
      return true;
    },
  };
}

module.exports = { createCalDavAdapter };
